// Export only a detached result of the existing authority-admitted mesh operation.
import {encodeMesh} from './artifact.mjs';
export async function exportSelectedMesh(authority,spec,selection,frame,catalogHead,region){
 const b={min:[...region.min],max:[...region.max],strategy:'reuse'};
 const mesh=await authority.mesh(spec,selection,frame,catalogHead,b);
 return encodeMesh(mesh,b);
}
