import {fixture} from '../transformer-int8/weights.mjs';
export function random(seed,scale){let x=seed;return Array.from({length:1536},()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return Math.fround(((x>>>0)/4294967296*2-1)*scale)});}
export const calibration=()=>[...Array.from({length:12},(_,i)=>fixture(i+1)),...Array.from({length:6},(_,i)=>random(601+i,[.25,.5,1,2,.25,2][i]))];
export const holdout=()=>Array.from({length:16},(_,i)=>random(701+i,[.25,.5,1,2][i%4]));
export const stress=()=>[new Array(1536).fill(0),new Array(1536).fill(2),Array.from({length:1536},(_,i)=>i%2?2:-2),random(401,.5),random(402,1),random(403,2),random(404,2),random(405,1e-38)];
