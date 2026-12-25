import {args,frame} from '../depth-chunk-journal/fixture.mjs';
import {join} from 'node:path';
export {frame};
const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(41),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
export const config=root=>({journal:args(join(root,'journal')),anchor:{dir:join(root,'anchor'),stream:'chunk-anchor-r41-test',key}});
