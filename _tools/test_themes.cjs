'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const {pathToFileURL}=require('node:url');
let chromium;
try {({chromium}=require('playwright'));}
catch {({chromium}=require(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')));}
async function main(){
 const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
 let count=0;const check=(ok,msg)=>{assert.ok(ok,msg);count++;console.log('PASS',msg);};
 const out=path.join(os.tmpdir(),'airport-dispatch-ui-check');fs.mkdirSync(out,{recursive:true});
 try {
  const page=await browser.newPage({viewport:{width:1600,height:1000}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const url=pathToFileURL(path.join(__dirname,'..','index.html')).href+'?play=0';
  await page.goto(url);await page.waitForFunction(()=>window.__app?.lastState);
  const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const color=selector=>page.locator(selector).evaluate(el=>getComputedStyle(el).backgroundColor);
  const snapshot=()=>page.evaluate(()=>JSON.stringify({time:__app.sim.time,speed:__app.speed,station:__app.yardStation,view:__app.yardView,main:__app.yardMainView,offsets:__app.yardLabelOffsets,state:__app.lastState}));
  check(await page.locator('#themeSelect').inputValue()==='dark','默认黑底');
  const dark=await page.locator('#yardCanvas').evaluate(c=>c.toDataURL());
  await page.selectOption('#themeSelect','light');await settle();
  check(await color('#titlebar')==='rgb(219, 230, 232)','标题栏浅色');
  check(await page.locator('#yardCanvas').evaluate(c=>Array.from(c.getContext('2d').getImageData(5,40,1,1).data).join(',')==='228,236,238,255'),'站场使用运行图浅灰蓝底');
  await page.screenshot({path:path.join(out,'theme-light-yard.png')});
  await page.evaluate(()=>{__app.yardView={zoom:1.2,px:15,py:5};__app.yardLabelOffsets={'main:S008':{x:20,y:10}};openModal('S008');});await settle();
  const before=await snapshot();
  const modal=page.locator('.m-box'),head=await page.locator('.m-head').boundingBox();
  await page.mouse.move(head.x+60,head.y+15);await page.mouse.down();await page.mouse.move(head.x+100,head.y+45);await page.mouse.up();
  const position=await modal.boundingBox();
  // 弹窗遮罩下直接触发同一change事件，验证主题更新不会重建详情控件。
  await page.evaluate(()=>{window.themeTestButton=document.querySelector('#modalBody button');const s=document.querySelector('#themeSelect');s.value='dark';s.dispatchEvent(new Event('change'));});await settle();
  check(await snapshot()===before,'主题切换保留完整仿真状态、缩放及车次窗偏移');
  check(JSON.stringify(await modal.boundingBox())===JSON.stringify(position),'保留详情拖动位置');
  check(await page.evaluate(()=>themeTestButton===document.querySelector('#modalBody button')),'保留详情控件节点');
  await page.evaluate(()=>{const s=document.querySelector('#themeSelect');s.value='light';s.dispatchEvent(new Event('change'));});await settle();
  check(await color('.m-box')==='rgb(242, 246, 246)','详情弹窗浅色');
  await page.screenshot({path:path.join(out,'theme-light-modal.png')});
  await page.locator('#modalBody [data-control="hold"]').click();await settle();
  check(await page.evaluate(()=>!!__app.lastState.svcState.S008.control.hold),'白底详情扣车命令正常');
  await page.keyboard.press('Escape');
  await page.reload();await page.waitForFunction(()=>window.__app?.lastState);await settle();
  check(await page.locator('#themeSelect').inputValue()==='light','刷新记住白底主题');
  await page.locator('[data-v="graph"]').click();await settle();
  check(await page.locator('#graphCanvas').isVisible(),'白底运行图正常显示');
  await page.screenshot({path:path.join(out,'theme-light-graph.png')});
  const lightGraph=await page.locator('#graphCanvas').evaluate(c=>c.toDataURL());
  const graphView=await page.evaluate(()=>JSON.stringify(__app.graphView));
  await page.selectOption('#themeSelect','dark');await settle();
  check(await page.locator('#graphCanvas').evaluate(c=>Array.from(c.getContext('2d').getImageData(5,40,1,1).data).join(',')==='16,15,17,255'),'运行图切为黑底');
  check(await page.evaluate(()=>JSON.stringify(__app.graphView))===graphView,'运行图主题切换保留时间窗口');
  await page.screenshot({path:path.join(out,'theme-dark-graph.png')});
  await page.selectOption('#themeSelect','light');await settle();
  check(await page.locator('#graphCanvas').evaluate(c=>c.toDataURL())===lightGraph,'运行图切回白底像素完全恢复');
  await page.locator('[data-v="yard"]').click();
  await page.evaluate(()=>selectYardStation(6));await settle();
  const labels=await page.evaluate(()=>{
   const texts=[],ctx=document.querySelector('#yardCanvas').getContext('2d'),original=ctx.fillText;
   ctx.fillText=function(text,...args){texts.push(text);return original.call(this,text,...args);};
   try {renderAll(performance.now());} finally {ctx.fillText=original;}
   return texts;
  });
  check(labels.includes('1 站台')&&labels.includes('2 站台')&&!labels.includes('1 / 2 航站楼'),'浦东岛式站台显示1站台和2站台');
  await page.screenshot({path:path.join(out,'theme-light-pudong.png')});
  await page.selectOption('#themeSelect','dark');await settle();
  await page.screenshot({path:path.join(out,'theme-dark-pudong.png')});
  await page.evaluate(()=>selectYardStation(0));await settle();

  await page.locator('[data-v="yard"]').click();await page.selectOption('#themeSelect','dark');await settle();
  check(await page.locator('#yardCanvas').evaluate(c=>c.toDataURL())===dark,'切回黑底站场像素完全恢复');
  await page.screenshot({path:path.join(out,'theme-dark-yard.png')});
  for(const width of [640,900,1280]) {
   await page.setViewportSize({width,height:1000});await page.selectOption('#themeSelect','light');await settle();
   check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'白底'+width+'宽度无横向溢出');
  }
  await page.evaluate(()=>localStorage.setItem('airport-dispatch-theme','invalid'));await page.reload();await page.waitForFunction(()=>window.__app?.lastState);
  check(await page.locator('#themeSelect').inputValue()==='dark','无效存储回退黑底');
  const blocked=await browser.newPage();
  await blocked.addInitScript(()=>{Object.defineProperty(window,'localStorage',{get(){throw new DOMException('blocked','SecurityError');}});});
  await blocked.goto(url);await blocked.waitForFunction(()=>window.__app?.lastState);await blocked.selectOption('#themeSelect','light');
  check(await blocked.evaluate(()=>__app.theme==='light'),'禁用存储仍可切换');
  check(errors.length===0,'无浏览器脚本错误');
  console.log(count+' theme checks passed. Screenshots: '+out);
 }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
