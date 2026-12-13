'use strict';
const path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=require(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')));}
(async()=>{
 const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
 try {
  const page=await browser.newPage({viewport:{width:1600,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.join(__dirname,'..','index.html')).href+'?play=0&t=05:30:00&station=5');
  await page.waitForFunction(()=>window.__app?.lastState);
  const result=await page.evaluate(()=>{
   const app=window.__app;for(const si of [2,3,4,5])app.sim.setSkipStop('S009',si);
   app.sim.jump(29175);selectYardStation(5);renderAll(performance.now());
   const s=app.lastState.svcState.S009;
   return {kind:s.seg.kind,si:s.seg.si,doors:s.seg.doorsClosed,signal:app.lastState.rail.signals.find(x=>x.si===5&&x.dir==='down'&&x.kind==='exit').aspect,visible:app.yardHits.detailTrains.some(h=>h.id==='S009')};
  });
  assert.deepEqual(result,{kind:'dwell',si:5,doors:true,signal:'R',visible:true});
  assert.equal(errors.length,0);
  const screenshot=path.join(os.tmpdir(),'airport-dispatch-ui-check','resort_route_split.png');await page.screenshot({path:screenshot});
  console.log('PASS 截图场景：列车接入本站、出站红灯、越站车门关闭、实际车次可见，无脚本错误');console.log(screenshot);
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
