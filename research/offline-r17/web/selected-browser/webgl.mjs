import {decodeMesh} from './artifact.mjs';
import {renderTopDown} from '../depth-browser-artifact/renderer.mjs';
// Historical pin is supplied by trusted admission. No live freshness assertion.
export async function renderAdmittedTopDown(canvas,bytes,pin,size=128){
 const geometry=await decodeMesh(bytes,pin);
 return renderTopDown(canvas,geometry,{...geometry.header.bounds,size});
}
