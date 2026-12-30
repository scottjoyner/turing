// Turing inspection boundary. Optional external frame census is advisory only.
import {inspectNativeIntent} from './native_intent_browser.mjs';
import {inspectNativeResult} from './native_result_browser.mjs';
const decoder = new TextDecoder('utf-8', {fatal:true, ignoreBOM:true});
const canonical = value => JSON.stringify(Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])));

export async function reviewMediaResult(intent, artifact, manifest, result, intentPin, resultPin, proposal=null) {
  // Copy the bounded intent and proposal before any asynchronous verification.
  if (!(intent instanceof Uint8Array) || intent.length<1 || intent.length>4096) throw Error('intent bounds');
  const i = new Uint8Array(intent);
  const supplied = proposal !== null;
  const p = proposal instanceof Uint8Array && proposal.length>0 && proposal.length<=2048 ? new Uint8Array(proposal) : null;
  const verified = await inspectNativeResult(i,artifact,manifest,result,intentPin,resultPin);
  const plan = await inspectNativeIntent(i,intentPin);
  const frames = Object.freeze(Array.from({length:plan.frames},(_,index)=>index));
  let status = supplied ? 'MISMATCH' : 'UNAVAILABLE';
  if (p) {
    try {
      const expected = {schema:'mc-frame-census-v1',result_sha256:verified.result_sha256,
        fps:plan.fps,indices:frames};
      if (decoder.decode(p) === canonical(expected)) status = 'MATCH';
    } catch { status = 'MISMATCH'; }
  }
  return Object.freeze({verified,frames,fps:plan.fps,shadow:Object.freeze({status,
    authority:'advisory_only',execution_authorized:false,verdict_reuse_authorized:false}),
    playback_authorized:false,publication:'HOLD'});
}
