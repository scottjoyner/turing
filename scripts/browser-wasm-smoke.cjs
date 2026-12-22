const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const fs=require("node:fs");
(async()=>{
 const browser=await chromium.launch({headless:true});
 try {
  const page=await browser.newPage();
  await page.goto("http://127.0.0.1:8765/web/kernel-smoke.html");
  await page.waitForFunction(()=>typeof window.runReplay==="function");
  const expected=JSON.parse(fs.readFileSync("fixtures/world-replay-result-v1.json","utf8"));
  const first=await page.evaluate(()=>window.runReplay());
  assert.deepEqual(first.result,expected);
  await page.evaluate(()=>window.cancelKernel());
  const second=await page.evaluate(()=>window.runReplay());
  assert.deepEqual(second.result,expected);
  console.log(JSON.stringify({firstMs:first.elapsedMs,restartMs:second.elapsedMs}));
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
