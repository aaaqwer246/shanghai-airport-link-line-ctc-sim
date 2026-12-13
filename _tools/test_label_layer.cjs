'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),os=require('node:os');
const {pathToFileURL}=require('node:url');
let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=require(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')));}
(async()=>{const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});try{
 const page=await browser.newPage({viewport:{width:1600,height:1000}});
 await page.goto(pathToFileURL(path.join(__dirname,'../index.html')).href+'?play=0');await page.waitForFunction(()=>window.__app?.lastState);
 const result=await page.evaluate(()=>{
  const errors=[],canvas=document.querySelector('#yardCanvas'),v={zoom:1,px:0,py:0},state=__app.lastState;
  for(const theme of ['dark','light']) for(const local of [false,true]){
   applyTheme(theme,false);
   const hits=drawYard(canvas,state,v,{station:0,mainView:v});
   const h=hits.trains.find(p=>p.panel===(local?'detail':'main')&&!['parked','pre'].includes(p.kind));
   const panes=yardPanels(canvas.clientWidth,canvas.clientHeight,0),pr=local?yardPaneProjection(canvas.clientWidth,panes.detail,v):yardOperatingProjection(canvas.clientWidth,panes.overview,v);
   const targets=[[pr.X(YGEO.cx[0]+232),pr.Y(9)],[h.x,h.y]];
   for(const [x,y] of targets){
    const opts={station:0,mainView:v,labelDrag:{labelKey:h.labelKey,moved:true,labelX:x+30,labelY:y+17}};
    const changed=drawYard(canvas,state,v,opts);
    const pixel=Array.from(canvas.getContext('2d').getImageData(Math.round(x*devicePixelRatio),Math.round(y*devicePixelRatio),1,1).data).slice(0,3).join(',');
    if(pixel!==(theme==='dark'?'166,239,136':'182,233,155'))errors.push({theme,local,pixel});
    const hit=yardHit(changed,x,y);if(hit?.item?.labelKey!==h.labelKey)errors.push('置顶车次点击不匹配');
   }
  }
  applyTheme('dark');renderAll(performance.now());return errors;
 });
 assert.deepEqual(result,[]);console.log('PASS 双主题、上下屏车次牌覆盖道岔/列车标记且点击命中正确（8场景）');
 await page.screenshot({path:path.join(os.tmpdir(),'airport-dispatch-ui-check/label-layer-fixed.png')});
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
