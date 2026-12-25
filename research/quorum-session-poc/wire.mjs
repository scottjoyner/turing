// Strict bounded JSON ingress for the quorum reference. No policy comes from wire input.
import { TextDecoder } from 'node:util';
export const WIRE_LIMITS = Object.freeze({bytes:65536,depth:12,values:2048,string:2048,collection:64});
const fail = message => {throw Error(message);};
export function parseWire(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength>WIRE_LIMITS.bytes) fail('wire byte limit or type');
  const s=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  let i=0,count=0;
  const ws=()=>{while(i<s.length && /[ \t\r\n]/.test(s[i])) i++;};
  function string(){
    const start=i++;
    while(i<s.length){
      const c=s[i++];
      if(c==='"'){
        const v=JSON.parse(s.slice(start,i));
        if(v.length>WIRE_LIMITS.string || /[\uD800-\uDFFF]/u.test(v)) fail('invalid wire string');
        return v;
      }
      if(c==='\\')i++;
    }
    fail('unterminated string');
  }
  function value(depth){
    if(depth>WIRE_LIMITS.depth || ++count>WIRE_LIMITS.values) fail('wire complexity limit');
    ws(); const c=s[i];
    if(c==='"')return string();
    if(c==='{'||c==='['){
      i++;const object=c==='{',close=object?'}':']',out=object?Object.create(null):[];let n=0;
      ws();if(s[i]===close){i++;return out;}
      for(;;){
        if(++n>WIRE_LIMITS.collection)fail('wire collection limit');
        if(object){
          if(s[i]!=='"')fail('expected object key');const k=string();
          if(Object.hasOwn(out,k))fail('duplicate wire key');
          ws();if(s[i++]!==':')fail('expected colon');out[k]=value(depth+1);
        }else out.push(value(depth+1));
        ws();if(s[i]===close){i++;return out;}if(s[i++]!==',')fail('expected delimiter');ws();
      }
    }
    // All numeric fields in this protocol are unsigned safe integers. Reject
    // exponent/fraction/negative forms before conversion, including -0.
    const token=/^(?:0|[1-9][0-9]*)/.exec(s.slice(i));
    if(token){i+=token[0].length;const n=Number(token[0]);if(!Number.isSafeInteger(n))fail('unsafe wire integer');return n;}
    for(const [word,v] of [['true',true],['false',false],['null',null]])if(s.startsWith(word,i)){i+=word.length;return v;}
    fail('invalid wire token');
  }
  const out=value(1);ws();if(i!==s.length)fail('trailing wire data');return out;
}
// Only syntactically admitted, exact-shape envelopes reach the one-use gate.
// Malformed wire does not consume any challenge. A submitted proof does.
export function finishWire(gate, bytes){
  const r=parseWire(bytes);
  if(!r||Array.isArray(r)||typeof r!=='object'||Object.keys(r).length!==3||r.schema!=='turing.quorum-submit.v1'||typeof r.challenge!=='string'||!/^[a-f0-9]{64}$/.test(r.challenge)||!Object.hasOwn(r,'anchors'))fail('invalid submission envelope');
  return gate.finish(r.challenge,r.anchors);
}

// Trusted endpoint selection: the submitted envelope cannot choose the operation.
export function finishExecutionWire(gate,bytes){return finishWire({finish:(challenge,anchors)=>gate.executeBound(challenge,anchors)},bytes);}
