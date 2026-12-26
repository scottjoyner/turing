import {join} from 'node:path';
import {config} from '../depth-chunk-anchor/fixture.mjs';
const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(46),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
export const cfg=root=>({...config(root),control:{dir:join(root,'control'),stream:'r46-fence',key}});
