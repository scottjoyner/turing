(async()=>{
 const assert=(v,m)=>{if(!v)throw Error(m);};
 const rate=48000,N=12307,clipN=4105,start=4093,fade=2048;
 const source=new Float32Array(N*2),clip=new Float32Array(clipN*2);
 for(let i=0;i<N;i++){source[i*2]=Math.fround(i/N);source[i*2+1]=-.25;}
 for(let i=0;i<clipN;i++){clip[i*2]=.75;clip[i*2+1]=-.5;}
 const module=await WebAssembly.compile(await (await fetch('/studio_transport.wasm')).arrayBuffer());
 const ctx=new OfflineAudioContext(2,N+256,rate);
 await ctx.audioWorklet.addModule('/studio-worklet.js');
 const node=new AudioWorkletNode(ctx,'turing-studio',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2],processorOptions:{module,source,clip,edit:{start,fade},rate,autoplay:true,start:0}});
 const ended=new Promise((resolve,reject)=>{node.port.onmessage=e=>{if(e.data.type==='fault')reject(Error(e.data.message));if(e.data.type==='ended')resolve(e.data);};});
 node.connect(ctx.destination);
 const out=await ctx.startRendering(),receipt=await ended;
 let compared=0;
 for(let i=0;i<N+256;i++){
   for(let ch=0;ch<2;ch++){
     let v=i<N?source[i*2+ch]:0;
     if(i>=start&&i<start+clipN){const j=i-start,w=Math.min(1,Math.min(j,clipN-1-j)/fade);v=Math.fround(v*(1-w)+clip[j*2+ch]*w);}
     assert(Object.is(out.getChannelData(ch)[i],v),'PCM mismatch '+i+' '+ch);
   }compared++;
 }
 assert(receipt.frames===N&&receipt.maxQuantum===128&&receipt.faults===0,'quantum receipt');
 return {status:'PASS',stereo_frames_compared:compared,worklet_rendered_frames:receipt.frames,render_calls:receipt.calls,quantum:receipt.maxQuantum,faults:receipt.faults,tail_silence_frames:256,physical_device_tested:false};
})().then(report).catch(e=>report({status:'FAIL',error:String(e),stack:e.stack}));
function report(r){fetch('/result',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(r)});}
