import {digest} from '../transformer-int8/weights.mjs';
export {digest};
const N=6144,B=32,NB=N/B,HEADER=32,ENTRY=8,START=HEADER+NB*ENTRY;
export const policies=Object.freeze([[.00025,.0005],[.00025,.001],[.0005,.001],[.001,.001],[.001,.002],[.002,.002]].map(Object.freeze));
export function quantize(w,policy){
 if(w.length!==N||!Array.from(w).every(x=>Number.isFinite(x)&&Math.abs(x)<=2))throw Error('weights');
 if(!Number.isInteger(policy)||policy<0||policy>=policies.length)throw Error('policy');
 const blocks=[],decoded=[];
 for(let b=0;b<NB;b++){
  const x=Array.from(w.slice(b*B,(b+1)*B),Math.fround),peak=Math.max(...x.map(Math.abs));
  const candidate=width=>{const max=width===1?127:32767,s=Math.fround(Math.max(peak/max,1e-30));const q=x.map(v=>Math.max(-max,Math.min(max,Math.round(v/s)))||0),d=q.map(v=>Math.fround(v*s));return {width,s,q,d,error:Math.max(...d.map((v,i)=>Math.abs(v-x[i])))};};
  let c=candidate(1);if(c.error>policies[policy][b<48||b>=176?0:1])c=candidate(2);
  blocks.push(c);decoded.push(...c.d);
 }
 return {blocks,decoded};
}
export function encode(w,policy){
 const {blocks}=quantize(w,policy),bytes=START+blocks.reduce((s,b)=>s+B*b.width,0),out=new Uint8Array(bytes),v=new DataView(out.buffer);
 out.set(new TextEncoder().encode('TURINGW1'));[1,16,4,2,32,32,64,N,B,NB].forEach((x,i)=>v.setUint16(8+i*2,x,true));let p=START;
 for(const [i,b] of blocks.entries()){v.setUint8(HEADER+i*ENTRY,b.width);v.setFloat32(HEADER+i*ENTRY+4,b.s,true);for(const q of b.q){if(b.width===1)v.setInt8(p,q);else v.setInt16(p,q,true);p+=b.width;}}
 return out;
}
export async function load(m,bytes,expected){
 if(!(bytes instanceof Uint8Array)||bytes.length<START+N||bytes.length>START+2*N||typeof expected!=='string'||!/^[a-f0-9]{64}$/.test(expected))throw Error('length or digest');
 const data=new Uint8Array(bytes);if(await digest(data)!==expected)throw Error('digest');const v=new DataView(data.buffer);
 if(new TextDecoder().decode(data.slice(0,8))!=='TURINGW1'||[1,16,4,2,32,32,64,N,B,NB].some((x,i)=>v.getUint16(8+i*2,true)!==x)||data.slice(28,32).some(x=>x!==0)||m.count()!==N||m.blocks()!==NB)throw Error('format');
 const blocks=[],decoded=[];let p=START;
 for(let i=0;i<NB;i++){
  const off=HEADER+i*ENTRY,width=v.getUint8(off),s=v.getFloat32(off+4,true),max=width===1?127:32767;
  if((width!==1&&width!==2)||data.slice(off+1,off+4).some(x=>x!==0)||!Number.isFinite(s)||s<=0||s>Math.fround(2/max)||p+B*width>data.length)throw Error('block');
  const q=[];for(let j=0;j<B;j++){const x=width===1?v.getInt8(p):v.getInt16(p,true);p+=width;if(x< -max)throw Error('weight');q.push(x);decoded.push(Math.fround(x*s));}
  blocks.push({width,s,q});
 }
 if(p!==data.length)throw Error('trailing bytes');
 m.begin();for(const b of blocks){if(m.block(b.width,b.s)!==0)throw Error('block admission');for(const q of b.q)if(m.put(q)!==0)throw Error('weight admission');}
 if(m.commit()!==0)throw Error('commit');return decoded;
}
