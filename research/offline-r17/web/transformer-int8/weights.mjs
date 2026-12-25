export const spec={width:8,heads:2,layers:2,ff:16,vocab:16,context:32,count:1536,block:32,blocks:48};
const header=32,magic='TURINGQ1',maxScale=Math.fround(2/127),scaleOff=header,weightOff=header+spec.blocks*4;
const fields=[1,8,2,2,16,16,32,1536,32,48];
export async function digest(bytes){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('')}
export function encode(w){
 if(w.length!==spec.count||!Array.from(w).every(x=>Number.isFinite(x)&&Math.abs(x)<=2))throw Error('weights');
 const bytes=new Uint8Array(weightOff+spec.count),v=new DataView(bytes.buffer);
 bytes.set(new TextEncoder().encode(magic));fields.forEach((x,i)=>v.setUint16(8+i*2,x,true));
 for(let b=0;b<spec.blocks;b++){
  const peak=Math.max(...Array.from(w.slice(b*32,b*32+32),Math.abs));
  const s=Math.fround(Math.max(peak/127,1e-30));v.setFloat32(scaleOff+b*4,s,true);
  for(let j=0;j<32;j++)v.setInt8(weightOff+b*32+j,Math.max(-127,Math.min(127,Math.round(w[b*32+j]/s))));
 }
 return bytes;
}
export async function load(m,bytes,expected){
 if(!(bytes instanceof Uint8Array)||bytes.length!==weightOff+spec.count||! /^[a-f0-9]{64}$/.test(expected))throw Error('checkpoint length or digest');
 bytes=bytes.slice();if(await digest(bytes)!==expected)throw Error('checkpoint digest');
 const v=new DataView(bytes.buffer);
 if(new TextDecoder().decode(bytes.slice(0,8))!==magic||fields.some((x,i)=>v.getUint16(8+i*2,true)!==x)||bytes.slice(28,32).some(x=>x!==0)||m.count()!==spec.count||m.blocks()!==spec.blocks)throw Error('checkpoint format');
 const s=Array.from({length:spec.blocks},(_,i)=>v.getFloat32(scaleOff+i*4,true)),q=Array.from({length:spec.count},(_,i)=>v.getInt8(weightOff+i));
 if(!s.every(x=>Number.isFinite(x)&&x>0&&x<=maxScale)||q.some(x=>x===-128))throw Error('checkpoint weights');
 m.begin();s.forEach((x,i)=>{if(m.put_scale(i,x)!==0)throw Error('scale admission')});q.forEach((x,i)=>{if(m.put(i,x)!==0)throw Error('weight admission')});if(m.commit()!==0)throw Error('commit');
 return q.map((x,i)=>Math.fround(x*s[Math.floor(i/32)]));
}
export function fixture(seed){return Array.from({length:spec.count},(_,i)=>Math.fround(Math.sin(i*17+seed)*.25))}
