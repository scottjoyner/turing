import {createSpatialRuntime,MAX_WORLD_BYTES} from './spatial-runtime.js';
const runtime=createSpatialRuntime(),canvas=document.querySelector('#spatial-view'),ctx=canvas.getContext('2d',{alpha:false}),status=document.querySelector('#spatial-status');
const loadButton=document.querySelector('#load-world'),keys={ArrowLeft:'left',ArrowRight:'right',ArrowUp:'forward',ArrowDown:'back',q:'turn-left',e:'turn-right',r:'reset'};
const partitionButton=document.querySelector('#load-partitions');
let loading=false;
function show(result){ctx.putImageData(new ImageData(result.frame.pixels,result.frame.size,result.frame.size),0,0);status.textContent=JSON.stringify(result.state,null,2);}
function error(e){status.textContent=String(e)+'\nRetained state: '+JSON.stringify(runtime.state());}
loadButton.addEventListener('click',async()=>{
 if(loading)return;loading=true;loadButton.disabled=true;
 try{const file=document.querySelector('#world-file').files[0],raw=document.querySelector('#world-pin').value;if(!file||file.size>MAX_WORLD_BYTES||raw.length>4096)throw Error('artifact or pin budget');
 const pin=JSON.parse(raw);show(await runtime.load(new Uint8Array(await file.arrayBuffer()),pin));}
 catch(e){error(e);}finally{loading=false;loadButton.disabled=false;}
});
partitionButton.addEventListener('click',async()=>{
 if(loading)return;loading=true;partitionButton.disabled=true;
 try{const raw=document.querySelector('#partition-manifest').value,files=[...document.querySelector('#partition-files').files];
 if(raw.length>65536||files.length>8)throw Error('partition selection budget');
 const map=new Map();for(const file of files){if(!file.name.endsWith('.bin'))throw Error('partition filename');const id=file.name.slice(0,-4);if(map.has(id))throw Error('duplicate partition file');map.set(id,file);}
 show(await runtime.loadPartitions(JSON.parse(raw),[...map.keys()],async(id,n)=>{const f=map.get(id);if(!f||f.size!==n)throw Error('partition file size');return new Uint8Array(await f.arrayBuffer());}));
 }catch(e){error(e);}finally{loading=false;partitionButton.disabled=false;}
});
function act(a){if(loading||!runtime.state().loaded)return;try{show(runtime.navigate(a));}catch(e){error(e);}}
for(const b of document.querySelectorAll('#navigation button'))b.addEventListener('click',()=>act(b.dataset.action));
document.addEventListener('keydown',e=>{if(!runtime.state().loaded||/^(INPUT|TEXTAREA|BUTTON)$/.test(e.target?.tagName??''))return;if(keys[e.key]){e.preventDefault();act(keys[e.key]);}});
