import {draw} from '../affine/render.mjs';
// Face order matches fusion.c: -X,+X,-Y,+Y,-Z,+Z.
const faces=[[[0,0,0],[0,0,1],[0,1,1],[0,1,0]],[[1,0,0],[1,1,0],[1,1,1],[1,0,1]],[[0,0,0],[1,0,0],[1,0,1],[0,0,1]],[[0,1,0],[0,1,1],[1,1,1],[1,1,0]],[[0,0,0],[0,1,0],[1,1,0],[1,0,0]],[[0,0,1],[1,0,1],[1,1,1],[0,1,1]]];
export function renderPerspective(f,a,r,node,{near=.1,focal=64,limit=1024}={}){
 const n=f.surface_count();if(!Number.isInteger(limit)||limit<0||limit>1024||n<0||n>limit)throw Error('surface budget');
 r.clear();let pixels=0;
 for(let i=0;i<n;i++){
 const origin=[0,1,2].map(j=>f.surface_coord(i,j)),d=f.surface_coord(i,3);
 if(!faces[d]||origin.some(v=>v<0||v>=32))throw Error('invalid surface');
 const p=faces[d].map(v=>v.map((x,j)=>x+origin[j]));
 for(const ids of [[0,1,2],[0,2,3]])pixels+=draw(a,r,node,ids.flatMap(j=>p[j]),near,focal,[0xff7070b0,0xff9090d0,0xff507090,0xff90b0d0,0xff50b070,0xff70d090][d]);
 }return {faces:n,triangles:n*2,pixelWrites:pixels};
}
