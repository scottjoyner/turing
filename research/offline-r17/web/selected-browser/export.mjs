// Export only a detached result of the existing authority-admitted mesh operation.
export async function exportSelectedMesh(authority,spec,selection,frame,catalogHead,region){
 const b={min:[...region.min],max:[...region.max],strategy:'reuse'};
 return authority.meshArtifact(spec,selection,frame,catalogHead,b);
}
