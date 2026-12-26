// Offline timing aggregation; no authorization or live retention decisions.
export function summarize(samples){
  if(!Array.isArray(samples)||!samples.length||samples.length>4096||samples.some(x=>!Number.isSafeInteger(x)||x<0))throw Error('invalid timing samples');
  const a=[...samples].sort((x,y)=>x-y),n=a.length;
  const sum=a.reduce((s,x)=>s+x,0);if(!Number.isSafeInteger(sum))throw Error('timing sum overflow');
  return {count:n,total_ns:sum,p50_ns:a[Math.ceil(n*.5)-1],p95_ns:a[Math.ceil(n*.95)-1],min_ns:a[0],max_ns:a[n-1]};
}
export function workPattern(name,count){
  if(!['repeat','cycle','unique'].includes(name)||!Number.isSafeInteger(count)||count<1||count>64)throw Error('invalid workload');
  return Array.from({length:count},(_,i)=>name==='repeat'?0:name==='cycle'?i%4:i);
}
export function timed(fn,clock=process.hrtime.bigint){
  const start=clock(),value=fn(),end=clock(),delta=end-start;
  if(typeof delta!=='bigint'||delta<0n||delta>BigInt(Number.MAX_SAFE_INTEGER))throw Error('invalid timing interval');
  return {value,ns:Number(delta)};
}
