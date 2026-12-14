// Speech recognition consumes only the audio samples. It never reads bvIR.
export function pcm16k(bytes) {
  const check=ok=>{if(!ok) throw Error('Chỉ nhận WAV PCM 16 bit, mono hoặc stereo, 8–48 kHz, tối đa 5 phút.');};
  check(Buffer.isBuffer(bytes)&&bytes.length>=44&&bytes.toString('ascii',0,4)==='RIFF'&&
    bytes.toString('ascii',8,12)==='WAVE'&&bytes.readUInt32LE(4)===bytes.length-8);
  let rate,channels,data;
  for(let pos=12;pos<bytes.length;) {
    check(pos+8<=bytes.length);
    const tag=bytes.toString('latin1',pos,pos+4),len=bytes.readUInt32LE(pos+4);
    pos+=8;
    check(len+(len%2)<=bytes.length-pos);
    if(tag==='fmt ') {
      check(!rate&&len>=16&&bytes.readUInt16LE(pos)===1&&bytes.readUInt16LE(pos+14)===16);
      channels=bytes.readUInt16LE(pos+2);
      rate=bytes.readUInt32LE(pos+4);
      check((channels===1||channels===2)&&rate>=8000&&rate<=48000&&
        bytes.readUInt16LE(pos+12)===2*channels&&bytes.readUInt32LE(pos+8)===rate*2*channels);
    } else if(tag==='data') {
      check(!data&&rate&&len&&len%(channels*2)===0);
      data=bytes.subarray(pos,pos+len);
    }
    pos+=len+len%2;
  }
  check(data);
  const count=data.length/(channels*2);
  check(count/rate<=300);
  function mono(i) {
    const p=i*channels*2;
    return channels===1?data.readInt16LE(p)/32768:(data.readInt16LE(p)+data.readInt16LE(p+2))/65536;
  }
  const pcm=new Float32Array(Math.floor(count*16000/rate));
  const step=rate/16000;
  for(let i=0;i<pcm.length;i++) {
    const a=i*step,b=Math.min((i+1)*step,count);
    if(step<=1) {
      const k=Math.floor(a),f=a-k;
      pcm[i]=mono(k)*(1-f)+mono(Math.min(k+1,count-1))*f;
    } else {
      // Area average over each destination interval, including fractional samples.
      let sum=0;
      for(let k=Math.floor(a);k<b;k++) sum+=mono(k)*(Math.min(b,k+1)-Math.max(a,k));
      pcm[i]=sum/(b-a);
    }
  }
  if(!pcm.some(x=>Math.abs(x)>.002)) throw Error('Không có tín hiệu nghe được.');
  return pcm;
}
