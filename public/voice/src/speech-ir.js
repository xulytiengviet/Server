/* Bila Speech IR v1 — Long Ngo, MIT. */
(function(root,factory){
 const n=typeof module==='object'&&module.exports;
 const api=factory(n?require('./core.js'):root.RingCore,n?require('./audio.js'):root.RingAudio,n?require('../vendor/cvnss4_0_converter.v5.js'):root.CVNSSConverter);
 if(n)module.exports=api;else root.BilaIR=api;
})(globalThis,function(C,A,V){
 const MAX=896,schema='bila.speech-ir/1',enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}),abc=C.ALPHABET;
 function pack(text,kind='cqn'){
  if(typeof text!=='string'||!['cqn','cvnss'].includes(kind))throw Error('Nguồn không hợp lệ');
  if(text.length>MAX)throw Error('Tối đa 896 byte UTF-8');
  const b=enc.encode(text);if(b.length>MAX||dec.decode(b)!==text)throw Error('Unicode lỗi hoặc vượt 896 byte');
  let s=kind==='cqn'?'VU':'VC',n=b.length;
  for(let i=0;i<4;i++){s+=abc[n%27];n=Math.floor(n/27);}
  for(const x of b)s+=abc[x%27]+abc[Math.floor(x/27)];return s;
 }
 function unpack(s){
  if(typeof s!=='string'||s.length>6+2*MAX||s.length<6||!['VU','VC'].includes(s.slice(0,2))||/[^ A-Z]/.test(s))throw Error('Khung IR lỗi');
  let n=0;for(let i=0;i<4;i++)n+=abc.indexOf(s[2+i])*27**i;
  if(n>MAX||s.length!==6+2*n)throw Error('Sai độ dài IR');
  const b=new Uint8Array(n);for(let i=0;i<n;i++){const x=abc.indexOf(s[6+i*2])+27*abc.indexOf(s[7+i*2]);if(x>255)throw Error('Byte ngoài miền');b[i]=x;}
  return {kind:s.startsWith('VU')?'cqn':'cvnss',text:dec.decode(b)};
 }
 const tones={'\u0300':'huyền','\u0301':'sắc','\u0309':'hỏi','\u0303':'ngã','\u0323':'nặng'};
 function analyze(text){
  return Array.from(text.matchAll(/[\p{L}\p{M}]+/gu),m=>{
   const nfd=m[0].toLowerCase().normalize('NFD'),marks=[...nfd].filter(x=>Object.hasOwn(tones,x));
   const plain=[...nfd].filter(x=>!Object.hasOwn(tones,x)).join('').normalize('NFC');
   const onset=(plain.match(/^(ngh|ch|gh|gi|kh|ng|nh|ph|qu|th|tr|[bcdđghklmnprstvx])(?=[aăâeêioôơuưy])/)||[''])[0];
   const rime=plain.slice(onset.length),valid=marks.length<=1&&/^[aăâeêioôơuưy]+(?:ch|ng|nh|[cmnpt])?$/.test(rime);
   return {spelling:m[0],offset:m.index,onset,rime,coda:valid?(rime.match(/(?:ch|ng|nh|[cmnpt])$/)||[''])[0]:'',tone:marks.length===1?tones[marks[0]]:marks.length?'unknown':'ngang',orthographicCandidate:valid};
  });
 }
 function g2p(text,kind='cqn'){
  const symbols=pack(text,kind),unicode=kind==='cqn'?text:V.fromCvss(text.normalize('NFC')).cqn,cvnss=kind==='cvnss'?text:V.fromCqn(text.normalize('NFC')).cvss;
  const canonical=V.fromCvss(cvnss.normalize('NFC')).cqn;
  const ambiguities=(cvnss.match(/[a-z]+/gi)||[]).map(w=>V.inspectWord(w,'cvss')).filter(x=>x.ambiguous).map(x=>({code:x.input,selected:x.selected,candidates:x.candidates}));
  return {schema,source:{kind,text},unicode,cvnss,canonical,canonicalExact:kind==='cqn'?unicode===canonical:null,ambiguities,syllables:analyze(unicode),symbols,trits:C.symbolsToTrits(symbols)};
 }
 function p2g(ir){if(!ir||ir.schema!==schema)throw Error('Sai phiên bản IR');const s=unpack(ir.symbols);return g2p(s.text,s.kind);}
 function toWav(ir){return A.wavBytes(A.synthesize(p2g(ir).symbols));}
 function fromWav(b){if(!(b instanceof ArrayBuffer)||b.byteLength>44+2*A.SPS*(A.MAX_LEN+11)+65536)throw Error('WAV quá lớn hoặc sai kiểu');const s=unpack(A.decodeWav(b).text);return g2p(s.text,s.kind);}
 return Object.freeze({schema,MAX,pack,unpack,analyze,g2p,p2g,toWav,fromWav});
});