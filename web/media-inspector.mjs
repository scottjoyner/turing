import {inspectNativeIntent} from './native_intent_browser.mjs';
import {fixtures} from './media-intent-fixtures.mjs';

const select = document.querySelector('#fixture');
const status = document.querySelector('#status');
const details = document.querySelector('#details');
const canvas = document.querySelector('#frame');
const ctx = canvas.getContext('2d');
const bytes = new TextEncoder();
let generation = 0;
function clear() {
  details.replaceChildren();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}
function field(label, value) {
  const dt = document.createElement('dt'), dd = document.createElement('dd');
  dt.textContent = label; dd.textContent = String(value); details.append(dt, dd);
}
function draw(d) {
  const scale = Math.min((canvas.width-40)/d.width, (canvas.height-40)/d.height);
  const w = d.width*scale, h = d.height*scale;
  const x = (canvas.width-w)/2, y = (canvas.height-h)/2;
  ctx.fillStyle = '#27496b'; ctx.fillRect(x,y,w,h);
  ctx.strokeStyle = '#aac8e3'; ctx.strokeRect(x,y,w,h);
  ctx.fillStyle = '#ffffff'; ctx.font = '12px system-ui'; ctx.textAlign='center';
  ctx.fillText(`${d.width} × ${d.height}`, canvas.width/2,canvas.height/2);
}
async function update() {
  const current = ++generation;
  clear(); status.textContent = 'Checking…';
  try {
    const f = fixtures[Number(select.value)];
    const d = await inspectNativeIntent(bytes.encode(f.wire), f.pin);
    if (d.job !== f.job) throw new Error('job pin mismatch');
    if (current !== generation) return;
    for (const [label,value] of [
      ['Resolution', `${d.width} × ${d.height}`], ['Frame count', d.frames], ['Frame rate', `${d.fps} fps`],
      ['Duration', `${d.duration_numerator}/${d.duration_denominator} s`], ['Source bytes', d.source_bytes],
      ['Scratch required (bytes)', d.planned_scratch], ['Work limit (bytes)', d.work_bytes],
      ['Intent SHA-256', d.intent_sha256], ['Job SHA-256', d.job], ['Source SHA-256', d.source_sha256],
      ['Publication', d.publication], ['Privacy', d.privacy], ['Rights', d.rights], ['Human approved', d.human_approved]
    ]) field(label,value);
    draw(d); status.textContent='Verified fixture · inspection only';
  } catch {
    if (current !== generation) return;
    clear(); status.textContent='Refused · no verified request';
  }
}
select.addEventListener('change', update);
select.disabled=false;
update();
