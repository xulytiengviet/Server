import {readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {pcm16k} from './wav.js';

const runtime=fileURLToPath(new URL('../.runtime/',import.meta.url));
const root=process.env.BILAVOICE_ROOT?resolve(process.env.BILAVOICE_ROOT):
  join(runtime,(await readFile(join(runtime,'version'),'ascii')).trim());
export const site=join(root,'site');
const asset=name=>readFile(join(site,name));
const load=name=>import(pathToFileURL(join(site,name)).href);
const {createEngine,tableId}=await load('speech/ir.mjs');
const {makeWav,recoverWav}=await load('speech/wav.mjs');
const {createSynth}=await load('speech/tts.mjs');
const {default:codec}=await load('vendor/cvnss4_0_converter.v5.js');
const engine=await createEngine(codec,(await asset('data/registry-v1.tsv')).toString('utf8'));
export const about={ok:true,version:'2.0.0',schema:'bila.speech-ir/2',table:tableId,
  codes:engine.size,voices:['NF','NM1'],asr:'PhoWhisper-tiny',sampleRate:24000};
export const manifest=JSON.parse(await asset('files.json'));
let synth,recognizer,active=false;

async function initVoice() {
  const ort=await load('runtime/ort.wasm.min.mjs');
  ort.env.wasm.numThreads=1;
  ort.env.wasm.wasmPaths=pathToFileURL(join(site,'runtime')+'/').href;
  ort.env.wasm.wasmBinary=await asset('runtime/ort-wasm-simd-threaded.wasm');
  return createSynth(ort,await load('runtime/vi.mjs'),name=>asset('models/tts/'+name));
}

async function initRecognition() {
  const {pipeline,env}=await import('@huggingface/transformers');
  env.allowRemoteModels=false;
  env.localModelPath=join(site,'models')+'/';
  env.useFSCache=false;
  return pipeline('automatic-speech-recognition','asr',{device:'cpu',dtype:'q8',
    session_options:{intraOpNumThreads:2,interOpNumThreads:1}});
}

async function exclusive(work) {
  if(active) throw Object.assign(Error('Đang xử lý một đoạn âm thanh khác.'),{status:429});
  active=true;
  try {return await work();}
  finally {active=false;}
}

export function encode({text,kind='cqn'}) {
  const ir=engine.encode(text,kind);
  return {ir,...engine.decode(ir)};
}
export function p2g({phone,profile='SEA'}) {
  if(typeof phone!=='string'||!phone||phone.length>100||!['SEA','vi_N'].includes(profile))
    throw Error('Kiểm tra âm vị và bảng đọc.');
  return {candidates:engine.candidates(phone,profile)};
}
export function restore(input) {
  return Buffer.isBuffer(input)?recoverWav(input,engine):engine.decode(input);
}
export function speak(data) {
  return exclusive(async()=>{
    const {ir,cqn}=data.ir?{ir:data.ir,...engine.decode(data.ir)}:encode(data);
    const {voice='NF',rate=1}=data;
    if(!['NF','NM1'].includes(voice)||!cqn.trim()||cqn.length>2400||
        !Number.isFinite(rate)||rate<.75||rate>1.4) throw Error('Kiểm tra văn bản, giọng và tốc độ.');
    synth??=await initVoice();
    const wav=await makeWav(await synth(cqn,voice,rate),ir);
    await recoverWav(wav,engine);
    return Buffer.from(wav);
  });
}
export function transcribe(bytes) {
  return exclusive(async()=>{
    const pcm=pcm16k(bytes);
    recognizer??=await initRecognition();
    const result=await recognizer(pcm,{language:'vi',task:'transcribe',chunk_length_s:25,stride_length_s:4});
    return {text:result.text.trim(),exact:false,model:about.asr};
  });
}

// Isolated v1 transport for existing SDK clients. No 27-FSK in v2 speech.
export async function legacy(action,input) {
  const {default:api}=await load('src/speech-ir.js');
  if(action==='decode') return api.fromWav(input.buffer.slice(input.byteOffset,input.byteOffset+input.byteLength));
  if(action==='restore') return api.p2g(input);
  const ir=api.g2p(input.text,input.kind??'cqn');
  return action==='wav'?Buffer.from(api.toWav(ir)):ir;
}
