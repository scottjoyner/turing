// Advisory confidence from successive caller-reported committed frames.
// Does not grant authority, establish freshness or validate the source transaction.
const motion=new Set(['left','right','forward','back','turn-left','turn-right']);
const coordinates=['x','y','z','yaw'];
export function createDirectionalConfidence(minRun=2){
 if(!Number.isSafeInteger(minRun)||minRun<1||minRun>8)throw Error('confidence threshold');
 let last=null,run=0,previous=null,revision=null;
 let accepted=0,suppressed=0;
 function observe(state,action){
  if(!state||!Number.isSafeInteger(state.revision)||state.revision<1||!state.camera||!coordinates.every(k=>Number.isFinite(state.camera[k])))throw Error('confidence state');
  const camera=Object.fromEntries(coordinates.map(k=>[k,state.camera[k]]));
  const continuous=revision!==null&&state.revision===revision+1;
  const changed=previous!==null&&coordinates.some(k=>previous[k]!==camera[k]);
  if(!continuous||!changed||!motion.has(action)){run=0;last=null;}
  else {run=last===action?Math.min(8,run+1):1;last=action;}
  previous=camera;revision=state.revision;
  const allow=run>=minRun;if(allow)accepted++;else suppressed++;
  return allow;
 }
 return Object.freeze({observe,metrics(){return {accepted,suppressed,run,minRun}},reset(){last=null;run=0;previous=null;revision=null}});
}
