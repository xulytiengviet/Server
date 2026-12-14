import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from '../src/server.js';
import {pcm16k} from '../src/wav.js';

async function instance(t,settings={}) {
  const server=createServer(settings);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  const base='http://127.0.0.1:'+server.address().port;
  const get=path=>fetch(base+path);
  function post(path,data,headers={}) {
    const raw=Buffer.isBuffer(data);
    return fetch(base+path,{method:'POST',headers:{'Content-Type':raw?'audio/wav':'application/json',...headers},
      body:raw?data:JSON.stringify(data)});
  }
  return {get,post};
}
test('serve only the staged application and valid WASM MIME type',async t=>{
  const {get}=await instance(t);
  const health=await (await get('/api/health')).json();
  assert.deepEqual(health.voices,['NF','NM1']);
  assert.equal(health.codes,19440);
  const page=await get('/');
  assert.match(page.url,/\/voice\/$/);
  assert.match(await page.text(),/Giọng đọc tiếng Việt/);
  assert.equal((await get('/voice/../.env')).status,404);
  assert.equal((await get('/voice/package.json')).status,404);
  assert.equal((await get('/voice/toString')).status,404);
  assert.equal((await get('/voice/speech/ir.mjs')).headers.get('content-type'),'text/javascript');
  const manifest=await get('/voice/manifest.webmanifest');
  assert.equal(manifest.headers.get('content-type'),'application/manifest+json');
  const app=await manifest.json();
  assert.equal(app.start_url,'./');
  assert.equal(app.display,'standalone');
  const wasm=await get('/voice/runtime/ort-wasm-simd-threaded.wasm');
  assert.equal(wasm.headers.get('content-type'),'application/wasm');
  await wasm.body.cancel();
});
test('require token for network use, validate media types, origin and rate',async t=>{
  assert.throws(()=>createServer({host:'0.0.0.0'}));
  const token='z'.repeat(32);
  const {post}=await instance(t,{token,rateLimit:2});
  const path='/api/v2/ir',headers={Authorization:'Bearer '+token};
  assert.equal((await post(path,{text:'a'})).status,401);
  assert.equal((await post(path,{text:'a'},{...headers,Origin:'https://example.org'})).status,403);
  assert.equal((await post(path,{text:'a'},headers)).status,200);
  assert.equal((await post(path,Buffer.from('text'),headers)).status,415);
  assert.equal((await post(path,{text:'a'},headers)).status,429);
});
test('P2G candidates, exact JSON, review rows and malformed IR',async t=>{
  const {post}=await instance(t);
  const source='\ufeffTôi yêu tiếng Việt!\n🪷\t'+'Hoà'.normalize('NFD');
  const encoded=await (await post('/api/v2/ir',{text:source})).json();
  assert.equal((await (await post('/api/v2/restore',encoded.ir)).json()).source,source);
  const unit=encoded.ir.units.find(u=>u.phone);
  const {candidates}=await (await post('/api/v2/p2g',unit)).json();
  assert.equal(candidates[unit.choice].cqn,'tôi');
  unit.choice=999999;
  assert.equal((await post('/api/v2/restore',encoded.ir)).status,400);
  assert.equal((await post('/api/v2/ir',{text:'a'.repeat(12001)})).status,400);
  assert.equal((await post('/api/v2/speech',{text:'abc',voice:'unsupported'})).status,400);
  assert.equal((await post('/api/v2/transcribe',Buffer.alloc(100))).status,400);
});
test('both neural voices, WAV integrity, recognition without using metadata',async t=>{
  const {post}=await instance(t);
  let previous;
  for(const [voice,kind,text] of [['NF','cqn','Xin chào, tôi yêu tiếng Việt.'],['NM1','cvnss','Xin chaol, toiy iwy tizb Vidf.']]) {
    const ir=(await (await post('/api/v2/ir',{text,kind})).json()).ir;
    const response=await post('/api/v2/speech',{ir,voice,rate:1});
    assert.equal(response.status,200);
    assert.equal(response.headers.get('content-type'),'audio/wav');
    const wav=Buffer.from(await response.arrayBuffer());
    assert.equal(wav.readUInt32LE(24),24000);
    const decoded=await (await post('/api/v2/restore',wav)).json();
    assert.equal(decoded.source,text);
    assert.deepEqual(decoded.ir,ir);
    const plain=Buffer.from(wav.subarray(0,44+wav.readUInt32LE(40)));
    plain.writeUInt32LE(plain.length-8,4);
    assert.equal((await post('/api/v2/restore',plain)).status,400);
    if(previous) assert.ok(!previous.equals(plain));
    previous=plain;
    const transcription=await (await post('/api/v2/transcribe',plain)).json();
    assert.equal(transcription.exact,false);
    assert.ok(transcription.text.length);
    console.info(voice,transcription);
    wav[50]^=1;
    assert.equal((await post('/api/v2/restore',wav)).status,400);
  }
});
test('reject silence and malformed frames',()=>{
  assert.throws(()=>pcm16k(Buffer.alloc(900)));
  const wav=Buffer.alloc(48);
  wav.write('RIFF');wav.writeUInt32LE(40,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);
  wav.writeUInt32LE(65537,20);wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28);
  wav.writeUInt32LE(1048578,32);wav.write('data',36);wav.writeUInt32LE(4,40);
  assert.throws(()=>pcm16k(wav),/tín hiệu/);
  wav.writeInt16LE(16384,44);
  assert.deepEqual([...pcm16k(wav)],[.5,0]);
  wav.writeUInt32LE(7,40);
  assert.throws(()=>pcm16k(wav));
});
test('legacy API preserves the SDK v1 data signal',async t=>{
  const {post}=await instance(t);
  const data={text:'Tôi yêu Việt Nam!',kind:'cqn'};
  const wav=Buffer.from(await (await post('/api/voice/wav',data)).arrayBuffer());
  assert.deepEqual((await (await post('/api/voice/decode',wav)).json()).source,data);
});
test('optional actual Chrome WAV restores the exact text', {skip:!process.env.BV_CHROME_WAV},async t=>{
  const {post}=await instance(t);
  const wav=await readFile(process.env.BV_CHROME_WAV);
  assert.equal((await (await post('/api/v2/restore',wav)).json()).source,'Xin chào, tôi yêu tiếng Việt.');
});
