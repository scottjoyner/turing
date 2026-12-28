import {openCatalogMesh} from '../depth-catalog-mesh/mesh.mjs';
const MIN=-2176,MAX=2176,LIMIT=32768,VERTICES=65536;
const budget=(x,max)=>Number.isInteger(x)&&x>=1&&x<=max;
const axes=d=>{const a=d>>1;return [a,(a+1)%3,(a+2)%3];};
const key=(u,v)=>(v-MIN)*4352+u-MIN;
// Input is the exact oriented unit-face set. Greedy rectangles are deterministic,
// not claimed minimum-cardinality. Never merge opposite normals or distinct planes.
export function mergeUnitFaces(input,{rectangleLimit=LIMIT,vertexLimit=VERTICES}={}){
 if(!(input instanceof Int16Array)||!(input.buffer instanceof ArrayBuffer)||input.length%4||input.length>LIMIT*4||!budget(rectangleLimit,LIMIT)||!budget(vertexLimit,VERTICES))throw Error('face input or budget');
 const groups=new Map(),rectangles=[],vertices=[],indices=[],ids=new Map();
 for(let i=0;i<input.length;i+=4){
  const p=Array.from(input.subarray(i,i+3)),d=input[i+3];
  if(p.some(x=>x<MIN||x>=MAX)||d<0||d>5)throw Error('face coordinate');
  const [a,u,v]=axes(d),plane=p[a],gkey=d*4352+plane-MIN;
  let g=groups.get(gkey);
  if(!g){g={d,plane,rows:[],cells:new Set()};groups.set(gkey,g);}
  const k=key(p[u],p[v]);if(g.cells.has(k))throw Error('duplicate unit face');
  g.cells.add(k);g.rows.push([p[u],p[v]]);
 }
 let covered=0,probes=0;
 function has(g,u,v){probes++;return u>=MIN&&u<MAX&&v>=MIN&&v<MAX&&g.cells.has(key(u,v));}
 function vertex(p){
  const k=p.join(',');let id=ids.get(k);
  if(id===undefined){id=ids.size;if(id>=vertexLimit)throw Error('compressed vertex capacity');ids.set(k,id);vertices.push(...p);}
  return id;
 }
 for(const [_,g] of [...groups].sort((a,b)=>a[0]-b[0])){
  g.rows.sort((a,b)=>a[1]-b[1]||a[0]-b[0]);
  const [a,u,v]=axes(g.d);
  for(const [x,y] of g.rows){
   if(!has(g,x,y))continue;
   let width=1,height=1;
   while(has(g,x+width,y))width++;
   outer:while(y+height<MAX){
    for(let dx=0;dx<width;dx++)if(!has(g,x+dx,y+height))break outer;
    height++;
   }
   if(rectangles.length/6>=rectangleLimit)throw Error('rectangle capacity');
   for(let dy=0;dy<height;dy++)for(let dx=0;dx<width;dx++){
    if(!g.cells.delete(key(x+dx,y+dy)))throw Error('coverage invariant');covered++;
   }
   const base=[0,0,0];base[a]=g.plane;base[u]=x;base[v]=y;
   rectangles.push(...base,g.d,width,height);
   const p=base.slice();p[a]+=g.d%2;
   const q=p.slice(),r=p.slice(),s=p.slice();q[u]+=width;r[u]+=width;r[v]+=height;s[v]+=height;
   const corners=(g.d%2?[p,q,r,s]:[p,s,r,q]).map(vertex);
   indices.push(corners[0],corners[1],corners[2],corners[0],corners[2],corners[3]);
  }
  if(g.cells.size)throw Error('coverage invariant');
 }
 if(covered!==input.length/4)throw Error('coverage invariant');
 const rectangleRows=Int16Array.from(rectangles),positions=Int16Array.from(vertices),triangles=Uint32Array.from(indices);
 return {rectangleRows,vertices:positions,triangles,metrics:{unitFaces:covered,rectangles:rectangleRows.length/6,vertices:positions.length/3,triangles:triangles.length/3,probes,payloadBytes:rectangleRows.byteLength+positions.byteLength+triangles.byteLength}};
}
export async function openCompressedCatalogMesh(config){
 const mesh=await openCatalogMesh(config);
 async function compress({rectangleLimit=LIMIT,compressedVertexLimit=VERTICES,...bounds}={}){
  if(!budget(rectangleLimit,LIMIT)||!budget(compressedVertexLimit,VERTICES))throw Error('compression budget');
  const base=await mesh.mesh(bounds),out=mergeUnitFaces(base.faceRows,{rectangleLimit,vertexLimit:compressedVertexLimit});
  return {head:{...base.head},cell:base.cell,...out,metrics:{...out.metrics,baselinePayloadBytes:base.metrics.payloadBytes,baselineTriangles:base.metrics.triangles,baselineVertices:base.metrics.vertices,tiles:base.metrics.tiles,coreVoxels:base.metrics.coreVoxels,partitionVerifications:base.metrics.partitionVerifications,projectedSamples:base.metrics.projectedSamples}};
 }
 return Object.freeze({manifest:()=>mesh.manifest(),compress});
}
