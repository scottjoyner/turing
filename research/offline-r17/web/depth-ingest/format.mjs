import {digest} from '../tokenizer/tokenizer.mjs';
export {digest};
const HEADER=96,MAGIC='TURDEP01',MAX=HEADER+4096*4;
const finite=(x,min,max)=>Number.isFinite(x)&&x>=min&&x<=max;
function validate(f){
 const {width:w,height:h,seq,fx,fy,cx,cy,cell,pose:p,depth:d}=f;
 if(![w,h].every(x=>Number.isInteger(x)&&x>=1&&x<=64)||!Number.isInteger(seq)||seq<1||seq>16)throw Error('frame shape');
 if(!finite(fx,1,4096)||!finite(fy,1,4096)||!finite(cx,-64,128)||!finite(cy,-64,128)||!finite(cell,.125,4))throw Error('calibration');
 if(!Array.isArray(p)||p.length!==12||!p.every(x=>finite(x,-128,128)))throw Error('pose');
 const r=[p.slice(0,3),p.slice(4,7),p.slice(8,11)],dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
 for(let i=0;i<3;i++)for(let j=0;j<3;j++)if(Math.abs(dot(r[i],r[j])-(i===j?1:0))>1e-5)throw Error('nonrigid pose');
 const det=r[0][0]*(r[1][1]*r[2][2]-r[1][2]*r[2][1])-r[0][1]*(r[1][0]*r[2][2]-r[1][2]*r[2][0])+r[0][2]*(r[1][0]*r[2][1]-r[1][1]*r[2][0]);
 if(Math.abs(det-1)>1e-5)throw Error('improper pose');
 if(!Array.isArray(d)||d.length!==w*h||!d.every(x=>finite(x,0,128)))throw Error('depth');
 return f;
}
export function encode(f){
 // Validate the serialized FP32 values, not just higher-precision inputs.
 validate(f);const b=new Uint8Array(HEADER+4*f.depth.length),v=new DataView(b.buffer);b.set(new TextEncoder().encode(MAGIC));
 [1,f.width,f.height,0].forEach((x,i)=>v.setUint16(8+2*i,x,true));v.setUint32(16,f.seq,true);
 [f.fx,f.fy,f.cx,f.cy,f.cell,...f.pose].forEach((x,i)=>v.setFloat32(20+4*i,x,true));f.depth.forEach((x,i)=>v.setFloat32(HEADER+4*i,x,true));parse(b);return b;
}
export function parse(b){
 if(!(b instanceof Uint8Array)||!(b.buffer instanceof ArrayBuffer)||b.length<HEADER+4||b.length>MAX)throw Error('frame bytes');
 const v=new DataView(b.buffer,b.byteOffset,b.byteLength),w=v.getUint16(10,true),h=v.getUint16(12,true);
 if(new TextDecoder().decode(b.subarray(0,8))!==MAGIC||v.getUint16(8,true)!==1||v.getUint16(14,true)!==0||b.subarray(88,96).some(x=>x!==0)||w<1||w>64||h<1||h>64||b.length!==HEADER+4*w*h)throw Error('frame format');
 const [fx,fy,cx,cy,cell,...pose]=Array.from({length:17},(_,i)=>v.getFloat32(20+4*i,true));
 return validate({width:w,height:h,seq:v.getUint32(16,true),fx,fy,cx,cy,cell,pose,depth:Array.from({length:w*h},(_,i)=>v.getFloat32(HEADER+4*i,true))});
}
