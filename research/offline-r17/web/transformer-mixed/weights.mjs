import {digest} from '../transformer-int8/weights.mjs';
export {digest};
const N=1536,P=512,Q=1024,B=32,S=32,HEADER=32,SO=HEADER+P*4,QO=SO+S*4;
export const size=QO+Q;
const fields=[1,8,2,2,16,16,32,N,B,33]; // fixed mask 33: embedding + output FP32
export function encode(w){
 if(w.length!==N||!Array.from(w).every(x=>Number.isFinite(x)&&Math.abs(x)<=2))throw Error('weights');
 const b=new Uint8Array(size),v=new DataView(b.buffer);b.set(new TextEncoder().encode('TURINGM1'));fields.forEach((x,i)=>v.setUint16(8+i*2,x,true));
 for(let i=0;i<P;i++)v.setFloat32(HEADER+i*4,w[i<384?i:i+1024],true);
 for(let k=0;k<S;k++){const x=w.slice(384+k*B,384+(k+1)*B),s=Math.fround(Math.max(Math.max(...Array.from(x,Math.abs))/127,1e-30));v.setFloat32(SO+k*4,s,true);for(let j=0;j<B;j++)v.setInt8(QO+k*B+j,Math.max(-127,Math.min(127,Math.round(x[j]/s))));}
 return b;
}
export async function load(m,b,expected){
 if(!(b instanceof Uint8Array)||b.length!==size||!/^[a-f0-9]{64}$/.test(expected))throw Error('length or digest');
 b=b.slice();if(await digest(b)!==expected)throw Error('digest');const v=new DataView(b.buffer);
 if(new TextDecoder().decode(b.slice(0,8))!=='TURINGM1'||fields.some((x,i)=>v.getUint16(8+i*2,true)!==x)||b.slice(28,32).some(x=>x!==0)||m.count()!==N||m.blocks()!==S)throw Error('format');
 const p=Array.from({length:P},(_,i)=>v.getFloat32(HEADER+i*4,true)),s=Array.from({length:S},(_,i)=>v.getFloat32(SO+i*4,true)),q=Array.from({length:Q},(_,i)=>v.getInt8(QO+i));
 if(!p.every(x=>Number.isFinite(x)&&Math.abs(x)<=2)||!s.every(x=>Number.isFinite(x)&&x>0&&x<=Math.fround(2/127))||q.some(x=>x===-128))throw Error('weights');
 m.begin();for(const [xs,put] of [[p,m.put_fp],[s,m.put_scale],[q,m.put]])xs.forEach((x,i)=>{if(put(i,x)!==0)throw Error('admission')});if(m.commit()!==0)throw Error('commit');
 return [...p.slice(0,384),...q.map((x,i)=>Math.fround(x*s[Math.floor(i/B)])),...p.slice(384)];
}
