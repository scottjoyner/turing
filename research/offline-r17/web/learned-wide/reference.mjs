// Independent full-sequence FP64 oracle, no cache or WASM calls.
export function reference(w,tokens){
 const D=16,H=4,F=32,V=32,base=1536,stride=2048;
 const norm=x=>{const z=Math.sqrt(x.reduce((s,v)=>s+v*v,0)/D+1e-5);return x.map(v=>v/z)};
 const mat=(x,off,rows)=>Array.from({length:rows},(_,i)=>x.reduce((s,v,j)=>s+v*w[off+i*x.length+j],0));
 let x=tokens.map((t,p)=>Array.from({length:D},(_,j)=>w[t*D+j]+w[V*D+p*D+j]));
 for(let l=0;l<2;l++){
  const b=base+l*stride,n=x.map(norm),q=n.map(v=>mat(v,b,D)),k=n.map(v=>mat(v,b+D*D,D)),v=n.map(v=>mat(v,b+2*D*D,D));
  x=x.map((old,t)=>{
   const a=[];
   for(let h=0;h<H;h++){
    const off=h*4,scores=k.slice(0,t+1).map(kk=>q[t].slice(off,off+4).reduce((s,u,j)=>s+u*kk[off+j],0)/2);
    const mx=Math.max(...scores),p=scores.map(s=>Math.exp(s-mx)),z=p.reduce((s,u)=>s+u,0);
    for(let j=0;j<4;j++)a.push(p.reduce((s,u,i)=>s+u*v[i][off+j],0)/z);
   }
   const y=mat(a,b+3*D*D,D).map((u,i)=>u+old[i]);
   const f=mat(norm(y),b+4*D*D,F).map(u=>Math.max(0,u));
   return mat(f,b+4*D*D+F*D,D).map((u,i)=>u+y[i]);
  });
 }
 return x.map(v=>mat(norm(v),base+2*stride,V));
}
