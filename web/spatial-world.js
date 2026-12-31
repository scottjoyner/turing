import {createSpatialRuntime,MAX_WORLD_BYTES} from './spatial-runtime.js';
const runtime=createSpatialRuntime(),canvas=document.querySelector('#spatial-view'),ctx=canvas.getContext('2d',{alpha:false}),status=document.querySelector('#spatial-status');
const loadButton=document.querySelector('#load-world'),keys={ArrowLeft:'left',ArrowRight:'right',ArrowUp:'forward',ArrowDown:'back',q:'turn-left',e:'turn-right',r:'reset'};
const partitionButton=document.querySelector('#load-partitions'),streamButton=document.querySelector('#open-stream');
let loading=false;
function show(result){ctx.putImageData(new ImageData(result.frame.pixels,result.frame.size,result.frame.size),0,0);status.textContent=JSON.stringify(result.state,null,2);}
function error(e){status.textContent=String(e)+'\nRetained state: '+JSON.stringify(runtime.state());}
loadButton.addEventListener('click',async()=>{
 if(loading)return;loading=true;loadButton.disabled=true;
 try{const file=document.querySelector('#world-file').files[0],raw=document.querySelector('#world-pin').value;if(!file||file.size>MAX_WORLD_BYTES||raw.length>4096)throw Error('artifact or pin budget');
 const pin=JSON.parse(raw);show(await runtime.load(new Uint8Array(await file.arrayBuffer()),pin));}
 catch(e){error(e);}finally{loading=false;loadButton.disabled=false;}
});
async function openPartitions(auto){
 if(loading)return;loading=true;partitionButton.disabled=true;streamButton.disabled=true;
 try{const raw=document.querySelector('#partition-manifest').value,files=[...document.querySelector('#partition-files').files];
 if(raw.length>65536||files.length>(auto?32:8))throw Error('partition selection budget');
 const map=new Map();for(const file of files){const match=/^([a-zA-Z0-9_-]{1,48})\.bin(?:\.gz)?$/.exec(file.name);if(!match)throw Error('partition filename');const id=match[1];if(map.has(id))throw Error('duplicate partition file');map.set(id,file);}
 const manifest=JSON.parse(raw),expected=document.querySelector('#manifest-pin').value.trim()||undefined,read=async(id,n)=>{const f=map.get(id);if(!f||f.size!==n)throw Error('partition file size');return new Uint8Array(await f.arrayBuffer());};
 if(auto){if(!Array.isArray(manifest.partitions)||manifest.partitions.length!==map.size||manifest.partitions.some(e=>!map.has(e.id)))throw Error('select every catalog artifact');show(await runtime.openStream(manifest,read,{maxPartitions:Number(document.querySelector('#stream-cap').value)},expected));}
 else show(await runtime.loadPartitions(manifest,[...map.keys()],read,expected));
 }catch(e){error(e);}finally{loading=false;partitionButton.disabled=false;streamButton.disabled=false;}
}
partitionButton.addEventListener('click',()=>openPartitions(false));streamButton.addEventListener('click',()=>openPartitions(true));
async function act(a){if(loading||!runtime.state().loaded)return;loading=true;try{show(runtime.state().streaming?await runtime.navigateStreamed(a):runtime.navigate(a));}catch(e){error(e);}finally{loading=false;}}
for(const b of document.querySelectorAll('#navigation button'))b.addEventListener('click',()=>act(b.dataset.action));
document.addEventListener('keydown',e=>{if(!runtime.state().loaded||/^(INPUT|TEXTAREA|BUTTON)$/.test(e.target?.tagName??''))return;if(keys[e.key]){e.preventDefault();act(keys[e.key]);}});
