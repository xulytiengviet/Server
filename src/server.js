import http from 'node:http';
import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {timingSafeEqual} from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import {extname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {about,site,manifest,encode,p2g,restore,speak,transcribe,legacy} from './speech.js';

const mime={'.html':'text/html; charset=utf-8','.mjs':'text/javascript','.js':'text/javascript',
  '.webmanifest':'application/manifest+json','.css':'text/css','.json':'application/json','.tsv':'text/tab-separated-values; charset=utf-8',
  '.txt':'text/plain; charset=utf-8','.wasm':'application/wasm','.svg':'image/svg+xml'};
const MiB=1024*1024;
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
function respond(res,status,data) {
  const audio=Buffer.isBuffer(data);
  const bytes=audio?data:Buffer.from(JSON.stringify(data));
  res.writeHead(status,{'Content-Type':audio?'audio/wav':'application/json; charset=utf-8',
    'Content-Length':bytes.length,'Cache-Control':'no-store'});
  res.end(bytes);
}
async function body(req,binary,limit) {
  const size=Number(req.headers['content-length']||0);
  if(size>limit) fail(413,'Tệp quá lớn.');
  const parts=[];
  let n=0;
  for await(const chunk of req.iterator({destroyOnReturn:false})) {
    n+=chunk.length;
    if(n>limit) {req.resume();fail(413,'Tệp quá lớn.');}
    parts.push(chunk);
  }
  const data=Buffer.concat(parts);
  if(binary) return data;
  const obj=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));
  if(!obj||typeof obj!=='object'||Array.isArray(obj)) fail(400,'Cần đối tượng JSON.');
  return obj;
}

async function serve(req,res,path) {
  if(path==='/'||path==='/voice') {
    res.writeHead(308,{Location:'/voice/'});res.end();return;
  }
  if(!path.startsWith('/voice/')) fail(404,'Không tìm thấy trang.');
  let name=path.slice(7);
  if(!name||name.endsWith('/')) name+='index.html';
  if(name!=='sw.js'&&name!=='files.json'&&!Object.hasOwn(manifest,name)) fail(404,'Không tìm thấy tài nguyên.');
  const filename=join(site,name);
  const {size}=await stat(filename);
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self'; connect-src 'self'; media-src 'self' blob:; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'");
  res.writeHead(200,{'Content-Type':mime[extname(name)]||'application/octet-stream',
    'Content-Length':size,'Cache-Control':'no-cache'});
  if(req.method==='HEAD') return res.end();
  await pipeline(createReadStream(filename),res);
}

const operations=new Map([
  ['/api/v2/ir',encode],['/api/v2/p2g',p2g],['/api/v2/restore',restore],
  ['/api/v2/speech',speak],['/api/v2/transcribe',transcribe],
  ['/api/speech',speak],['/api/transcribe',transcribe]
]);
for(const op of ['ir','wav','restore','decode']) operations.set('/api/voice/'+op,input=>legacy(op,input));

export function createServer({host='127.0.0.1',token='',rateLimit=30}={}) {
  if((host!=='127.0.0.1'||token)&&token.trim().length<24) throw Error('Cần SERVER_TOKEN riêng tối thiểu 24 ký tự.');
  if(!Number.isInteger(rateLimit)||rateLimit<1||rateLimit>600) throw Error('MAX_REQUESTS_PER_MINUTE phải từ 1 đến 600.');
  const expected=Buffer.from('Bearer '+token);
  const hits=new Map();
  function authorize(req) {
    const ip=req.socket.remoteAddress;
    const authorization=Buffer.from(req.headers.authorization||'');
    if(token) {
      if(authorization.length!==expected.length||!timingSafeEqual(authorization,expected)) fail(401,'Cần Bearer token.');
    } else if(ip!=='127.0.0.1'||! /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host||'')) {
      fail(403,'Chỉ dùng trên máy cục bộ.');
    }
    if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host) fail(403,'Sai nguồn yêu cầu.');
    const now=Date.now();
    const recent=(hits.get(ip)||[]).filter(t=>now-t<60000);
    if(recent.length>=rateLimit) fail(429,'Quá nhiều yêu cầu trong một phút.');
    recent.push(now);hits.set(ip,recent);
    if(hits.size>1000) for(const [k,v] of hits) if(now-v.at(-1)>=60000) hits.delete(k);
  }
  async function handle(req,res) {
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Frame-Options','DENY');
    const path=new URL(req.url,'http://localhost').pathname;
    if(req.method==='GET'&&path==='/api/health') return respond(res,200,about);
    if(req.method==='GET'||req.method==='HEAD') return serve(req,res,path);
    if(req.method!=='POST'||!operations.has(path)) fail(404,'Không tìm thấy API.');
    authorize(req);
    const type=(req.headers['content-type']||'').split(';')[0].trim().toLowerCase();
    const audio=['audio/wav','audio/x-wav','application/octet-stream'].includes(type);
    const binary=path.endsWith('/transcribe')||path.endsWith('/decode')||(path==='/api/v2/restore'&&audio);
    if(binary?!audio:type!=='application/json') fail(415,'Kiểm tra Content-Type của WAV hoặc JSON.');
    const input=await body(req,binary,binary?32*MiB:2*MiB);
    const output=await operations.get(path)(input);
    respond(res,200,output);
  }
  return http.createServer({requestTimeout:60000,headersTimeout:15000},(req,res)=>{
    handle(req,res).catch(error=>{
      if(res.headersSent) {res.destroy();return;}
      const code=error.status||((error.code==='ENOENT'||error.code==='ERR_MODULE_NOT_FOUND')?503:400);
      const message=error.status?error.message:code===503?'Chưa chuẩn bị mô hình.':'Kiểm tra dữ liệu, định dạng hoặc giới hạn đầu vào.';
      respond(res,code,{error:message});
    });
  });
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const host=process.env.HOST||'127.0.0.1',port=Number(process.env.PORT||3000);
  createServer({host,token:process.env.SERVER_TOKEN||'',rateLimit:Number(process.env.MAX_REQUESTS_PER_MINUTE||30)})
    .listen(port,host,()=>console.log('BilaVoice · http://'+host+':'+port+'/voice/'));
}
