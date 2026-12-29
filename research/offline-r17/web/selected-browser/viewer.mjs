import {decodeMesh,sha} from './artifact.mjs';
const canvas=document.querySelector('#mesh'),ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
const report=async x=>{document.querySelector('#status').textContent=JSON.stringify({...x,png:undefined},null,2);await fetch('/report',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(x)});};
async function get(path,max){const r=await fetch(path,{cache:'no-store'});if(!r.ok)throw Error('resource');const reader=r.body.getReader(),parts=[];let total=0;try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>max)throw Error('resource budget');parts.push(value);}}finally{await reader.cancel();}const out=new Uint8Array(total);let at=0;for(const x of parts){out.set(x,at);at+=x.length;}return out;}
try{
 const q=new URLSearchParams(location.search),pin=JSON.parse(q.get('pin')),oracleDigest=q.get('oracle');
 const raw=await get('/world.bin',1500000),oracleBytes=await get('/oracle.json',16384);
 if(await sha(oracleBytes)!==oracleDigest)throw Error('oracle digest');
 const oracle=JSON.parse(new TextDecoder().decode(oracleBytes));
 const start=performance.now(),mesh=await decodeMesh(raw,pin),parseMs=performance.now()-start;
 const {header:h,vertices:v,triangles:t}=mesh,axes=[[0,1],[0,2],[1,2]],offsets=[8,280,552],scale=7,oy=24;
 if(oracle.masks.length!==3)throw Error('oracle axes');
 function render(){
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);
  for(const [i,[u,w]] of axes.entries()){
   ctx.fillStyle='#144e94';
   for(let k=0;k<t.length;k+=3){const p=[t[k],t[k+1],t[k+2]].map(n=>[offsets[i]+scale*(v[n*3+u]-h.bounds.min[u]),oy+scale*(v[n*3+w]-h.bounds.min[w])]);
    if((p[1][0]-p[0][0])*(p[2][1]-p[0][1])===(p[1][1]-p[0][1])*(p[2][0]-p[0][0]))continue;
    ctx.beginPath();ctx.moveTo(...p[0]);ctx.lineTo(...p[1]);ctx.lineTo(...p[2]);ctx.closePath();ctx.fill();
   }
  }
 }
 const drawMs=[];for(let i=0;i<5;i++){await new Promise(requestAnimationFrame);const a=performance.now();render();drawMs.push(performance.now()-a);}
 const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data,results=[];let checks=0;
 for(const [i,[u,w]] of axes.entries()){
  const o=oracle.masks[i],width=h.bounds.max[u]-h.bounds.min[u],height=h.bounds.max[w]-h.bounds.min[w];if(o.u!==u||o.w!==w||o.width!==width||o.height!==height||o.mask.length!==width*height)throw Error('oracle dimensions');
  let covered=0;for(let y=0;y<height;y++)for(let x=0;x<width;x++){const at=4*((oy+scale*y+2)*canvas.width+offsets[i]+scale*x+4),actual=pixels[at]<120&&pixels[at+2]>100?1:0;if(actual!==o.mask[y*width+x])throw Error('pixel oracle '+i+' '+x+' '+y);covered+=actual;checks++;}
  results.push({axes:[u,w],cells:width*height,covered});
 }
 await report({status:'PASS',userAgent:navigator.userAgent,artifactDigest:pin.digest,triangles:h.indices/3,vertices:h.vertices,faces:h.faces,checks,results,parseMs,drawMs,renderer:'Canvas2D orthographic triangle rasterization',png:canvas.toDataURL('image/png')});
}catch(e){await report({status:'FAIL',error:String(e)});}
