import {decodeMesh} from './artifact.mjs';
import {initial,move,render} from './perspective.mjs';
import {verify} from './oracle.mjs';
const canvas=document.querySelector('#view'),ctx=canvas.getContext('2d',{alpha:false}),status=document.querySelector('#status');
const send=async data=>{status.textContent=JSON.stringify({...data,frames:undefined},null,2);await fetch('/report',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});};
async function load(){
 const pin=JSON.parse(new URLSearchParams(location.search).get('pin')),r=await fetch('/world.bin',{cache:'no-store',redirect:'error'});if(!r.ok||!r.body)throw Error('artifact resource');
 const reader=r.body.getReader(),parts=[];let n=0;try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>1500000)throw Error('artifact budget');parts.push(value);}}finally{await reader.cancel();}
 const b=new Uint8Array(n);let at=0;for(const p of parts){b.set(p,at);at+=p.length;}return decodeMesh(b,pin);
}
try{
 const start=performance.now(),mesh=await load(),parseMs=performance.now()-start;
 let c=initial(),last,drawMs,events=0;
 function draw(){const a=performance.now();last=render(mesh,c);ctx.putImageData(new ImageData(last.pixels,128,128),0,0);drawMs=performance.now()-a;status.textContent=JSON.stringify(c);}
 function act(a){c=move(c,a);events++;draw();}
 for(const b of document.querySelectorAll('button'))b.addEventListener('click',()=>act(b.dataset.action));
 const keys={ArrowLeft:'left',ArrowRight:'right',ArrowUp:'forward',ArrowDown:'back',q:'turn-left',e:'turn-right',r:'reset'};
 document.addEventListener('keydown',e=>{if(keys[e.key]){e.preventDefault();act(keys[e.key]);}});
 draw();
 const frames=[],intervals=[];let prev=null;
 for(const [action,key] of [['reset','r'],['right',null],['forward','ArrowUp'],['turn-right',null],['left','ArrowLeft'],['back',null],['turn-left','q']]){
  const ts=await new Promise(requestAnimationFrame);if(prev!==null)intervals.push(ts-prev);prev=ts;
  const old=events;if(key)document.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));else document.querySelector('button[data-action="'+action+'"]').click();
  if(events!==old+1)throw Error('navigation event not handled');
  const v=verify(mesh,c,last),readback=ctx.getImageData(0,0,128,128).data;
  for(let i=0;i<readback.length;i++)if(readback[i]!==last.pixels[i])throw Error('canvas readback mismatch');
  frames.push({action,camera:{...c},...v,visits:last.visits,drawMs,png:canvas.toDataURL('image/png')});
 }
 await send({status:'PASS',userAgent:navigator.userAgent,renderer:'CPU reciprocal-depth triangle rasterizer + Canvas2D',parseMs,events,intervals,frames});
}catch(e){await send({status:'FAIL',error:String(e)});}
