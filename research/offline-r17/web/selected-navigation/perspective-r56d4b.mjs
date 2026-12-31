// R56B bounded CPU depth-buffer perspective renderer for admitted TURMESH1.
// Camera coordinates are lattice units, not physical camera calibration.
const N=128,FOCAL=96,NEAR=.25;
export const initial=()=>({x:0,y:0,z:0,yaw:0});
export function move(camera,action){
 const c={...camera};if(action==='left')c.x--;else if(action==='right')c.x++;else if(action==='forward')c.z++;else if(action==='back')c.z--;else if(action==='turn-left')c.yaw--;else if(action==='turn-right')c.yaw++;else if(action==='reset')return initial();else throw Error('unknown action');
 c.x=Math.max(-8,Math.min(8,c.x));c.z=Math.max(-4,Math.min(4,c.z));c.yaw=Math.max(-3,Math.min(3,c.yaw));return c;
}
export function cameraBasis(c){
 if(!c||!Number.isInteger(c.x)||Math.abs(c.x)>8||c.y!==0||!Number.isInteger(c.z)||c.z< -4||c.z>4||!Number.isInteger(c.yaw)||Math.abs(c.yaw)>3)throw Error('camera bounds');
 const a=c.yaw*Math.PI/24;return {cos:Math.cos(a),sin:Math.sin(a)};
}
export function render(mesh,c){
 const {cos,sin}=cameraBasis(c),{vertices:v,triangles:t,faceRows:f}=mesh;
 if(v.length>65536*3||t.length>32768*6||f.length!==t.length/6*4)throw Error('geometry budget');
 const pixels=new Uint8ClampedArray(N*N*4),depth=new Float64Array(N*N),faces=new Int32Array(N*N).fill(-1);
 for(let i=0;i<N*N;i++){pixels[4*i]=18;pixels[4*i+1]=24;pixels[4*i+2]=34;pixels[4*i+3]=255;}
 const points=[],projected=[];
 const project=([x,y,z])=>[N/2+FOCAL*x/z,N/2-FOCAL*y/z,1/z];
 for(let i=0;i<v.length;i+=3){const x=v[i]-c.x,y=v[i+1]-c.y,z=v[i+2]-c.z,p=[cos*x-sin*z,y,sin*x+cos*z];points.push(p);projected.push(p[2]>=NEAR?project(p):null);}
 let visits=0,clipped=0;
 function clip(poly){const a=[];for(let i=0;i<poly.length;i++){const p=poly[i],q=poly[(i+1)%poly.length],inside=p[2]>=NEAR,next=q[2]>=NEAR;if(inside)a.push(p);if(inside!==next){const k=(NEAR-p[2])/(q[2]-p[2]);a.push([p[0]+k*(q[0]-p[0]),p[1]+k*(q[1]-p[1]),NEAR]);}}return a;}
 function draw(A,B,C,id){
  // Preserve cached projection and hoist triangle edge invariants.
  const abx=B[0]-A[0],aby=B[1]-A[1],bcx=C[0]-B[0],bcy=C[1]-B[1],cax=A[0]-C[0],cay=A[1]-C[1];
  const area=abx*(C[1]-A[1])-aby*(C[0]-A[0]);if(Math.abs(area)<1e-10)return;
  const lo=[Math.max(0,Math.floor(Math.min(A[0],B[0],C[0]))),Math.max(0,Math.floor(Math.min(A[1],B[1],C[1])))],hi=[Math.min(N-1,Math.ceil(Math.max(A[0],B[0],C[0]))),Math.min(N-1,Math.ceil(Math.max(A[1],B[1],C[1])))];
  const k=f[4*id+3],red=55+25*k,green=180-15*k,blue=230-20*k;
  for(let y=lo[1];y<=hi[1];y++)for(let x=lo[0];x<=hi[0];x++){
   if(++visits>4000000)throw Error('raster work budget');
   const u=(bcx*(y+.5-B[1])-bcy*(x+.5-B[0]))/area,w=(cax*(y+.5-C[1])-cay*(x+.5-C[0]))/area,r=1-u-w;if(Math.min(u,w,r)<-1e-10)continue;
   const inv=u*A[2]+w*B[2]+r*C[2],i=y*N+x;
   if(inv<depth[i]-1e-12||(Math.abs(inv-depth[i])<=1e-12&&faces[i]>=0&&id>=faces[i]))continue;
   depth[i]=inv;faces[i]=id;const offset=4*i;pixels[offset]=red;pixels[offset+1]=green;pixels[offset+2]=blue;pixels[offset+3]=255;
  }
 }
 for(let i=0;i<t.length;i+=3){
  const u=t[i],v=t[i+1],w=t[i+2],id=Math.floor(i/6),A=projected[u],B=projected[v],C=projected[w];
  if(A&&B&&C){draw(A,B,C,id);continue;}
  clipped++;const b=clip([points[u],points[v],points[w]]).map(project);for(let k=1;k+1<b.length;k++)draw(b[0],b[k],b[k+1],id);
 }
 return {pixels,depth,faces,visits,clipped,size:N};
}
