(async()=>{
 const assert=(v,m)=>{if(!v)throw Error(m);};
 const rate=48000,N=1024,clipN=384,start=256,fade=64;
 const source=new Float32Array(N*2),clip=new Float32Array(clipN*2);
 for(let i=0;i<N;i++){source[i*2]=Math.fround(i/N);source[i*2+1]=-.25;}
 for(let i=0;i<clipN;i++){clip[i*2]=.75;clip[i*2+1]=-.5;}
 const module=await WebAssembly.compile(await (await fetch('/studio_transport.wasm')).arrayBuffer());
 const schedule=[{at:0,type:'play'},{at:256,type:'pause'},{at:384,type:'seek',frame:512},{at:512,type:'play'},{at:640,type:'stop'},{at:768,type:'play'}];
 const length=2048,ctx=new OfflineAudioContext(2,length,rate);
 await ctx.audioWorklet.addModule('/studio-worklet.js');
 const node=new AudioWorkletNode(ctx,'turing-studio',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2],processorOptions:{module,source,clip,edit:{start,fade},rate,autoplay:false,start:0,schedule}});
 const ended=new Promise((resolve,reject)=>{node.port.onmessage=e=>{if(e.data.type==='fault')reject(Error(e.data.message));if(e.data.type==='ended')resolve(e.data);};});
 node.connect(ctx.destination);
 const out=await ctx.startRendering(),receipt=await ended;
 let pos=0,play=false,k=0,rendered=0,silent=0;
 for(let i=0;i<length;i++){
  if(k<schedule.length&&schedule[k].at===i){const c=schedule[k++];if(c.type==='play')play=true;else if(c.type==='pause')play=false;else if(c.type==='seek')pos=c.frame;else if(c.type==='stop'){play=false;pos=0;}}
  for(let ch=0;ch<2;ch++){
   let v=play?source[pos*2+ch]:0;
   if(play&&pos>=start&&pos<start+clipN){const j=pos-start,w=Math.min(1,Math.min(j,clipN-1-j)/fade);v=Math.fround(v*(1-w)+clip[j*2+ch]*w);}
   assert(Object.is(out.getChannelData(ch)[i],v),'mismatch '+i+' '+ch);
  }
  if(play){pos++;rendered++;if(pos===N)play=false;}else silent++;
 }
 assert(receipt.frames===rendered&&receipt.maxQuantum===128&&receipt.applied===schedule.length&&receipt.faults===0,'receipt');
 // Malformed schedule must refuse preparation, produce only silence.
 const negctx=new OfflineAudioContext(2,256,rate);await negctx.audioWorklet.addModule('/studio-worklet.js');
 const bad=new AudioWorkletNode(negctx,'turing-studio',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2],processorOptions:{module,source,clip,edit:{start,fade},rate,autoplay:true,start:0,schedule:[{at:1,type:'play'}]}});
 const fault=new Promise(resolve=>{bad.port.onmessage=e=>{if(e.data.type==='fault')resolve(e.data);};});
 bad.connect(negctx.destination);const neg=await negctx.startRendering();await fault;assert(neg.getChannelData(0).every(v=>v===0)&&neg.getChannelData(1).every(v=>v===0),'bad command produced sound');
 return {status:'PASS',frames_compared:length,commands:receipt.applied,rendered_frames:rendered,silent_frames:silent,render_calls:receipt.calls,negative_controls:1,physical_device_tested:false};
})().then(report).catch(e=>report({status:'FAIL',error:String(e),stack:e.stack}));
function report(r){fetch('/result',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(r)});}
