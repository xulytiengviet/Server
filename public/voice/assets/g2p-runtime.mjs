// Bila-G2P upstream raw Rust WASM ABI. Explicit download, integrity-pinned, cache offline.
const SOURCE='1de2886ca46782ec6a5c9f29d0a2a4a6ed5479e6';
const WASM='https://raw.githubusercontent.com/xulytiengviet/bila-g2p/wasm-runtime/sea_g2p_rs.wasm';
const DICT='https://raw.githubusercontent.com/xulytiengviet/bila-g2p/'+SOURCE+'/python/sea_g2p/sea_g2p.bin';
const CACHE='bila-g2p-pinned-'+SOURCE;
async function verified(cache,url,hash){
 let r=await cache.match(url);if(!r){r=await fetch(url,{cache:'no-store'});if(!r.ok)throw Error('G2P HTTP '+r.status);}
 const bytes=await r.arrayBuffer(), actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 if(actual!==hash){await cache.delete(url);throw Error('G2P SHA-256 không khớp');}
 await cache.put(url,new Response(bytes));return bytes;
}
export async function loadG2P(){
 const cache=await caches.open(CACHE);
 const wasm=await verified(cache,WASM,'4ccdebc05531e4a4b7fb1c905f51f0aacceebaf155b2da16af00426e17491a48');
 const dict=await verified(cache,DICT,'4346e690d0711ebc5231e7a42c5c88aaf6e40377e894b4617c018fd81c6f4096');
 const {instance}=await WebAssembly.instantiate(wasm,{}),e=instance.exports;
 function withBytes(bytes,fn){const p=e.bila_alloc(bytes.length);try{new Uint8Array(e.memory.buffer,p,bytes.length).set(bytes);return fn(p,bytes.length);}finally{e.bila_free(p,bytes.length);}}
 if(!withBytes(new Uint8Array(dict),e.bila_init))throw Error('Không khởi tạo được từ điển G2P');
 return {source:SOURCE,phonemize(text){const b=new TextEncoder().encode(text);if(!b.length)return '';if(b.length>16384)throw Error('G2P vượt giới hạn 16 KB');if(!withBytes(b,e.bila_phonemize))throw Error('WASM G2P thất bại');return new TextDecoder().decode(new Uint8Array(e.memory.buffer,e.bila_result_ptr(),e.bila_result_len()));}};
}
