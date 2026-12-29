// Bounded 3D correspondence pose fit. Camera points -> world points, same metric unit.
// Horn quaternion absolute orientation; no feature detector or image-only odometry.
const MAX=128;
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const norm=a=>Math.sqrt(dot(a,a));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
function points(p){
 if(!Array.isArray(p)||p.length<4||p.length>MAX)throw Error('correspondence count');
 return p.map(v=>{if(!Array.isArray(v)||v.length!==3||[0,1,2].some(i=>!Number.isFinite(v[i])||Math.abs(v[i])>128))throw Error('point bounds');return [...v];});
}
function center(p){return [0,1,2].map(k=>p.reduce((s,v)=>s+v[k],0)/p.length);}
function spread(p){
 const c=center(p),v=p.map(x=>sub(x,c));
 let a=v[0];for(const x of v)if(norm(x)>norm(a))a=x;
 const scale=norm(a);if(scale<1e-5)throw Error('degenerate spread');
 let area=0;for(const x of v)area=Math.max(area,norm(cross(a,x)));
 if(area<scale*scale*1e-4)throw Error('collinear correspondence');
 return {c,v};
}
// Fixed cyclic Jacobi diagonalization of a real symmetric 4x4 matrix.
function eigen(A){
 const V=Array.from({length:4},(_,i)=>Array.from({length:4},(_,j)=>i===j?1:0));
 let rotations=0;
 for(let sweep=0;sweep<32;sweep++){
  for(let p=0;p<4;p++)for(let q=p+1;q<4;q++){
   const a=A[p][p],b=A[q][q],h=A[p][q];
   if(Math.abs(h)<=1e-14*Math.max(1,Math.abs(a),Math.abs(b)))continue;
   const theta=.5*Math.atan2(2*h,b-a),c=Math.cos(theta),s=Math.sin(theta);
   for(let k=0;k<4;k++)if(k!==p&&k!==q){
    const x=A[k][p],y=A[k][q];
    A[k][p]=A[p][k]=c*x-s*y;A[k][q]=A[q][k]=s*x+c*y;
   }
   A[p][p]=c*c*a-2*s*c*h+s*s*b;A[q][q]=s*s*a+2*s*c*h+c*c*b;A[p][q]=A[q][p]=0;
   for(let k=0;k<4;k++){const x=V[k][p],y=V[k][q];V[k][p]=c*x-s*y;V[k][q]=s*x+c*y;}rotations++;
  }
 }
 const diag=A.map((r,i)=>r[i]),ids=[0,1,2,3].sort((i,j)=>diag[j]-diag[i]);
 const off=Math.max(...A.flatMap((r,i)=>r.map((v,j)=>i===j?0:Math.abs(v))));
 if(off>1e-10*Math.max(1,...diag.map(Math.abs))||diag[ids[0]]-diag[ids[1]]<1e-10*Math.max(1,Math.abs(diag[ids[0]])))throw Error('ambiguous rotation');
 let q=V.map(r=>r[ids[0]]);const n=norm(q);q=q.map(x=>x/n);if(q[0]<0)q=q.map(x=>-x);
 return {q,rotations};
}
export function fitPose(camera,world,{maxRms=.01,maxResidual=.03}={}){
 const a=points(camera),b=points(world);
 if(a.length!==b.length||!Number.isFinite(maxRms)||maxRms<=0||maxRms>.25||!Number.isFinite(maxResidual)||maxResidual<maxRms||maxResidual>1)throw Error('pose budget');
 const x=spread(a),y=spread(b),S=Array.from({length:3},()=>[0,0,0]);
 for(let i=0;i<a.length;i++)for(let j=0;j<3;j++)for(let k=0;k<3;k++)S[j][k]+=x.v[i][j]*y.v[i][k];
 const [[xx,xy,xz],[yx,yy,yz],[zx,zy,zz]]=S;
 const {q:[w,u,v,z],rotations}=eigen([[xx+yy+zz,yz-zy,zx-xz,xy-yx],[yz-zy,xx-yy-zz,xy+yx,zx+xz],[zx-xz,xy+yx,-xx+yy-zz,yz+zy],[xy-yx,zx+xz,yz+zy,-xx-yy+zz]]);
 const R=[[1-2*(v*v+z*z),2*(u*v-z*w),2*(u*z+v*w)],[2*(u*v+z*w),1-2*(u*u+z*z),2*(v*z-u*w)],[2*(u*z-v*w),2*(v*z+u*w),1-2*(u*u+v*v)]];
 const t=y.c.map((v,i)=>v-dot(R[i],x.c));
 const residual=a.map((p,i)=>norm(sub(R.map((r,k)=>dot(r,p)+t[k]),b[i])));
 const rms=Math.sqrt(residual.reduce((s,r)=>s+r*r,0)/a.length),max=Math.max(...residual);
 if(rms>maxRms||max>maxResidual)throw Error('pose residual admission');
 const pose=R.flatMap((r,i)=>[...r,t[i]]);
 if(pose.some(v=>!Number.isFinite(v)||Math.abs(v)>128))throw Error('pose wire bounds');
 return {pose,rms,maxResidual:max,correspondences:a.length,rotations,status:'SUPPLIED_3D_CORRESPONDENCE_FIT'};
}
