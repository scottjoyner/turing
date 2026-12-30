import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {reviewMediaResult} from '../web/media-result-review.mjs';
const enc = new TextEncoder();
const wire = o => enc.encode(JSON.stringify(Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]]))));
const sha = b => createHash('sha256').update(b).digest('hex');
function fixture(frames=3, profile='portrait-1080p') {
  const [width,height] = profile==='portrait-1080p' ? [1080,1920] : [1920,1080];
  const source_bytes=width*height*3/2*frames, source_sha256=sha('original synthetic label');
  const scratch=2*source_bytes+source_bytes/frames+16777216;
  const intent=wire({schema:'mc-native-prerender-intent-v1',scope:'SYNTHETIC_FIXTURE_ONLY',recipe:'mc-native-lossless-h264-crf0-cpu1-v1',renderer_git_blob:'715af42926ba966bcf6dc0b559fbf2f579efb89c',source_sha256,source_bytes,profile,width,height,frames,fps:30,pixel_format:'yuv420p',output_codec:'h264',audio:'NONE',threads:1,work_bytes:scratch,planned_scratch:scratch,max_output_bytes:16777216,publication:'HOLD',privacy:'PENDING',rights:'UNVERIFIED',human_approved:false});
  const artifact=enc.encode('original synthetic non-video bytes');
  const artifact_sha256=sha(artifact), artifact_bytes=artifact.length;
  const body={schema:'mc-native-lossless-v1',profile,width,height,fps:30,frames,duration_numerator:frames,duration_denominator:30,pixel_format:'yuv420p',codec:'h264',audio:'NONE',source_sha256,source_bytes,artifact_sha256,artifact_bytes,review_status:'PENDING',human_approved:false,publication:'HOLD',privacy:'PENDING',rights:'UNVERIFIED'};
  const candidate_id=sha(wire(body)), manifest=wire({...body,candidate_id});
  const intentPin=sha(intent), job=sha(Buffer.concat([Buffer.from('MC-NATIVE-PRERENDER-INTENT-V1\0'),intent]));
  const result=wire({schema:'mc-native-prerender-result-v1',intent_sha256:intentPin,job,source_sha256,artifact_sha256,artifact_bytes,manifest_sha256:sha(manifest),candidate_id,publication:'HOLD'});
  const resultPin=sha(result), model={schema:'mc-frame-census-v1',result_sha256:resultPin,fps:30,indices:Array.from({length:frames},(_,i)=>i)};
  return {args:[intent,artifact,manifest,result,intentPin,resultPin],model};
}

test('both profiles and bounded frame counts: exact shadow, immutable authority',async()=>{
  for(const profile of ['portrait-1080p','landscape-1080p']) for(const n of [1,3,30]) {
    const f=fixture(n,profile), r=await reviewMediaResult(...f.args,wire(f.model));
    assert.deepEqual(r.frames,f.model.indices);assert.equal(r.shadow.status,'MATCH');
    assert.equal(r.verified.result_sha256,f.model.result_sha256);
    assert.ok([r,r.frames,r.shadow,r.verified].every(Object.isFrozen));
    assert.deepEqual([r.shadow.execution_authorized,r.shadow.verdict_reuse_authorized,r.playback_authorized,r.publication],[false,false,false,'HOLD']);
  }
});
test('unavailable and invalid advisory proposals cannot change verified output',async()=>{
  const f=fixture(), baseline=await reviewMediaResult(...f.args);
  assert.equal(baseline.shadow.status,'UNAVAILABLE');
  const bad=[wire({...f.model,indices:[0,2,1]}),wire({...f.model,indices:[0,1]}),wire({...f.model,indices:[0,1,1]}),wire({...f.model,indices:[0,1,2,3]}),wire({...f.model,result_sha256:'0'.repeat(64)}),wire({...f.model,fps:60}),wire({...f.model,publication:'OPEN'}),new Uint8Array(2049),new Uint8Array([255]),'not bytes'];
  for(const p of bad){const r=await reviewMediaResult(...f.args,p);assert.equal(r.shadow.status,'MISMATCH');assert.deepEqual(r.verified,baseline.verified);assert.deepEqual(r.frames,baseline.frames);assert.equal(r.playback_authorized,false);}
});
test('shadow match cannot rescue wrong native result or artifact',async()=>{
  const f=fixture(), p=wire(f.model);
  for(const index of [0,1,2,3,4,5]){const args=[...f.args];args[index]=index<4?enc.encode('different'):'0'.repeat(64);await assert.rejects(reviewMediaResult(...args,p));}
});
test('all caller bytes may change after invocation without changing review',async()=>{
  const f=fixture(), p=wire(f.model), expected=await reviewMediaResult(...f.args,p);
  const pending=reviewMediaResult(...f.args,p);for(const b of [...f.args.slice(0,4),p]) b.fill(0);
  assert.deepEqual(await pending,expected);
});

test('Python Bloodshot-shaped report normalizes into exact Turing advisory proposal',async()=>{
  const {spawnSync}=await import('node:child_process');
  const script='import sys; from bloodshot_census import normalize_frames_report; sys.stdout.buffer.write(normalize_frames_report(sys.stdin.buffer.read(),result_pin=sys.argv[1],expected_frames=int(sys.argv[2])))';
  for(const n of [1,3,30]) {
    const f=fixture(n);
    const report={out:'not-read.png',frames:f.model.indices.map(i=>({index:i,time_s:i/30,end_s:(i+1)/30,tile:[i*32,0,32,32]}))};
    const normalize=value=>spawnSync('python3',['-B','-c',script,f.model.result_sha256,String(n)],{
      cwd:new URL('../research/media_command/',import.meta.url),input:JSON.stringify(value),timeout:5000,maxBuffer:16384});
    const p=normalize(report);assert.equal(p.status,0,p.stderr.toString());assert.deepEqual(new Uint8Array(p.stdout),wire(f.model));
    const reviewed=await reviewMediaResult(...f.args,new Uint8Array(p.stdout));
    assert.deepEqual([reviewed.shadow.status,reviewed.playback_authorized,reviewed.publication],['MATCH',false,'HOLD']);
    report.frames.pop();const bad=normalize(report);assert.equal(bad.status,1);assert.equal(bad.stdout.length,0);
  }
});
