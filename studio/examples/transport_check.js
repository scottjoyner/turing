// Shared synthetic qualification harness for Node and a real browser.
// The JS mix is an independent test oracle, not the production audio engine.
async function transportCheck(bytes){
  const mod=await WebAssembly.compile(bytes);
  const check=(condition,msg)=>{if(!condition)throw Error(msg);};
  check(WebAssembly.Module.imports(mod).length===0,'unexpected imports');
  const {exports:e}=await WebAssembly.instantiate(mod,{});
  const scratch=new DataView(new ArrayBuffer(4));
  const bits=v=>{scratch.setFloat32(0,v,true);return scratch.getUint32(0,true);};
  const u32=n=>{const b=new Uint8Array(4);new DataView(b.buffer).setUint32(0,n,true);return b;};
  const u64=n=>{const b=new Uint8Array(8);new DataView(b.buffer).setBigUint64(0,BigInt(n),true);return b;};
  const cat=(...parts)=>{const a=new Uint8Array(parts.reduce((n,b)=>n+b.length,0));let p=0;for(const b of parts){a.set(b,p);p+=b.length;}return a;};
  const hex=b=>Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');
  const text=s=>new TextEncoder().encode(s);
  const N=3*4096+19;
  const source=Array.from({length:N},(_,i)=>[Math.fround(i/N),-0]);
  const a=Array.from({length:4105},()=>[.75,-.25]);
  const b=Array.from({length:17},()=>[3.4028234663852886e38,-0]);
  function upload(frames){
    check(e.studio_asset_begin(48000,frames.length)===1,'begin asset');
    for(const f of frames)check(e.studio_asset_frame(bits(f[0]),bits(f[1]))===1,'asset frame');
    check(e.studio_asset_commit()===1,'commit asset');
    return cat(...Array.from({length:8},(_,i)=>u32(e.studio_asset_word(i)>>>0)));
  }
  function plan(src,frames,entries){
    return cat(text('TURDAW01'),u32(48000),u32(entries.length),u64(frames),src,
      ...entries.flatMap(x=>[u64(x.start),u64(x.frames.length),u64(x.fade),x.id]));
  }
  function stage(p){
    check(e.studio_plan_begin(p.length)===1,'plan begin');
    for(const x of p)check(e.studio_plan_byte(x)===1,'plan byte');
  }
  check(e.studio_begin()===1,'draft');
  const src=upload(source),c=upload(a),d=upload(b);
  check(hex(src)==='a36aeaef74ca8910ef44daaf06087e472e9971a8e62d6d68f9ba76496b1765b4','source id');
  check(hex(c)==='db1d6d2d949029db8efecf6797c78729de2dbc74325abecce3666bd8b19c3108','clip a id');
  check(hex(d)==='965ecadc8f851be417253ce11e545828bf4df8cfb76794f3ae61f8eb6a555c08','clip b id');
  const entries=[{start:4093,frames:a,fade:2048,id:c},{start:9000,frames:b,fade:0,id:d}];
  const p=plan(src,N,entries);
  stage(p);const g=e.studio_publish();
  check(g>0&&e.studio_frames(g)===N&&e.studio_rate(g)===48000,'publish dimensions');
  const oracle=source.map(f=>f.slice());
  for(const x of entries)for(let i=0;i<x.frames.length;i++){
    const w=x.fade===0?1:Math.min(1,Math.min(i,x.frames.length-1-i)/x.fade);
    oracle[x.start+i]=source[x.start+i].map((v,ch)=>Math.fround(v*(1-w)+x.frames[i][ch]*w));
  }
  const expected=new Uint32Array(N*2);
  for(let i=0;i<N;i++){expected[i*2]=bits(oracle[i][0]);expected[i*2+1]=bits(oracle[i][1]);}
  let count=0,ptr=0;
  const initialMemory=e.memory.buffer.byteLength;
  for(const size of [1,7,127,128,257,1024,4095,4096]){
    for(let start=0;start<N;start+=size){
      const n=Math.min(size,N-start);
      check(e.studio_render(g,start,n)===1,'render');
      const next=e.studio_output_ptr(g)>>>0;check(next!==0,'output pointer');
      if(ptr===0)ptr=next;check(next===ptr,'fixed output pointer');
      const out=new Uint32Array(e.memory.buffer,next,n*2);
      for(let j=0;j<n*2;j++)check(out[j]===expected[start*2+j],'sample mismatch');
      count+=n;
    }
  }
  check(e.memory.buffer.byteLength===initialMemory,'memory grew while rendering');
  let negatives=0;
  const reject=(condition,msg)=>{check(condition,msg);negatives++;};
  reject(e.studio_render(g,N,1)===0&&e.studio_output_ptr(g)===0,'out of range');
  reject(e.studio_render(g,0,4097)===0,'oversized block');
  reject(e.studio_render(g+1,0,1)===0,'stale generation');
  check(e.studio_begin()===1,'next draft');
  reject(e.studio_asset_begin(48000,16777217)===0,'oversize ingest');
  check(e.studio_asset_begin(48000,1)===1,'one frame');
  reject(e.studio_asset_frame(0x7fc00000,0)===0,'NaN');
  reject(e.studio_asset_commit()===0,'incomplete asset');
  check(e.studio_abort()===1,'abort');
  check(e.studio_begin()===1,'new draft');stage(p);
  reject(e.studio_publish()===0,'unresolved asset');
  check(e.studio_render(g,0,1)===1,'previous generation survives failed publish');
  check(e.studio_begin()===1,'replacement draft');
  const replacement=upload([[.5,-.25]]);
  stage(plan(replacement,1,[]));
  const g2=e.studio_publish();check(g2>g,'generation advance');
  reject(e.studio_render(g,0,1)===0,'old generation');
  check(e.studio_render(g2,0,1)===1,'new generation');
  check(e.studio_close(g2)===1,'close');
  reject(e.studio_render(g2,0,1)===0,'closed generation');
  return {status:'PASS',frames:count,asset_ids:3,block_sizes:8,negative_controls:negatives,output_buffer_bytes:32768,render_memory_growth_bytes:0};
}
