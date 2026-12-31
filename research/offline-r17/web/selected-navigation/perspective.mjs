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
 const points=[];for(let i=0;i<v.length;i+=3){const x=v[i]-c.x,y=v[i+1]-c.y,z=v[i+2]-c.z;points.push([cos*x-sin*z,y,sin*x+cos*z]);}
 let visits=0,clipped=0;
 function clip(poly){const a=[];for(let i=0;i<poly.length;i++){const p=poly[i],q=poly[(i+1)%poly.length],inside=p[2]>=NEAR,next=q[2]>=NEAR;if(inside)a.push(p);if(inside!==next){const k=(NEAR-p[2])/(q[2]-p[2]);a.push([p[0]+k*(q[0]-p[0]),p[1]+k*(q[1]-p[1]),NEAR]);}}return a;}
 function draw(a,b,d,id){
  // Keep reference operation order; hoist triangle invariants and avoid per-pixel arrays.
  const ax=N/2+FOCAL*a[0]/a[2],ay=N/2-FOCAL*a[1]/a[2],az=1/a[2];
  const bx=N/2+FOCAL*b[0]/b[2],by=N/2-FOCAL*b[1]/b[2],bz=1/b[2];
  const cx=N/2+FOCAL*d[0]/d[2],cy=N/2-FOCAL*d[1]/d[2],cz=1/d[2];
  const abx=bx-ax,aby=by-ay,bcx=cx-bx,bcy=cy-by,cax=ax-cx,cay=ay-cy;
  const area=abx*(cy-ay)-aby*(cx-ax);if(Math.abs(area)<1e-10)return;
  const lx=Math.max(0,Math.floor(Math.min(ax,bx,cx))),ly=Math.max(0,Math.floor(Math.min(ay,by,cy)));
  const hx=Math.min(N-1,Math.ceil(Math.max(ax,bx,cx))),hy=Math.min(N-1,Math.ceil(Math.max(ay,by,cy)));
  const k=f[4*id+3],red=55+25*k,green=180-15*k,blue=230-20*k;
  for(let y=ly;y<=hy;y++)for(let x=lx;x<=hx;x++){
   if(++visits>4000000)throw Error('raster work budget');
   const u=(bcx*(y+.5-by)-bcy*(x+.5-bx))/area,w=(cax*(y+.5-cy)-cay*(x+.5-cx))/area,r=1-u-w;if(Math.min(u,w,r)<-1e-10)continue;
   const inv=u*az+w*bz+r*cz,i=y*N+x;
   if(inv<depth[i]-1e-12||(Math.abs(inv-depth[i])<=1e-12&&faces[i]>=0&&id>=faces[i]))continue;
   depth[i]=inv;faces[i]=id;const j=4*i;pixels[j]=red;pixels[j+1]=green;pixels[j+2]=blue;pixels[j+3]=255;
  }
 }
 for(let i=0;i<t.length;i+=3){const a=points[t[i]],b=points[t[i+1]],d=points[t[i+2]],id=Math.floor(i/6);if(a[2]<NEAR||b[2]<NEAR||d[2]<NEAR){clipped++;const poly=clip([a,b,d]);for(let k=1;k+1<poly.length;k++)draw(poly[0],poly[k],poly[k+1],id);}else draw(a,b,d,id);}
 return {pixels,depth,faces,visits,clipped,size:N};
}
