// GEO-006: bounded, height-aware geometry preparation; no external dependencies.
const valid=p=>Array.isArray(p)&&p.length===3&&p.every(v=>Number.isFinite(v)&&Math.abs(v)<=100000);
export function prepare(w){
  if(w.schema!=="turing.geoworld.graded-world.v0"||!Array.isArray(w.attribution)||!Array.isArray(w.roads)||w.roads.length>50000)throw Error("invalid world");
  const t=w.terrain,n=t.side;
  if(!Number.isInteger(n)||n<2||n>257||!Array.isArray(t.vertices_xyz_m)||t.vertices_xyz_m.length!==n*n||!t.vertices_xyz_m.every(valid))throw Error("invalid terrain");
  const terrain=[],roads=[],seen=new Set();let samples=0;
  const tri=(out,a,b,c)=>out.push(...a,...b,...c);
  for(let j=0;j<n-1;j++)for(let i=0;i<n-1;i++){
    const a=j*n+i,b=a+1,c=a+n,d=c+1,v=t.vertices_xyz_m;
    tri(terrain,v[a],v[c],v[b]);tri(terrain,v[b],v[c],v[d]);
  }
  for(const r of w.roads){
    if(typeof r.id!=="string"||seen.has(r.id)||!Array.isArray(r.samples_xyz_m)||r.samples_xyz_m.length<2)throw Error("invalid road");
    seen.add(r.id);samples+=r.samples_xyz_m.length;if(samples>100000||!r.samples_xyz_m.every(valid))throw Error("sample budget or coordinate");
    const half=r.highway==="service"?1.75:3.5;
    for(let i=1;i<r.samples_xyz_m.length;i++){
      const a=r.samples_xyz_m[i-1],b=r.samples_xyz_m[i],dx=b[0]-a[0],dz=b[2]-a[2],d=Math.hypot(dx,dz);
      if(d===0)continue;
      const nx=-dz/d*half,nz=dx/d*half;
      const v=(p,s)=>[p[0]+s*nx,p[1]+.08,p[2]+s*nz];
      const ap=v(a,1),am=v(a,-1),bp=v(b,1),bm=v(b,-1);
      tri(roads,ap,bp,am);tri(roads,am,bp,bm);
    }
  }
  return {terrain:new Float32Array(terrain),roads:new Float32Array(roads),samples};
}
// Column-major OpenGL matrix, y-up, camera points along positive z at yaw=0.
export function cameraMatrix(x,y,z,yaw,pitch,aspect,near=.5,far=3000){
  if(![x,y,z,yaw,pitch,aspect,near,far].every(Number.isFinite)||aspect<=0||near<=0||far<=near)throw Error("invalid camera");
  const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
  const right=[-cy,0,sy],up=[-sy*sp,cp,-cy*sp],back=[-sy*cp,-sp,-cy*cp],p=[x,y,z];
  const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
  const view=[right[0],up[0],back[0],0,right[1],up[1],back[1],0,right[2],up[2],back[2],0,-dot(right,p),-dot(up,p),-dot(back,p),1];
  const f=1/Math.tan(Math.PI/6),proj=[f/aspect,0,0,0,0,f,0,0,0,0,(far+near)/(near-far),-1,0,0,2*far*near/(near-far),0];
  return new Float32Array(Array.from({length:16},(_,i)=>{const col=i>>2,row=i%4;return [0,1,2,3].reduce((s,k)=>s+proj[k*4+row]*view[col*4+k],0);}));
}

// Footprint meshes are admitted only against the exact selected graded-world bytes.
export function prepareBuildings(w,worldHash){
  if(w.schema!=="turing.geoworld.buildings.v0"||w.graded_world_sha256!==worldHash||!/^[a-f0-9]{64}$/.test(worldHash)||!Array.isArray(w.buildings)||w.buildings.length>10000)throw Error("building source mismatch or budget");
  let out=[],seen=new Set();
  for(const b of w.buildings){
    if(typeof b.id!=="string"||seen.has(b.id)||!Array.isArray(b.vertices_xyz_m)||b.vertices_xyz_m.length>1024||!b.vertices_xyz_m.every(valid)||!Array.isArray(b.triangles)||b.triangles.length>2048)throw Error("invalid building");
    seen.add(b.id);
    for(const f of b.triangles){
      if(!Array.isArray(f)||f.length!==3||new Set(f).size!==3||!f.every(i=>Number.isInteger(i)&&i>=0&&i<b.vertices_xyz_m.length))throw Error("invalid building face");
      if(out.length>=9000000)throw Error("building triangle budget");
      for(const i of f)out.push(...b.vertices_xyz_m[i]);
    }
  }
  return new Float32Array(out);
}
