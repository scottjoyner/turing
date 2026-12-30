// Browser qualification of the actual timeline and Rust/WASM output.
(async()=>{
  const assert=(v,m)=>{if(!v)throw Error(m);};
  const $=id=>document.getElementById(id);
  const wait=()=>new Promise(r=>setTimeout(r,0));
  await studioTest.ready;
  let comparisons=0,controls=0;
  const verify=(snap)=>{
    const {source,clip}=studioTest,{start,length,fade}=snap.edit;
    for(let i=0;i<source.length;i++){
      let w=0;
      if(i>=start&&i<start+length){
        const j=i-start;w=fade===0?1:Math.min(1,Math.min(j,length-1-j)/fade);
        for(let ch=0;ch<2;ch++)assert(Object.is(snap.pcm[i*2+ch],Math.fround(source[i][ch]*(1-w)+clip[j][ch]*w)),'edited sample mismatch '+i);
      }else for(let ch=0;ch<2;ch++)assert(Object.is(snap.pcm[i*2+ch],source[i][ch]),'source sample mismatch '+i);
      comparisons++;
    }
  };
  const initial=studioTest.snapshot();verify(initial);
  const canvas=$('waveform'),dc=canvas.getContext('2d');
  const initialPixels=dc.getImageData(0,0,canvas.width,canvas.height).data;
  assert(initialPixels.some((x,i)=>i%4!==3&&x>180),'no waveform pixels');controls++;
  $('start').value='12345';$('length').value='17321';$('fade').value='731';$('commit').click();await wait();
  const edited=studioTest.snapshot();assert(edited.generation>initial.generation&&edited.edit.start===12345,'commit');verify(edited);controls++;
  const nextPixels=dc.getImageData(0,0,canvas.width,canvas.height).data;
  assert(nextPixels.some((x,i)=>x!==initialPixels[i]),'canvas unchanged after edit');controls++;
  $('seek').value='43210';$('seek').dispatchEvent(new Event('input'));assert(studioTest.snapshot().cursor===43210&&$('clock').textContent==='0.900 s','seek');controls++;
  $('save').click();await wait();const recipe=$('recipe').value;assert(JSON.parse(recipe).edit.start===12345,'save');controls++;
  $('start').value='95000';$('commit').click();await wait();assert(studioTest.snapshot().generation===edited.generation&&$('status').textContent.includes('out of bounds'),'reject invalid edit');controls++;
  $('undo').click();await wait();const undone=studioTest.snapshot();assert(undone.edit.start===initial.edit.start,'undo');verify(undone);controls++;
  $('recipe').value=recipe;$('reload').click();await wait();const restored=studioTest.snapshot();assert(restored.edit.start===12345,'reload');verify(restored);controls++;
  assert(restored.pcm.every((x,i)=>Object.is(x,edited.pcm[i])),'reload parity');controls++;
  $('recipe').value='{"schema":"wrong"}';$('reload').click();await wait();assert(studioTest.snapshot().generation===restored.generation,'invalid recipe changed generation');controls++;
  $('stop').click();await wait();assert(studioTest.snapshot().cursor===0,'stop');controls++;
  // Independently qualify buffered Web Audio signal delivery, without a physical audio device.
  const offline=new OfflineAudioContext(2,restored.pcm.length/2,48000);
  const audio=offline.createBuffer(2,restored.pcm.length/2,48000);
  for(let ch=0;ch<2;ch++)for(let i=0;i<audio.length;i++)audio.getChannelData(ch)[i]=restored.pcm[i*2+ch];
  const node=offline.createBufferSource();node.buffer=audio;node.connect(offline.destination);node.start();
  const result=await offline.startRendering();let maxError=0;
  for(let ch=0;ch<2;ch++)for(let i=0;i<result.length;i++)maxError=Math.max(maxError,Math.abs(result.getChannelData(ch)[i]-restored.pcm[i*2+ch]));
  assert(maxError===0,'offline Web Audio parity');controls++;
  return {status:'PASS',stereo_frame_comparisons:comparisons,ui_and_audio_controls:controls,offline_audio_frames:result.length,offline_max_abs_error:maxError,physical_playback_tested:false};
})().then(report).catch(error=>report({status:'FAIL',error:String(error),stack:error.stack}));
function report(result){fetch('/result',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(result)});}
