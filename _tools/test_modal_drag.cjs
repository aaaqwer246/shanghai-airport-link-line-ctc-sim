'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {pathToFileURL}=require('node:url');
let chromium;
try {({chromium}=require('playwright'));}
catch {({chromium}=require(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')));}
async function main(){
  const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
  let count=0;const check=(ok,msg)=>{assert.ok(ok,msg);count++;console.log('PASS',msg);};
  try {
    const page=await browser.newPage({viewport:{width:1600,height:1000}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(pathToFileURL(path.join(__dirname,'..','index.html')).href+'?play=0');
    await page.waitForFunction(()=>window.__app?.lastState);
    await page.evaluate(()=>openModal('S008'));
    const box=page.locator('.m-box'),head=page.locator('.m-head');
    const before=await box.boundingBox(),h=await head.boundingBox();
    await page.evaluate(()=>{window.__app.sim.playing=true;});
    // 按住期间跨过数次实时标题/内容刷新，仍应由稳定的标题栏捕获指针。
    await page.mouse.move(h.x+80,h.y+15);await page.mouse.down();
    await page.waitForTimeout(650);await page.mouse.move(h.x+200,h.y+80,{steps:8});await page.mouse.up();
    const moved=await box.boundingBox();
    check(Math.abs(moved.x-before.x-120)<2&&Math.abs(moved.y-before.y-65)<2,'播放中跨刷新拖动标题栏准确移动弹窗');
    await page.waitForTimeout(650);
    const refreshed=await box.boundingBox();
    check(Math.abs(refreshed.x-moved.x)<1&&Math.abs(refreshed.y-moved.y)<1,'实时刷新保留拖动位置');
    check(await page.evaluate(()=>window.__app.sim.playing&&!window.__app.modalDrag),'松手结束拖动且不暂停仿真');
    await page.locator('#modalBody [data-control="hold"]').click();
    check(await page.evaluate(()=>!!window.__app.lastState.svcState.S008.control.hold),'拖动后扣车命令仍能生效');
    await page.locator('#btnModalClose').click();
    check(await page.locator('#modal.on').count()===0,'关闭按钮正常关闭，不触发拖动');
    await page.evaluate(()=>openModal('S008'));
    check(Math.abs((await box.boundingBox()).x-moved.x)<1,'重新打开保留窗口位置');
    let r=await head.boundingBox();
    await page.mouse.move(r.x+80,r.y+15);await page.mouse.down();
    await page.mouse.move(1599,999,{steps:8});await page.mouse.up();
    r=await box.boundingBox();
    check(r.x>=0&&r.y>=0&&r.x+r.width<=1600&&r.y+r.height<=1000,'拖到边缘时整个弹窗保持在视口内');
    await page.setViewportSize({width:800,height:600});await page.waitForTimeout(300);
    r=await box.boundingBox();
    check(r.x>=0&&r.y>=0&&r.x+r.width<=800&&r.y+r.height<=600,'缩小浏览器后自动收回可视范围');
    await box.evaluate(el=>el.scrollTop=100);await page.waitForTimeout(200);
    check(await box.evaluate(el=>el.scrollTop>0),'内容仍可独立滚动');
    await head.dblclick({position:{x:50,y:15}});
    r=await box.boundingBox();
    check(Math.abs(r.x+r.width/2-400)<1&&Math.abs(r.y+r.height/2-300)<1,'双击标题栏恢复居中');
    await page.keyboard.press('Escape');
    check(await page.locator('#modal.on').count()===0,'Escape仍可关闭弹窗');
    check(errors.length===0,'无浏览器脚本错误');
    console.log(count+' modal drag checks passed.');
  } finally {await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
