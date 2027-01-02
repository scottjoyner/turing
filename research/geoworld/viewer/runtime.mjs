// Research-only browser host. Coordinates: metres, east/right, south/forward.
const integer = Number.isSafeInteger;
const hex = v => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const key = (x,z) => x+":"+z;
export async function sha256(bytes) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(v=>v.toString(16).padStart(2,"0")).join("");
}
export function indexManifest(m) {
  if(m.schema!=="turing.geoworld.road-package.v0" || !integer(m.tile_width_mm) || m.tile_width_mm<1000 || m.tile_width_mm>4096000 ||
     !Array.isArray(m.tiles) || m.tiles.length>100000 || !hex(m.source_graph_sha256) ||
     typeof m.attribution!=="string" || typeof m.license!=="string") throw Error("invalid manifest");
  const entries=new Map(); let pieces=0;
  for(const e of m.tiles){
    if(!Array.isArray(e.key)||e.key.length!==2||!e.key.every(v=>integer(v)&&Math.abs(v)<=1000000)||
       e.file!==`tile_${e.key[0]}_${e.key[1]}.json`||!hex(e.sha256)||
       !integer(e.bytes)||e.bytes<1||e.bytes>2097152||!integer(e.pieces)||e.pieces<0||e.pieces>100000)
      throw Error("invalid entry");
    const k=key(...e.key); if(entries.has(k))throw Error("duplicate tile");
    entries.set(k,e); pieces+=e.pieces;
  }
  if(pieces!==m.piece_count)throw Error("count mismatch");
  return {entries,width:m.tile_width_mm/1000,attribution:m.attribution,license:m.license};
}
export async function admitTile(bytes,e,width){
  if(bytes.byteLength!==e.bytes || await sha256(bytes)!==e.sha256)throw Error("tile digest mismatch");
  const t=JSON.parse(new TextDecoder().decode(bytes));
  if(t.schema!=="turing.geoworld.road-tile.v0"||!Array.isArray(t.key)||t.key.length!==2||key(...t.key)!==key(...e.key)||
     t.width_mm!==width*1000||!Array.isArray(t.segments)||t.segments.length!==e.pieces)throw Error("tile identity mismatch");
  for(const s of t.segments){
    for(const p of [s.a_mm,s.b_mm])if(!Array.isArray(p)||p.length!==2||!p.every(v=>integer(v)&&v>=0&&v<=t.width_mm))throw Error("invalid coordinate");
  }
  return t;
}
export function neighborhood(index,x,z,r=1){
  if(!Number.isFinite(x)||!Number.isFinite(z)||!integer(r)||r<0||r>2)throw Error("invalid neighborhood");
  const cx=Math.floor(x/index.width),cz=Math.floor(z/index.width),out=[];
  for(let dz=-r;dz<=r;dz++)for(let dx=-r;dx<=r;dx++){
    const e=index.entries.get(key(cx+dx,cz+dz));if(e)out.push(e);
  }
  return out;
}
export class ResidentWorld {
  constructor(index,read){this.index=index;this.read=read;this.active=new Map();this.generation=0;}
  async update(x,z,r=1){
    const gen=++this.generation,desired=neighborhood(this.index,x,z,r),next=new Map();
    // Sequential reads bound concurrency; obsolete results never publish.
    for(const e of desired){
      if(gen!==this.generation)return false;
      const k=key(...e.key),t=this.active.get(k)??await admitTile(await this.read(e),e,this.index.width);
      next.set(k,t);
    }
    if(gen!==this.generation)return false;
    this.active=next;return true;
  }
}
export function segments(world){
  const out=[];
  for(const t of world.active.values())for(const s of t.segments){
    const p=a=>[t.key[0]*world.index.width+a[0]/1000,t.key[1]*world.index.width+a[1]/1000];
    out.push({a:p(s.a_mm),b:p(s.b_mm),highway:s.highway});
  }
  return out;
}
export function step(p,controls,dt){
  if(!Number.isFinite(dt)||dt<0||dt>0.1)throw Error("invalid step");
  const yaw=p.yaw+((controls.right?1:0)-(controls.left?1:0))*1.6*dt;
  const speed=((controls.forward?1:0)-(controls.back?1:0))*18;
  return {x:p.x+Math.sin(yaw)*speed*dt,z:p.z+Math.cos(yaw)*speed*dt,yaw};
}
export function projectRoad(a,b,p,w,h){
  const sin=Math.sin(p.yaw),cos=Math.cos(p.yaw),near=0.5,f=Math.min(w,h)*0.85;
  const transform=q=>{const x=q[0]-p.x,z=q[1]-p.z;return [x*cos-z*sin,x*sin+z*cos];};
  let u=transform(a),v=transform(b);
  if(u[1]<near&&v[1]<near)return null;
  const clip=(a,b)=>[a[0]+(b[0]-a[0])*(near-a[1])/(b[1]-a[1]),near];
  if(u[1]<near)u=clip(u,v);if(v[1]<near)v=clip(v,u);
  const screen=q=>[w/2+f*q[0]/q[1],h*.42+f*2.5/q[1]];
  return {a:screen(u),b:screen(v),depth:(u[1]+v[1])/2,width:Math.max(1,Math.min(1200,7*f/Math.max(near,(u[1]+v[1])/2)))};
}
