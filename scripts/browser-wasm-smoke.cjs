const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const fs=require("node:fs");
(async()=>{
 const browser=await chromium.launch({headless:true, ...(process.env.TURING_CHROMIUM_PATH ? {executablePath:process.env.TURING_CHROMIUM_PATH} : {})});
 try {
  const page=await browser.newPage();
  await page.goto(process.env.TURING_SMOKE_URL || "http://127.0.0.1:8765/web/kernel-smoke.html");
  await page.waitForFunction(()=>typeof window.runReplay==="function");
  const expected=JSON.parse(fs.readFileSync("fixtures/world-replay-result-v1.json","utf8"));
  const first=await page.evaluate(()=>window.runReplay());
  assert.deepEqual(first.result,expected);
  await page.evaluate(()=>window.cancelKernel());
  const second=await page.evaluate(()=>window.runReplay());
  assert.deepEqual(second.result,expected);
  const world=fs.readFileSync("fixtures/world-package-v1.json","utf8");
  const events=fs.readFileSync("fixtures/world-events-v1.json","utf8");
  const job=id=>({id,world,events});
  const input=JSON.stringify({jobs:[job(3),job(1),{id:2,world:"{}",events:"{}"},job(4)],cancel:[1]});
  const golden={schema:"turing.kernel-batch-result.v1",receipts:[
   {id:1,status:"cancelled"},{id:3,status:"completed",result:expected},
   {id:2,status:"failed",error:"invalid replay"},{id:4,status:"completed",result:expected}
  ]};
  assert.deepEqual(await page.evaluate(input=>window.runBatch(input),input),golden);
  const rejected=JSON.stringify({jobs:[job(1),job(1)],cancel:[]});
  await assert.rejects(page.evaluate(input=>window.runBatch(input),rejected),/Duplicate/);
  const cancellation=await page.evaluate(async input=>{
   const p=window.runBatch(input);
   window.cancelKernel();
   try {await p; return "unexpected success";} catch(e){return String(e);}
  },input);
  assert.match(cancellation,/cancelled/);
  assert.deepEqual(await page.evaluate(input=>window.runBatch(input),input),golden);
  console.log(JSON.stringify({firstMs:first.elapsedMs,restartMs:second.elapsedMs,batchGolden:"PASS",duplicate:"PASS",pendingCancellation:"PASS",batchRestart:"PASS"}));
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
