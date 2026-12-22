export const tileKey = (x,z) => String(x) + ':' + String(z);
export function activeTileKeys(cx,cz,radius=3) {
  const out=[];
  for(let z=cz-radius;z<=cz+radius;z++) for(let x=cx-radius;x<=cx+radius;x++) out.push(tileKey(x,z));
  return out;
}
