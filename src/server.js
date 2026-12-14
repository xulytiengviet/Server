import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { config, asrProviders, llmProviders, modes, publicConfig } from './config.js';
import { chat, transcribe, synthesize, ProviderError, UsageMeter } from './providers.js';
import { planRobot } from './robot.js';
import { handleXiaozhi } from './xiaozhi.js';
import BilaIR from '../public/voice/src/speech-ir.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const stats = new UsageMeter();
const requests = new Map();
const mime = { '/': 'text/html; charset=utf-8', '/app.js': 'text/javascript; charset=utf-8', '/styles.css': 'text/css; charset=utf-8' };
function respond(res, status, obj) { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); }
function authorized(req) {
  if (!config.token) return config.host === '127.0.0.1' && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  const auth = req.headers.authorization || '';
  const given = Buffer.from(auth.startsWith('Bearer ') ? auth.slice(7) : '');
  const target = Buffer.from(config.token);
  return target.length === given.length && timingSafeEqual(target, given);
}
function checkRate(req) {
  const ip = req.socket.remoteAddress || 'unknown'; const now = Date.now();
  const hits = (requests.get(ip) || []).filter(t => now - t < 60000);
  if (hits.length >= config.rateLimit) { requests.set(ip, hits); return false; }
  hits.push(now); requests.set(ip, hits); return true;
}
setInterval(() => { const cutoff = Date.now() - 60000; for (const [k, v] of requests) {
  const recent = v.filter(t => t > cutoff); if (recent.length) requests.set(k, recent); else requests.delete(k);
} }, 60000).unref();
async function readBody(req, limit) {
  const chunks = []; let n = 0;
  for await (const chunk of req) {
    n += chunk.length; if (n > limit) throw new ProviderError('Nội dung vượt giới hạn', 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function route(req, res) {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('content-security-policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; media-src 'self' blob:; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'");
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && url.pathname === '/api/health') return respond(res, 200, { ok: true, name: 'Bila AI Server', version: '1.0.0' });
  if (req.method === 'GET' && ['/','/app.js','/styles.css'].includes(url.pathname)) {
    const filename = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    try { const data = await readFile(path.join(root, filename)); res.writeHead(200, { 'content-type': mime[url.pathname], 'cache-control': 'no-cache' }); res.end(data); }
    catch { respond(res, 404, { error: 'Không tìm thấy tệp' }); }
    return;
  }
  if (req.method === 'GET' && url.pathname === '/voice') { res.writeHead(308,{location:'/voice/'});res.end();return; }
  const voiceFiles = {'':'index.html','index.html':'index.html','reading.html':'reading.html','sw.js':'sw.js','assets/speech.css':'assets/speech.css','assets/speech.js':'assets/speech.js','assets/g2p-runtime.mjs':'assets/g2p-runtime.mjs','src/core.js':'src/core.js','src/audio.js':'src/audio.js','src/speech-ir.js':'src/speech-ir.js','vendor/cvnss4_0_converter.v5.js':'vendor/cvnss4_0_converter.v5.js'};
  if(req.method==='GET'&&url.pathname.startsWith('/voice/')){
    res.setHeader('content-security-policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; connect-src 'self' https://raw.githubusercontent.com; media-src 'self' blob:; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'");
    const key=url.pathname.slice(7);
    if(!Object.hasOwn(voiceFiles,key))return respond(res,404,{error:'Không tìm thấy tệp'});
    const filename=voiceFiles[key],type=filename.endsWith('.html')?'text/html':filename.endsWith('.css')?'text/css':'text/javascript';
    try{const data=await readFile(path.join(root,'voice',filename));res.writeHead(200,{'content-type':type+'; charset=utf-8','cache-control':'no-cache'});res.end(data);}catch{return respond(res,404,{error:'Không tìm thấy tệp'});}return;
  }
  if (!url.pathname.startsWith('/api/')) return respond(res, 404, { error: 'Không tìm thấy endpoint' });
  if (!authorized(req)) return respond(res, 401, { error: 'API token không hợp lệ' });
  if (!checkRate(req)) return respond(res, 429, { error: 'Quá nhiều yêu cầu; hãy thử lại sau' });
  try {
    if (req.method === 'GET' && url.pathname === '/api/config') return respond(res, 200, publicConfig());
    if (req.method === 'GET' && url.pathname === '/api/usage') return respond(res, 200, stats.summary());
    if (req.method === 'POST' && url.pathname === '/api/robot/plan') {
      const data = JSON.parse((await readBody(req, 4000)).toString());
      return respond(res, 200, planRobot(data.text));
    }
    if (req.method === 'POST' && ['/api/voice/ir','/api/voice/wav','/api/voice/restore'].includes(url.pathname)) {
      const d=JSON.parse((await readBody(req,262144)).toString('utf8'));
      let ir;
      try{ir=url.pathname==='/api/voice/restore'?BilaIR.p2g(d):BilaIR.g2p(d.text,d.kind??'cqn');}
      catch(e){throw new ProviderError(e.message,400);}
      if(url.pathname!=='/api/voice/wav')return respond(res,200,ir);
      const audio=Buffer.from(BilaIR.toWav(ir));
      res.writeHead(200,{'content-type':'audio/wav','cache-control':'no-store','content-length':audio.length});res.end(audio);return;
    }
    if (req.method === 'POST' && url.pathname === '/api/voice/decode') {
      const b=await readBody(req,9*1024*1024);
      try{return respond(res,200,BilaIR.fromWav(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)));}
      catch(e){throw new ProviderError(e.message,400);}
    }
    if (req.method === 'POST' && url.pathname === '/api/chat') {
      const data = JSON.parse((await readBody(req, 25000)).toString());
      if (typeof data.text !== 'string' || !data.text.trim() || data.text.length > 2500) throw new ProviderError('Văn bản phải dài từ 1 đến 2500 ký tự', 400);
      const provider = data.provider || config.llm, mode = data.mode || 'chat';
      if (!llmProviders.includes(provider) || !modes.includes(mode)) throw new ProviderError('Chế độ hoặc mô hình không hợp lệ', 400);
      if (!stats.allowed() && provider !== 'demo') throw new ProviderError('Đã đạt ngưỡng chi phí LLM; cần kiểm tra ngân sách', 429);
      const result = await chat({ text: data.text, history: data.history, mode, provider });
      stats.record(provider, result.usage);
      return respond(res, 200, { ...result, robot: mode === 'robot' ? planRobot(data.text) : null });
    }
    if (req.method === 'POST' && url.pathname === '/api/transcribe') {
      const provider = url.searchParams.get('provider') || config.asr;
      if (!asrProviders.includes(provider)) throw new ProviderError('ASR không hợp lệ', 400);
      const type = String(req.headers['content-type'] || '').split(';')[0].trim();
      const data = await readBody(req, config.maxAudioBytes);
      return respond(res, 200, await transcribe(data, type, provider));
    }
    if (req.method === 'POST' && url.pathname === '/api/speech') {
      const data = JSON.parse((await readBody(req, 6000)).toString());
      if (typeof data.text !== 'string' || !data.text.trim() || data.text.length > config.maxTtsChars) throw new ProviderError('Nội dung TTS không hợp lệ hoặc quá dài', 400);
      if (config.tts === 'off') throw new ProviderError('TTS đang tắt', 422);
      const audio = await synthesize(data.text, data.voice);
      res.writeHead(200, { 'content-type': 'audio/mpeg', 'cache-control': 'no-store', 'content-length': audio.length }); res.end(audio); return;
    }
    return respond(res, 404, { error: 'Không tìm thấy endpoint' });
  } catch (e) {
    if (e instanceof SyntaxError) return respond(res, 400, { error: 'JSON không hợp lệ' });
    console.error(`[Bila] ${url.pathname}: ${e.message}`);
    return respond(res, e.status || 500, { error: e instanceof ProviderError ? e.message : 'Lỗi máy chủ; xem nhật ký server' });
  }
}
if (config.host !== '127.0.0.1' && !config.token) { console.error('SERVER_TOKEN bắt buộc khi lắng nghe trên mạng.'); process.exit(1); }
const server = http.createServer((req, res) => { void route(req, res); });
const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
server.on('upgrade', (req, socket, head) => {
  if (new URL(req.url, 'http://localhost').pathname !== '/xiaozhi' || !authorized(req)) { socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n'); socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, ws => { wss.emit('connection', ws, req); });
});
wss.on('connection', (ws, req) => handleXiaozhi(ws, req, stats, checkRate));
server.listen(config.port, config.host, () => console.log(`Bila AI Server: http://${config.host}:${config.port} | WS /xiaozhi | LLM=${config.llm} ASR=${config.asr}`));
