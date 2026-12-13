'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {Sim,MODEL,STATIONS,YGEO,YARD_CROSSOVERS,kmToX}=new Function(['data.js','engine.js','yard.js'].map(f=>fs.readFileSync(path.join(__dirname,'..','src',f),'utf8')).join('\n')+';return {Sim,MODEL,STATIONS,YGEO,YARD_CROSSOVERS,kmToX}')();
let n=0;const check=(ok,msg)=>{assert.ok(ok,msg);n++;console.log('PASS',msg);};
for(const [m,x] of [[MODEL.DJQ_TURNOUT_START,YARD_CROSSOVERS[5].x0],[MODEL.DJQ_TURNOUT_END,YARD_CROSSOVERS[5].x1]])
 check(Math.abs(kmToX(STATIONS[5].km+m/1000)-YGEO.cx[5]-x)<1e-7,'度假区渡线物理边界与画面坐标一致');
const sim=new Sim();for(const si of [2,3,4,5])sim.setSkipStop('S009',si);
const plan=sim.buildState(sim.time),up=plan.svcState.N075,lock=up.crossingTimes.find(r=>r.si===5),wait=plan.holds.find(h=>h.svc==='S009'&&h.atName==='上海国际旅游度假区');
check(lock.to<up.events[1].arr && lock.to<up.events[1].dep,'返程车进站前车尾已出清，不等待下次发车才释放');
for(const delta of [-.1,.1]){
 const state=sim.buildState(lock.to+delta),tail=state.svcState.N075.seg.km+MODEL.TRAIN_LENGTH/1000,boundary=STATIONS[5].km+MODEL.DJQ_TURNOUT_START/1000;
 check(delta<0?tail>boundary:tail<boundary,'以真实200.5米车尾判定渡线出清 '+delta);
}
check(wait && wait.begin===plan.svcState.S009.events[5].arr && wait.at<up.events[1].dep,'截图场景在本站待避，不等待返程车再次发车');
const atScreen=sim.buildState(29175);
check(atScreen.svcState.S009.seg.kind==='dwell' && atScreen.svcState.S009.seg.si===5 && atScreen.svcState.S009.seg.doorsClosed,'08:06:15越站列车已接入下行站台，等出站且不开门');
check(!plan.holds.some(h=>h.svc==='S009'&&h.atName==='上海国际旅游度假区进站信号前'),'出站冲突不转嫁为本站进站等待');
const entry=sim.buildState(plan.svcState.S009.events[5].arr-30);
check(entry.rail.signals.some(s=>s.si===5&&s.dir==='down'&&s.kind==='entry'&&s.aspect==='G') && entry.rail.signals.some(s=>s.si===5&&s.dir==='down'&&s.kind==='exit'&&s.aspect==='R'),'接车绿灯与出站红灯独立');
check(!entry.rail.routes.some(r=>r.si===5&&r.svcId==='S009'&&r.kind==='exit'&&r.locked),'接车不会同时放行站台外出站进路');
for(let t=wait.begin;t<up.events[1].dep+10;t+=2){
 const state=sim.buildState(t);
 assert.ok(state.rail.blocks.every(b=>b.occupied.length<=1),'实际闭塞不重叠');
 const downLock=state.svcState.S009.crossingTimes.find(r=>r.si===5);
 assert.ok(downLock.from>=lock.to-.001,'实际跨线冲突仍保持互斥');
}
check(true,'解除多余等待后，跨线冲突和闭塞互斥仍有效');
const independent=new Sim();for(const si of [2,3,4])independent.setSkipStop('S009',si);
const stopped=independent.buildState(29175);
check(stopped.svcState.S009.seg.kind==='dwell' && !stopped.holds.some(h=>h.svc==='S009'&&h.cause==='N075'),'独立到发股道允许同时接车，站内停站不被东侧跨线误拦');
console.log(n+' resort clearance checks passed.');
