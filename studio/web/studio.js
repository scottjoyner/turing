// Original synthetic demo, with all actual edit rendering delegated to Rust/WASM.
'use strict';
const RATE=48000,N=96000,MAX_CLIP=48000;
const $=id=>document.getElementById(id);
const source=Array.from({length:N},(_,i)=>[Math.fround(.24*Math.sin(2*Math.PI*220*i/RATE)),Math.fround(.2*Math.sin(2*Math.PI*330*i/RATE))]);
const clip=Array.from({length:MAX_CLIP},(_,i)=>[Math.fround(.30*Math.sin(2*Math.PI*440*i/RATE)),Math.fround(.25*Math.sin(2*Math.PI*550*i/RATE))]);
const u32=n=>{const b=new Uint8Array(4);new DataView(b.buffer).setUint32(0,n,true);return b;};
const u64=n=>{const b=new Uint8Array(8);new DataView(b.buffer).setBigUint64(0,BigInt(n),true);return b;};
const cat=(...parts)=>{const out=new Uint8Array(parts.reduce((n,b)=>n+b.length,0));let p=0;for(const b of parts){out.set(b,p);p+=b.length;}return out;};
const requireOk=(ok,message)=>{if(!ok)throw Error(message);};
const initial={start:24000,length:24000,fade:960};
let e,g=0,current=null,history=[],cursor=0,rendered=null,ctx=null,node=null,started=0,offset=0,raf=0,module=null,workletReady=null,playToken=0,peaks=null;
function status(message){$('status').textContent=message;}
function validate(edit){
  requireOk(edit&&['start','length','fade'].every(k=>Number.isSafeInteger(edit[k])),'Use integer frame values');
  const {start,length,fade}=edit;
  requireOk(start>=0&&length>0&&length<=MAX_CLIP&&start+length<=N&&fade>=0&&fade<=Math.floor(length/2),'Region or fade out of bounds');
  return {start,length,fade};
}
function upload(frames){
  requireOk(e.studio_asset_begin(RATE,frames.length),'Asset admission failed');
  for(let i=0;i<frames.length;i+=4096){
    const n=Math.min(4096,frames.length-i);
    const ptr=e.studio_upload_ptr()>>>0;
    const view=new Float32Array(e.memory.buffer,ptr,n*2);
    for(let j=0;j<n;j++){view[j*2]=frames[i+j][0];view[j*2+1]=frames[i+j][1];}
    requireOk(e.studio_upload_frames(n),'Bulk upload rejected');
  }
  requireOk(e.studio_asset_commit(),'Asset commit failed');
  return cat(...Array.from({length:8},(_,i)=>u32(e.studio_asset_word(i)>>>0)));
}
function prepare(edit){
  const p=validate(edit);e.studio_begin();
  try{
    const src=upload(source),replacement=upload(clip.slice(0,p.length));
    const plan=cat(new TextEncoder().encode('TURDAW01'),u32(RATE),u32(1),u64(N),src,u64(p.start),u64(p.length),u64(p.fade),replacement);
    requireOk(e.studio_plan_begin(plan.length),'Plan admission failed');
    for(const b of plan)requireOk(e.studio_plan_byte(b),'Plan upload rejected');
    const next=e.studio_publish()>>>0;
    requireOk(next>0,'Project verification failed');
    return next;
  }catch(error){e.studio_abort();throw error;}
}
function renderAll(generation){
  const out=new Float32Array(N*2);
  for(let i=0;i<N;i+=4096){
    const n=Math.min(N-i,4096);
    requireOk(e.studio_render(generation,i,n),'Render failed');
    const ptr=e.studio_output_ptr(generation)>>>0;requireOk(ptr!==0,'Missing output');
    out.set(new Float32Array(e.memory.buffer,ptr,n*2),i*2);
  }
  return out;
}
function stopAudio(reset=false){
  playToken++;
  if(node){const old=node;node=null;old.port.onmessage=null;old.port.postMessage({type:'stop'});old.disconnect();old.port.close();}
  cancelAnimationFrame(raf);if(reset)cursor=0;updateCursor();
}
function updateCursor(){
  $('seek').value=String(Math.min(N-1,cursor));$('clock').textContent=(cursor/RATE).toFixed(3)+' s';draw();
}
function draw(){
  if(!rendered)return;
  const c=$('waveform'),w=c.width,h=c.height,dc=c.getContext('2d');dc.clearRect(0,0,w,h);
  dc.fillStyle='#111923';dc.fillRect(0,0,w,h);
  dc.fillStyle='#20654e55';dc.fillRect(current.start/N*w,0,current.length/N*w,h);
  dc.strokeStyle='#35465a';dc.beginPath();dc.moveTo(0,h/4);dc.lineTo(w,h/4);dc.moveTo(0,h*3/4);dc.lineTo(w,h*3/4);dc.stroke();
  dc.strokeStyle='#83d9bb';dc.beginPath();
  if(peaks&&peaks.width!==w)peaks=null;
  if(!peaks){
    const values=new Float32Array(w*4);
    for(let x=0;x<w;x++){
      const a=Math.floor(x*N/w),b=Math.min(N,Math.floor((x+1)*N/w));
      for(let ch=0;ch<2;ch++){let lo=0,hi=0;for(let i=a;i<b;i++){const v=rendered[i*2+ch];lo=Math.min(lo,v);hi=Math.max(hi,v);}
        values[x*4+ch*2]=lo;values[x*4+ch*2+1]=hi;}
    }
    peaks={width:w,values};
  }
  for(let x=0;x<w;x++)for(let ch=0;ch<2;ch++){
    const y=ch===0?h/4:h*3/4,lo=peaks.values[x*4+ch*2],hi=peaks.values[x*4+ch*2+1];
    dc.moveTo(x,y-hi*h*.42);dc.lineTo(x,y-lo*h*.42);
  }dc.stroke();
  dc.strokeStyle='#f1c078';dc.beginPath();dc.moveTo(cursor/N*w,0);dc.lineTo(cursor/N*w,h);dc.stroke();
}
function commit(edit,remember=true){
  const p=validate(edit),next=prepare(p),pcm=renderAll(next);
  stopAudio();if(remember&&current)history.push(current);
  g=next;current=p;rendered=pcm;peaks=null;
  for(const k of ['start','length','fade'])$(k).value=String(p[k]);
  $('revision').textContent='Revision '+g+' · '+N+' frames';
  $('undo').disabled=history.length===0;status('Verified Rust/WASM render');updateCursor();
}
function fields(){return Object.fromEntries(['start','length','fade'].map(k=>[k,$(k).valueAsNumber]));}
function guarded(fn){return async()=>{try{await fn();}catch(error){status(error.message);}};}
function interleave(frames,n=frames.length){
  const b=new Float32Array(n*2);
  for(let i=0;i<n;i++){b[i*2]=frames[i][0];b[i*2+1]=frames[i][1];}
  return b;
}
async function play(){
  if(!rendered)return;
  stopAudio();const token=playToken;ctx??=new AudioContext({sampleRate:RATE});
  await ctx.resume();
  if(token!==playToken)return;
  requireOk(ctx.sampleRate===RATE,'Audio device sample rate differs from project');
  workletReady??=ctx.audioWorklet.addModule('studio-worklet.js').catch(err=>{workletReady=null;throw err;});
  await workletReady;if(token!==playToken)return;
  if(cursor>=N)cursor=0;
  const next=new AudioWorkletNode(ctx,'turing-studio',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2],
    processorOptions:{module,source:interleave(source),clip:interleave(clip,current.length),edit:current,rate:RATE,autoplay:false,start:cursor}});
  node=next;status('Preparing audio worklet');
  next.onprocessorerror=()=>{if(node===next){stopAudio();status('Audio worklet processor error');}};
  next.port.onmessage=ev=>{
    if(token!==playToken||node!==next)return;
    const m=ev.data;
    if(m.type==='fault'){stopAudio();status(m.message);}
    else if(m.type==='ready'){
      offset=cursor;started=ctx.currentTime;
      next.port.postMessage({type:'play'});status('Rust/WASM AudioWorklet playback');
      const tick=()=>{if(node!==next)return;cursor=Math.min(N,offset+Math.floor((ctx.currentTime-started)*RATE));updateCursor();raf=requestAnimationFrame(tick);};tick();
    }else if(m.type==='ended'){stopAudio();cursor=N;updateCursor();status('Playback complete');}
  };
  next.connect(ctx.destination);
}
function pause(){if(node&&$('status').textContent==='Rust/WASM AudioWorklet playback')cursor=Math.min(N,offset+Math.floor((ctx.currentTime-started)*RATE));stopAudio();}
function seek(frame){const playing=!!node;stopAudio();cursor=Math.max(0,Math.min(N-1,Math.round(frame)));updateCursor();if(playing)void guarded(play)();}
$('commit').onclick=guarded(()=>commit(fields()));
$('undo').onclick=guarded(()=>{if(history.length){const prev=history[history.length-1];commit(prev,false);history.pop();$('undo').disabled=history.length===0;}});
$('save').onclick=guarded(()=>{$('recipe').value=JSON.stringify({schema:'turing-studio-synthetic-1',edit:current},null,2);status('Recipe saved to text');});
$('reload').onclick=guarded(()=>{requireOk($('recipe').value.length<=4096,'Recipe too large');const p=JSON.parse($('recipe').value);requireOk(p.schema==='turing-studio-synthetic-1','Unsupported recipe');commit(p.edit);});
$('play').onclick=guarded(play);$('pause').onclick=guarded(pause);$('stop').onclick=guarded(()=>stopAudio(true));
$('seek').oninput=()=>seek(Number($('seek').value));
$('waveform').onclick=ev=>{const rect=$('waveform').getBoundingClientRect();seek((ev.clientX-rect.left)/rect.width*N);};
const ready=(async()=>{const response=await fetch('studio_transport.wasm');requireOk(response.ok,'WASM unavailable');module=await WebAssembly.compile(await response.arrayBuffer());e=new WebAssembly.Instance(module,{}).exports;commit(initial,false);for(const k of ['play','pause','stop','commit','save','reload'])$(k).disabled=false;return true;})().catch(error=>{status(error.message);throw error;});
// Synthetic fixture inspection only, no external media or data transfer.
window.studioTest={ready,snapshot:()=>({generation:g,edit:{...current},cursor,pcm:new Float32Array(rendered)}),source,clip,rate:RATE};
