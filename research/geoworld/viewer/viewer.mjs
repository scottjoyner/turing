import {indexManifest,ResidentWorld,segments,step,projectRoad,sha256} from "./runtime.mjs";
const $=id=>document.getElementById(id),canvas=$("scene"),ctx=canvas.getContext("2d"),map=$("map"),mc=map.getContext("2d");
let world=null,p={x:0,z:0,yaw:0},roads=[],keys=new Set(),busy=false,lastCell="",mode=0,loadGen=0;
function status(s){$("status").textContent=s;}
function fail(e){$("error").textContent=String(e.message??e);}
$("files").onchange=async()=>{
  const gen=++loadGen;
  try{
    const files=new Map();
    for(const f of $("files").files){if(files.has(f.name))throw Error("duplicate filename");files.set(f.name,f);}
    const mf=files.get("manifest.json");if(!mf||mf.size>16777216)throw Error("missing or oversized manifest");
    const raw=await mf.arrayBuffer(),index=indexManifest(JSON.parse(new TextDecoder().decode(raw)));
    const next=new ResidentWorld(index,async e=>{const f=files.get(e.file);if(!f||f.size!==e.bytes)throw Error("missing or incorrect tile size");return f.arrayBuffer();});
    const first=await next.update(0,0);
    if(!first||gen!==loadGen)return;
    world=next;p={x:0,z:0,yaw:0};roads=segments(world);lastCell="";$("error").textContent="";
    $("attribution").textContent=index.attribution+" — "+index.license;
    status("Loaded local manifest "+(await sha256(raw)).slice(0,12)+"… (not externally authenticated)");
  }catch(e){if(gen===loadGen)fail(e);}
};
$("reset").onclick=()=>{p={x:0,z:0,yaw:0};lastCell="";};
$("mode").onclick=()=>{mode=1-mode;};
const allowed=new Set(["w","a","s","d"]);
addEventListener("keydown",e=>{if(allowed.has(e.key.toLowerCase())&&e.target.tagName!=="INPUT"){e.preventDefault();keys.add(e.key.toLowerCase());}});
addEventListener("keyup",e=>keys.delete(e.key.toLowerCase()));addEventListener("blur",()=>keys.clear());
async function refresh(){
  if(!world||busy)return;
  const current=world,k=Math.floor(p.x/world.index.width)+":"+Math.floor(p.z/world.index.width);
  if(k===lastCell)return;busy=true;
  try{await current.update(p.x,p.z);if(current===world){roads=segments(world);lastCell=k;}}
  catch(e){fail(e);}finally{busy=false;}
}
function top(c,w,h,scale){
  c.fillStyle="#17262b";c.fillRect(0,0,w,h);
  for(const s of roads){c.beginPath();c.moveTo(w/2+(s.a[0]-p.x)*scale,h/2+(s.a[1]-p.z)*scale);c.lineTo(w/2+(s.b[0]-p.x)*scale,h/2+(s.b[1]-p.z)*scale);c.strokeStyle="#9ba9af";c.lineWidth=Math.max(1,scale*5);c.stroke();}
  c.fillStyle="#ffcf72";c.beginPath();c.arc(w/2,h/2,4,0,Math.PI*2);c.fill();
  c.beginPath();c.moveTo(w/2,h/2);c.lineTo(w/2+Math.sin(p.yaw)*14,h/2+Math.cos(p.yaw)*14);c.strokeStyle="#ffcf72";c.lineWidth=2;c.stroke();
}
let prev=performance.now();
function frame(now){
  const dt=Math.min(.1,(now-prev)/1000);prev=now;
  if(world){p=step(p,{forward:keys.has("w"),back:keys.has("s"),left:keys.has("a"),right:keys.has("d")},dt);void refresh();}
  const w=canvas.clientWidth,h=canvas.clientHeight;if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
  if(mode)top(ctx,w,h,.8);
  else{
    ctx.fillStyle="#7d9bb1";ctx.fillRect(0,0,w,h*.42);ctx.fillStyle="#344b3a";ctx.fillRect(0,h*.42,w,h);
    const lines=roads.map(s=>projectRoad(s.a,s.b,p,w,h)).filter(Boolean).sort((a,b)=>b.depth-a.depth);
    for(const s of lines){ctx.beginPath();ctx.moveTo(...s.a);ctx.lineTo(...s.b);ctx.strokeStyle="#40464c";ctx.lineWidth=s.width;ctx.lineCap="round";ctx.stroke();ctx.strokeStyle="#c5b57e";ctx.lineWidth=Math.max(.5,s.width*.025);ctx.stroke();}
  }
  top(mc,map.width,map.height,.21);
  if(world)status(`x ${p.x.toFixed(1)} m · z ${p.z.toFixed(1)} m · resident ${world.active.size}/9 tiles · ${roads.length} pieces`);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
