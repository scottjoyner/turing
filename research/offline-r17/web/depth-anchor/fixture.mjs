import {join} from 'node:path';
import {args,frame} from '../depth-journal-incremental/fixture.mjs';
export {frame};
export const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(37),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
export const config=root=>({journal:args(join(root,'journal')),anchor:{dir:join(root,'anchor'),stream:'anchor-r37-test',key}});
