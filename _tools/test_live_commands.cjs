/* 播放中的真实鼠标/键盘命令回归；覆盖弹窗刷新与按下/松开之间的竞争。 */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
let chromium;
try {({chromium}=require('playwright'));}
catch {({chromium}=require(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')));}
let count=0;
const check=(ok,msg)=>{assert.ok(ok,msg);count++;console.log('PASS',msg);};
async function main() {
  const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
  try {
    const page=await browser.newPage({viewport:{width:1600,height:1000}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const url=pathToFileURL(path.join(__dirname,'..','index.html')).href+'?play=0&t=05:48:00';
    const pacedClick=async selector=>{
      const button=page.locator(selector);await button.waitFor();assert.ok(await button.isEnabled());
      const box=await button.boundingBox();
      await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
      await page.waitForTimeout(500);await page.mouse.up();
    };
    const state=()=>page.evaluate(()=>{
      const sim=window.__app.sim,st=sim.buildState(sim.time).svcState.S001;
      return {playing:sim.playing,time:sim.time,hold:!!st.control.hold,brake:!!st.control.brake,skip:st.skipStops.includes(2),commands:sim.limitHistory.filter(e=>e.command).map(e=>e.command)};
    });
    for(const speed of [1,60]) {
      await page.goto(url);await page.waitForFunction(()=>window.__app?.lastState);
      await page.evaluate(speed=>{const app=window.__app;app.speed=speed;app.sim.playing=true;updatePlayBtn();openModal('S001');},speed);
      const before=await state();
      await pacedClick('#modalBody [data-control="hold"]');
      let current=await state();
      check(current.hold,speed+'倍速播放时跨两次弹窗刷新按下/松开，扣车命令成功发布');
      check(current.playing && current.time>before.time,'发布扣车后保持'+speed+'倍速运行');
      check(current.commands.length===1 && current.commands[0].t>=before.time && current.commands[0].t<=current.time,'扣车按实际点击时刻记录，只有一条命令');
      await pacedClick('#modalBody [data-control="hold"]');
      current=await state();check(!current.hold && current.playing,'播放中解除扣车并保持运行');
      await pacedClick('#modalBody [data-skip="2"]');
      current=await state();check(current.skip && current.playing,'播放中发布景洪路越行命令');
      await pacedClick('#modalBody [data-skip="2"]');
      current=await state();check(!current.skip && current.playing,'播放中取消越行命令');
      await pacedClick('#modalBody [data-control="brake"]');
      current=await state();check(current.brake && current.playing,'播放中发布紧急制动，列车继续按制动过程推演');
      await pacedClick('#modalBody [data-control="brake"]');
      current=await state();check(!current.brake && current.playing,'播放中解除紧急制动');
      const hold=page.locator('#modalBody [data-control="hold"]');await hold.focus();
      await page.evaluate(()=>{window.commandButton=document.querySelector('#modalBody [data-control="hold"]');});
      await page.waitForTimeout(500);
      check(await page.evaluate(()=>document.activeElement===window.commandButton && window.commandButton===document.querySelector('#modalBody [data-control="hold"]')),'实时刷新保留命令按钮和键盘焦点');
      await page.keyboard.press('Enter');current=await state();check(current.hold && current.playing,'播放中键盘Enter可发布扣车命令');
      await pacedClick('#modalBody [data-control="hold"]');
      current=await state();
      check(!current.hold && current.commands.length===8 && new Set(current.commands.map(e=>e.seq)).size===8,'八次发布/取消均记录一次，无重复或遗漏');
      await page.keyboard.press('Escape');
      await page.locator('#sectionLimits [data-section="1"][data-dir="down"]').selectOption('80');
      check(await page.evaluate(()=>window.__app.sim.playing && window.__app.sim.sectionLimits.down[1]===80),'播放中修改限速成功并保持运行');
    }
    await page.goto(url);await page.waitForFunction(()=>window.__app?.lastState);
    await page.evaluate(()=>openModal('S001'));await pacedClick('#modalBody [data-control="hold"]');
    check((await state()).hold && !(await state()).playing,'原本暂停时发布命令仍保持暂停');
    check(!errors.length,'无浏览器脚本错误：'+errors.join(','));
    console.log(count+' live-command browser checks passed.');
  } finally {await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
