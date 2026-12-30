// WASM transport in the AudioWorklet global scope. All preparation occurs
// before the first playing quantum; the callback uses the fixed Rust output.
class StudioProcessor extends AudioWorkletProcessor {
  constructor(options){
    super();
    this.playing=false;this.cursor=0;this.g=0;this.e=null;this.view=null;
    this.calls=0;this.frames=0;this.maxQuantum=0;this.faults=0;this.schedule=[];this.nextCommand=0;this.origin=null;this.applied=0;
    try {
      const {module,source,clip,edit,rate,autoplay,start,schedule=[]}=options.processorOptions;
      if(rate!==sampleRate||source.length%2||clip.length%2)throw Error('sample rate or shape');
      this.e=new WebAssembly.Instance(module,{}).exports;
      const e=this.e;
      const ok=v=>{if(!v)throw Error('WASM preparation failed');};
      const u32=n=>{const b=new Uint8Array(4);new DataView(b.buffer).setUint32(0,n,true);return b;};
      const u64=n=>{const b=new Uint8Array(8);new DataView(b.buffer).setBigUint64(0,BigInt(n),true);return b;};
      const cat=(...parts)=>{const b=new Uint8Array(parts.reduce((n,x)=>n+x.length,0));let p=0;for(const x of parts){b.set(x,p);p+=x.length;}return b;};
      const upload=pcm=>{
        ok(e.studio_asset_begin(rate,pcm.length/2));
        for(let i=0;i<pcm.length;i+=8192){
          const n=Math.min(8192,pcm.length-i),ptr=e.studio_upload_ptr()>>>0;
          new Float32Array(e.memory.buffer,ptr,n).set(pcm.subarray(i,i+n));
          ok(e.studio_upload_frames(n/2));
        }
        ok(e.studio_asset_commit());
        return cat(...Array.from({length:8},(_,i)=>u32(e.studio_asset_word(i)>>>0)));
      };
      ok(e.studio_begin());const src=upload(source),rep=upload(clip);
      const plan=cat(Uint8Array.from([84,85,82,68,65,87,48,49]),u32(rate),u32(1),u64(source.length/2),src,u64(edit.start),u64(clip.length/2),u64(edit.fade),rep);
      ok(e.studio_plan_begin(plan.length));for(const b of plan)ok(e.studio_plan_byte(b));
      this.g=e.studio_publish()>>>0;ok(this.g);this.total=e.studio_frames(this.g);
      if(!this.total)throw Error('empty project');
      ok(e.studio_render(this.g,0,1));const ptr=e.studio_output_ptr(this.g)>>>0;ok(ptr);
      this.memory=e.memory.buffer;this.view=new Float32Array(this.memory,ptr,8192);
      this.cursor=Number.isInteger(start)&&start>=0&&start<this.total?start:0;
      if(!Array.isArray(schedule)||schedule.length>64)throw Error('command limit');
      let previous=-1;
      for(const c of schedule){
        if(!Number.isSafeInteger(c.at)||c.at<0||c.at%128!==0||c.at<=previous||
           !['play','pause','seek','stop'].includes(c.type)||
           (c.type==='seek'&&(!Number.isInteger(c.frame)||c.frame<0||c.frame>=this.total)))throw Error('invalid schedule');
        previous=c.at;
      }
      this.schedule=schedule;
      this.playing=!!autoplay;
      this.port.postMessage({type:'ready',total:this.total});
    } catch(error){this.faults++;this.port.postMessage({type:'fault',message:String(error)});}
    this.port.onmessage=ev=>{
      const m=ev.data;
      if(m.type==='stats')this.port.postMessage({type:'stats',calls:this.calls,frames:this.frames,maxQuantum:this.maxQuantum,faults:this.faults,cursor:this.cursor,applied:this.applied});
      else this.command(m);
    };
  }
  command(m){
    if(!this.view)return;
    if(m.type==='play'){if(this.cursor>=this.total)this.cursor=0;this.playing=true;}
    else if(m.type==='pause')this.playing=false;
    else if(m.type==='seek'&&Number.isInteger(m.frame)&&m.frame>=0&&m.frame<this.total)this.cursor=m.frame;
    else if(m.type==='stop'){this.playing=false;this.cursor=0;}
  }
  process(inputs,outputs){
    const out=outputs[0];if(!out||out.length!==2)return true;
    const l=out[0],r=out[1];l.fill(0);r.fill(0);
    if(this.origin===null)this.origin=currentFrame;
    const elapsed=currentFrame-this.origin;
    while(this.nextCommand<this.schedule.length&&this.schedule[this.nextCommand].at<=elapsed){
      const c=this.schedule[this.nextCommand++];
      if(c.at!==elapsed){this.faults++;this.playing=false;this.schedule=[];this.port.postMessage({type:'fault',message:'missed scheduled boundary'});return true;}
      this.command(c);this.applied++;
    }
    if(!this.playing||!this.view)return true;
    const n=Math.min(l.length,this.total-this.cursor);
    if(n<=0){this.playing=false;return true;}
    if(n>4096||r.length!==l.length||this.e.memory.buffer!==this.memory||!this.e.studio_render(this.g,this.cursor,n)){
      this.faults++;this.playing=false;this.port.postMessage({type:'fault',message:'render rejected'});return true;
    }
    for(let i=0;i<n;i++){l[i]=this.view[i*2];r[i]=this.view[i*2+1];}
    this.cursor+=n;this.frames+=n;this.calls++;this.maxQuantum=Math.max(this.maxQuantum,l.length);
    if(this.cursor>=this.total){this.playing=false;this.port.postMessage({type:'ended',calls:this.calls,frames:this.frames,maxQuantum:this.maxQuantum,faults:this.faults,memoryBytes:this.memory.byteLength,applied:this.applied});}
    return true;
  }
}
registerProcessor('turing-studio',StudioProcessor);
