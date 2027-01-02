import {prepare,cameraMatrix} from "./geometry.mjs";
const $=id=>document.getElementById(id),canvas=$("scene"),gl=canvas.getContext("webgl2");
if(!gl){$("status").textContent="WebGL2 unavailable";throw Error("WebGL2 unavailable");}
function shader(type,src){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}
const program=gl.createProgram();
gl.attachShader(program,shader(gl.VERTEX_SHADER,`#version 300 es
layout(location=0) in vec3 pos; uniform mat4 vp; out float height; void main(){height=pos.y;gl_Position=vp*vec4(pos,1.);}`));
gl.attachShader(program,shader(gl.FRAGMENT_SHADER,`#version 300 es
precision mediump float; in float height; uniform vec3 color; out vec4 pixel; void main(){pixel=vec4(color*clamp(1.+height*.009,.75,1.25),1.);}`));
gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
const vp=gl.getUniformLocation(program,"vp"),color=gl.getUniformLocation(program,"color");
let scene=[],cam={x:0,y:100,z:-250,yaw:0,pitch:-.35},generation=0,keys=new Set();
function upload(data,c){const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);return {buffer,count:data.length/3,c};}
$("file").onchange=async()=>{const gen=++generation;try{const f=$("file").files[0];if(!f||f.size>8*1024*1024)throw Error("missing or oversized world");const raw=await f.arrayBuffer(),w=JSON.parse(new TextDecoder().decode(raw)),g=prepare(w);if(gen!==generation)return;const next=[upload(g.terrain,[.30,.42,.26]),upload(g.roads,[.28,.29,.32])];for(const o of scene)gl.deleteBuffer(o.buffer);scene=next;$("credit").textContent=w.attribution.join(" | ");$("status").textContent=`${g.terrain.length/9} terrain + ${g.roads.length/9} road triangles; local file, no external authentication.`;}catch(e){if(gen===generation)$("status").textContent=e.message;}};
$("reset").onclick=()=>cam={x:0,y:100,z:-250,yaw:0,pitch:-.35};
const controls=new Set(["w","s","a","d","q","e"]);
addEventListener("keydown",e=>{const k=e.key.toLowerCase();if(controls.has(k)&&e.target.tagName!=="INPUT"){e.preventDefault();keys.add(k);}});
addEventListener("keyup",e=>keys.delete(e.key.toLowerCase()));addEventListener("blur",()=>keys.clear());
let previous=performance.now();
function frame(now){
 const dt=Math.min(.1,(now-previous)/1000);previous=now;
 cam.yaw+=((keys.has("a")?1:0)-(keys.has("d")?1:0))*dt*1.5;
 const speed=((keys.has("w")?1:0)-(keys.has("s")?1:0))*30;
 cam.x+=Math.sin(cam.yaw)*speed*dt;cam.z+=Math.cos(cam.yaw)*speed*dt;cam.y+=((keys.has("e")?1:0)-(keys.has("q")?1:0))*20*dt;
 const w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight);
 if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
 gl.viewport(0,0,w,h);gl.enable(gl.DEPTH_TEST);gl.clearColor(.54,.68,.8,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
 gl.useProgram(program);gl.uniformMatrix4fv(vp,false,cameraMatrix(cam.x,cam.y,cam.z,cam.yaw,cam.pitch,w/h));
 for(const o of scene){gl.bindBuffer(gl.ARRAY_BUFFER,o.buffer);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0);gl.uniform3fv(color,o.c);gl.drawArrays(gl.TRIANGLES,0,o.count);}
 requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
