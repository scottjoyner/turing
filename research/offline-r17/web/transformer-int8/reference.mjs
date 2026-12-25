// Independent full-prefix FP64 oracle with exact Math.exp and no KV cache.
export function reference(w,tokens){
 const D=8,F=16,V=16,base=384,stride=512;
 const norm=x=>{const z=Math.sqrt(x.reduce((s,v)=>s+v*v,0)/D+1e-5);return x.map(v=>v/z)};
 const mat=(x,off,rows)=>Array.from({length:rows},(_,i)=>x.reduce((s,v,j)=>s+v*w[off+i*x.length+j],0));
 let x=tokens.map((t,p)=>Array.from({length:D},(_,j)=>w[t*D+j]+w[V*D+p*D+j]));
 for(let layer=0;layer<2;layer++){
  const b=base+layer*stride,n=x.map(norm),q=n.map(v=>mat(v,b,D)),k=n.map(v=>mat(v,b+64,D)),v=n.map(v=>mat(v,b+128,D));
  x=x.map((old,t)=>{
   const a=[];
   for(let h=0;h<2;h++){
    const off=h*4,scores=k.slice(0,t+1).map(kk=>q[t].slice(off,off+4).reduce((s,u,j)=>s+u*kk[off+j],0)/2);
    const mx=Math.max(...scores),p=scores.map(s=>Math.exp(s-mx)),z=p.reduce((s,u)=>s+u,0);
    for(let j=0;j<4;j++)a.push(p.reduce((s,u,i)=>s+u*v[i][off+j],0)/z);
   }
   const y=mat(a,b+192,D).map((u,i)=>u+old[i]);
   const f=mat(norm(y),b+256,F).map(u=>Math.max(0,u));
   return mat(f,b+384,D).map((u,i)=>u+y[i]);
  });
 }
 return mat(norm(x.at(-1)),base+2*stride,V);
}
