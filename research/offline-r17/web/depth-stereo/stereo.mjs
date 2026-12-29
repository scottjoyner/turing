// R55B: bounded rectified grayscale stereo. No monocular or real-camera calibration claim.
const W=64,H=64,N=W*H,R=2;
const valid=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
function image(v){if(!(v instanceof Uint8Array)||!(v.buffer instanceof ArrayBuffer)||v.length!==N)throw Error('stereo raster');return new Uint8Array(v);}
export function estimateStereo(left,right,{fx,baseline,maxDisparity=12,uniqueness=40,maxMeanSAD=24,minTexture=20}={}){
 const a=image(left),b=image(right);
 if(!valid(fx,1,4096)||!valid(baseline,.001,4)||!Number.isInteger(maxDisparity)||maxDisparity<2||maxDisparity>24||!Number.isInteger(uniqueness)||!valid(uniqueness,1,6375)||!valid(maxMeanSAD,0,255)||!Number.isInteger(minTexture)||!valid(minTexture,1,255))throw Error('stereo calibration or budget');
 const costs={comparisons:0,absoluteDifferences:0},forward=new Uint8Array(N),reverse=new Uint8Array(N);
 const reasons={border:0,texture:0,ambiguity:0,cost:0,consistency:0,range:0,accepted:0};
 function search(src,dst,x,y,sign){
  let lo=255,hi=0;
  for(let dy=-R;dy<=R;dy++)for(let dx=-R;dx<=R;dx++){const v=src[(y+dy)*W+x+dx];lo=Math.min(lo,v);hi=Math.max(hi,v);}
  if(hi-lo<minTexture)return [0,'texture'];
  let best=Infinity,second=Infinity,bd=0;
  // Require all candidate windows. No partial search at image edges.
  for(let d=1;d<=maxDisparity;d++){
   const xx=x+sign*d;let sad=0;costs.comparisons++;
   for(let dy=-R;dy<=R;dy++)for(let dx=-R;dx<=R;dx++){sad+=Math.abs(src[(y+dy)*W+x+dx]-dst[(y+dy)*W+xx+dx]);costs.absoluteDifferences++;}
   if(sad<best){second=best;best=sad;bd=d;}else if(sad<second)second=sad;
  }
  if(best>maxMeanSAD*25)return [0,'cost'];
  if(second-best<uniqueness)return [0,'ambiguity'];
  return [bd,'accepted'];
 }
 const why=new Array(N).fill('border');
 for(let y=R;y<H-R;y++){
  for(let x=R+maxDisparity;x<W-R;x++){const [d,r]=search(a,b,x,y,-1);forward[y*W+x]=d;why[y*W+x]=r;}
  for(let x=R;x<W-R-maxDisparity;x++){reverse[y*W+x]=search(b,a,x,y,1)[0];}
 }
 const disparity=new Uint8Array(N),depth=new Float32Array(N);
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const i=y*W+x,d=forward[i];let r=why[i];
  if(d){
   if(reverse[y*W+x-d]!==d)r='consistency';
   else{
    const z=Math.fround(fx*baseline/d);
    if(!Number.isFinite(z)||z<=0||z>128)r='range';
    else{disparity[i]=d;depth[i]=z;r='accepted';}
   }
  }
  reasons[r]++;
 }
 return {width:W,height:H,disparity,depth,reasons,work:costs,calibration:{fx,baseline,maxDisparity},status:'SYNTHETIC_RECTIFIED_STEREO_ESTIMATE'};
}
