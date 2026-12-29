// WebGL2 top-down orthographic qualification renderer. Not a navigation engine.
// Input must come from parseGeometry; caller supplies a bounded lattice crop.
export function renderTopDown(canvas,geometry,{min,max,size=128}){
 if(!Number.isInteger(size)||size<16||size>512||!Array.isArray(min)||!Array.isArray(max)||min.length!==3||max.length!==3||min.some((v,i)=>!Number.isInteger(v)||!Number.isInteger(max[i])||v< -2176||max[i]>2176||v>=max[i]))throw Error('render bounds');
 canvas.width=size;canvas.height=size;
 const gl=canvas.getContext('webgl2',{antialias:false,alpha:false,depth:true,preserveDrawingBuffer:true});
 if(!gl)throw Error('WebGL2 unavailable');
 const resources=[];
 function shader(type,source){const s=gl.createShader(type);resources.push(()=>gl.deleteShader(s));gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}
 try{
  const vs=shader(gl.VERTEX_SHADER,'#version 300 es\nin vec3 position; uniform vec3 lo; uniform vec3 span; void main(){gl_Position=vec4(2.0*(position-lo)/span-1.0,1.0);}');
  const fs=shader(gl.FRAGMENT_SHADER,'#version 300 es\nprecision highp float; out vec4 color; void main(){color=vec4(1.0,1.0,1.0,1.0);}');
  const program=gl.createProgram();resources.push(()=>gl.deleteProgram(program));gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);
  const vao=gl.createVertexArray();resources.push(()=>gl.deleteVertexArray(vao));gl.bindVertexArray(vao);
  const vb=gl.createBuffer(),ib=gl.createBuffer();resources.push(()=>gl.deleteBuffer(vb),()=>gl.deleteBuffer(ib));
  gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.bufferData(gl.ARRAY_BUFFER,geometry.vertices,gl.STATIC_DRAW);
  const loc=gl.getAttribLocation(program,'position');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,3,gl.SHORT,false,0,0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,geometry.triangles,gl.STATIC_DRAW);
  gl.uniform3fv(gl.getUniformLocation(program,'lo'),min);gl.uniform3fv(gl.getUniformLocation(program,'span'),max.map((v,i)=>v-min[i]));
  gl.viewport(0,0,size,size);gl.disable(gl.BLEND);gl.disable(gl.DITHER);gl.disable(gl.CULL_FACE);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);
  gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.drawElements(gl.TRIANGLES,geometry.triangles.length,gl.UNSIGNED_INT,0);
  const pixels=new Uint8Array(size*size*4);gl.readPixels(0,0,size,size,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
  if(gl.getError()!==gl.NO_ERROR)throw Error('WebGL operation failed');
  return {pixels,size,version:gl.getParameter(gl.VERSION),renderer:gl.getParameter(gl.RENDERER)};
 }finally{for(const dispose of resources.reverse())dispose();}
}
