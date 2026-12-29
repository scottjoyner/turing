// Independent ray/axis-aligned unit-face intersection; no triangle projection.
export function reference(mesh,c,x,y){
 const a=c.yaw*Math.PI/24,cos=Math.cos(a),sin=Math.sin(a),u=(x+.5-64)/96,v=(64-y-.5)/96;
 const ray=[cos*u+sin,v,-sin*u+cos],o=[c.x,c.y,c.z],f=mesh.faceRows;
 let best=Infinity,id=-1;
 for(let i=0;i<f.length;i+=4){
  const d=f[i+3],axis=Math.floor(d/2);if(Math.abs(ray[axis])<1e-12)continue;
  const z=(f[i+axis]+d%2-o[axis])/ray[axis];if(z<.25||z>best+1e-9)continue;
  let hit=true;for(let k=0;k<3;k++)if(k!==axis){const p=o[k]+z*ray[k];if(p<f[i+k]-1e-9||p>f[i+k]+1+1e-9)hit=false;}
  if(hit&&(z<best-1e-9||(Math.abs(z-best)<=1e-9&&(id<0||i/4<id)))){best=z;id=i/4;}
 }
 return {id,inv:id<0?0:1/best};
}
export function verify(mesh,c,result){
 let checks=0,covered=0,maxError=0;
 for(let y=2;y<128;y+=4)for(let x=2;x<128;x+=4){
  const r=reference(mesh,c,x,y),i=y*128+x,err=Math.abs(result.depth[i]-r.inv);
  if(r.id!==result.faces[i]||err>1e-9)throw Error('ray parity '+x+','+y+' '+r.id+' '+result.faces[i]);
  if(r.id>=0)covered++;maxError=Math.max(maxError,err);checks++;
 }
 return {checks,covered,maxError};
}
