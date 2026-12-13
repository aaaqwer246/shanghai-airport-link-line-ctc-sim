'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),os=require('node:os');
const {pathToFileURL}=require('node:url');
let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=require(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')));}
(async()=>{
 const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1600,height:1000}});
  await page.goto(pathToFileURL(path.join(__dirname,'..','index.html')).href+'?play=0');await page.waitForFunction(()=>window.__app?.lastState);
  const result=await page.evaluate(()=>{
   const problems=[],samples=[];
   if(YS.map(s=>s.code).join(',')!=='HQ2,ZCR,JHR,SSL,EKQ,SIR,P12')problems.push('全线三字码');
   if(JSON.stringify(YS.map(s=>s.transfers))!==JSON.stringify([['2','10','DZ','JM'],['9'],['15','19'],['19'],['21'],[],['2','cf']]))problems.push('换乘名单');
   const sim=new Sim(),plan=sim.buildState(27000),canvas=document.querySelector('#yardCanvas');
   for(const theme of ['dark','light']) {
    applyTheme(theme,false);
    for(const id of ['S008','N071']) for(let j=1;j<=5;j++) {
     const event=plan.svcState[id].events[j],si=plan.svcState[id].svc.ev[j].si;
     for(const [label,t] of [['open',event.arr+5],['closed',event.dep-1]]) {
      const state=sim.buildState(t),p=yardPlacements(state,t).find(p=>p.id===id);
      if(!p||p.kind!=='dwell'){problems.push(id+'/'+si+'未停站');continue;}
      const v={zoom:1,px:0,py:0};drawYard(canvas,state,v,{station:si,mainView:v});
      const pane=yardPanels(canvas.clientWidth,canvas.clientHeight,si).detail,pr=yardPaneProjection(canvas.clientWidth,pane,v);
      const sign=p.y<0?-1:1,S=YS[si],edge=S.kind==='pass4'?sign*25:S.kind==='sln4'?sign*15.5:sign*13;
      const ctx=canvas.getContext('2d'),dpr=devicePixelRatio;
      const pixel=Array.from(ctx.getImageData(Math.round(pr.X(YGEO.cx[si]+PLATFORM_WIDTH*.3)*dpr),Math.round(pr.Y(edge)*dpr),1,1).data).slice(0,3).join(',');
      const green=theme==='dark'?'54,237,76':'39,131,69';
      if(pixel!==green)problems.push(theme+'/'+id+'/'+si+'/'+label+':'+pixel);
      samples.push({theme,id,si,label,pixel});
     }
    }
   }
   for(const theme of ['dark','light']) {
    applyTheme(theme,false);
    for(let si=0;si<7;si++) {
     const v={zoom:1,px:0,py:0},pane=yardPanels(canvas.clientWidth,canvas.clientHeight,si).detail;
     const pr=yardPaneProjection(canvas.clientWidth,pane,v),ctx=canvas.getContext('2d'),texts=[],original=ctx.fillText;
     ctx.fillText=function(text,...args){texts.push(text);return original.call(this,text,...args);};
     try{drawStationWiring(canvas,v,pane,null,{});}finally{ctx.fillText=original;}
     if(texts.some(t=>String(t).includes('换乘')))problems.push(si+'线路有前缀');
     const edges=si===0?[-32,-25.5,-10.5,-7.5,7.5,10.5,25.5,28.5,43.5]:si===6?[-7.5,7.5]:[2,4].includes(si)?[-25,25]:si===3?[-23.5,-15.5,15.5,23.5]:[-13,13];
     for(const edge of edges) {
      const pixel=Array.from(ctx.getImageData(Math.round(pr.X(YGEO.cx[si]+PLATFORM_WIDTH*.3)*devicePixelRatio),Math.round(pr.Y(edge)*devicePixelRatio),1,1).data).slice(0,3).join(',');
      if(pixel!==(theme==='dark'?'54,237,76':'39,131,69'))problems.push(theme+'/'+si+'/空站/'+edge+':'+pixel);
     }
    }
   }
   applyTheme('dark');selectYardStation(0);renderAll(performance.now());
   return {problems,count:samples.length};
  });
  assert.deepEqual(result.problems,[]);console.log('PASS '+result.count+' 两方向、五站、双主题开门/门闭常亮像素检查；线路及全线三字码检查通过');
  const out=path.join(os.tmpdir(),'airport-dispatch-ui-check');
  await page.screenshot({path:path.join(out,'platform-hongqiao-dark.png')});
  await page.evaluate(()=>{applyTheme('light');const t=__app.sim.buildState(27000).svcState.S008.events[1].arr+5;__app.sim.jump(t);selectYardStation(1);renderAll(performance.now());});
  await page.screenshot({path:path.join(out,'platform-doors-light.png')});
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
