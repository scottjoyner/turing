import {encode,quantize,policies} from './weights.mjs';import {calibration} from './fixtures.mjs';import {reference} from '../transformer-int8/reference.mjs';
const argmax=v=>v.indexOf(Math.max(...v));
for(let policy=0;policy<policies.length;policy++){
 let max=0,agree=0,total=0,bytes=0,i=0;
 for(const w of calibration()){
  const q=quantize(w,policy).decoded;bytes+=encode(w,policy).length;const prefix=[];
  for(let t=0;t<32;t++){prefix.push((t*3+i)%16);const a=reference(w,prefix),b=reference(q,prefix);max=Math.max(max,...a.map((x,j)=>Math.abs(x-b[j])));agree+=argmax(a)===argmax(b);total++;}i++;
 }
 console.log(JSON.stringify({policy,thresholds:policies[policy],max,agree,total,meanBytes:bytes/i}));
}
