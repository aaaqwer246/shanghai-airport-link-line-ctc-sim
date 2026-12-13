'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const source=['data.js','engine.js','yard.js'].map(f=>fs.readFileSync(path.join(__dirname,'..','src',f),'utf8')).join('\n');
const {Sim,MODEL,STATIONS,yardPlacements,YS,YGEO,trainKmToX}=new Function(source+';return {Sim,MODEL,STATIONS,yardPlacements,YS,YGEO,trainKmToX};')();
let count=0;const check=(ok,msg)=>{assert.ok(ok,msg);count++;console.log('PASS',msg);};
const near=(a,b)=>Math.abs(a-b)<1e-7;
function safe(state) {
  assert.ok(state.rail.blocks.every(b=>b.occupied.length<=1),'实际闭塞区段被重复占用');
  for(const fields of [state.rail.platforms,state.rail.mainOccupancy]) assert.ok(fields.every(p=>p[1].length<=1 && p[2].length<=1),'站内同股道重叠');
}
function closeTimetable(sim) {
  const svc=sim.byId.S002;svc.depAbs-=720;svc.endAbs-=720;
  for(const e of svc.ev){e.arr-=720;e.dep-=720;}sim.invalidateDispatch();
}
const tracking=new Sim();closeTimetable(tracking);
const pair=tracking.buildState(21300),lead=pair.svcState.S001,follow=pair.svcState.S002;
check(near(follow.events[1].dep-lead.events[1].dep,180),'实测两列车以180秒追踪进入中春路—景洪路');
check(lead.seg.kind==='run' && follow.seg.kind==='run' && lead.seg.j===1 && follow.seg.j===1 && lead.seg.speed===160 && follow.seg.speed===160,'前车未到下一站时，后车已在同一站间以160跟进');safe(pair);
const approach=new Sim();approach.jump(27000);approach.setSectionLimit(0,0,'up');const nearStation=approach.buildState(28171);
check(nearStation.svcState.N072.seg.kind==='run' && near(nearStation.svcState.N072.seg.km,STATIONS[1].km+.320) && nearStation.svcState.N072.seg.speed===0,'N072到中春路站外320米待避，不再被扣在景洪路');
check(nearStation.kpi.activeHolds.some(h=>h.svc==='N072' && h.cause==='N071') && nearStation.rail.signals.some(s=>s.si===1 && s.dir==='up' && s.kind==='entry' && s.aspect==='R'),'站外待避原因、统计与进站红灯同步');safe(nearStation);
check(yardPlacements(nearStation,nearStation.t).find(p=>p.id==='N072').x>YGEO.cx[1]+YS[1].halfW+12,'压缩配线中N072车头停在进站信号外侧');
for(const dir of ['up','down']) for(let si=dir==='down'?1:0;si<(dir==='down'?7:6);si++) {
  const sign=dir==='down'?1:-1,previous=STATIONS[si-sign].km,target=STATIONS[si].km;
  let last=trainKmToX(previous,si,dir);
  for(let k=1;k<=1000;k++) {const x=trainKmToX(previous+(target-previous)*k/1000,si,dir);assert.ok(sign*(x-last)>=-1e-7,'接近信号时画面不能倒退');last=x;}
}
check(true,'上下行六区间的近站示意映射均连续前进');
for(const [id,next,dir] of [['S001','S002','down'],['N067','N068','up']]) for(const si of [2,4]) {
  const sim=new Sim(),base=sim.buildState(sim.time).svcState[id],at=base.events.find(e=>e.si===si).arr+10;
  sim.jump(at);check(sim.setTrainControl(id,'hold'),'可在'+STATIONS[si].name+'扣停'+id);
  const held=sim.buildState(at).svcState[id];
  check(held.seg.kind==='dwell' && held.seg.action==='调度扣车' && held.events[held.seg.j].dep===Infinity,'扣车持续停在到发线，等待解除');
  check(!sim.canSkipStop(id,si),'被扣列车不能取消本站停留绕开扣车');
  check(sim.setSkipStop(next,si),'后车'+next+'允许在扣车站下达越行指令');
  const pass=sim.buildState(at).svcState[next].events.find(e=>e.si===si),passing=sim.buildState(pass.arr+.1),lane=dir==='down'?1:2;
  check(passing.rail.platforms[si][lane].includes(id) && passing.rail.mainOccupancy[si][lane].includes(next) && passing.svcState[next].seg.speed>0 && passing.svcState[next].seg.doorsClosed,'同站前车在侧线扣停，后车在正线越行，不侵入到发线');safe(passing);
  sim.jump(pass.arr+30);const before=sim.buildState(sim.time).svcState[id];
  check(sim.setTrainControl(id,'hold',false),'解除'+id+'扣车');const released=sim.buildState(sim.time).svcState[id];
  check(near(before.seg.km,released.seg.km) && released.seg.speed===0 && !released.seg.action.includes('扣车') && Number.isFinite(released.events[released.seg.j].dep),'解除扣车保留原位置，等待门闭及前车区段释放');
  safe(sim.buildState(released.events[released.seg.j].dep+5));
}
const brake=new Sim();closeTimetable(brake);brake.jump(21120);const original=brake.buildState(brake.time).svcState.S001;
check(brake.setTrainControl('S001','brake'),'运行中可下达紧急制动');const instant=brake.buildState(brake.time).svcState.S001;
check(near(original.seg.km,instant.seg.km) && near(original.seg.speed,instant.seg.speed),'紧急制动瞬间保留实际位置速度');
const slowing=brake.buildState(brake.time+10).svcState.S001,stopped=brake.buildState(brake.time+100).svcState.S001;
check(near(slowing.seg.speed,original.seg.speed-MODEL.EMERGENCY_BRAKE*10*3.6) && stopped.seg.speed===0 && stopped.seg.action.includes('紧急停车'),'紧急制动按1.2米每二次方秒减速并停稳');
check(near((stopped.seg.km-original.seg.km)*1000,(original.seg.speed/3.6)**2/(2*MODEL.EMERGENCY_BRAKE)),'停车位置遵循实际制动距离');
for(let t=brake.time;t<brake.time+900;t+=5) safe(brake.buildState(t));
check(true,'3分钟追踪的后车制动待避，前车紧急停车后无闭塞或站台重叠');
brake.jump(brake.time+900);const waiting=brake.buildState(brake.time).svcState.S001;
check(brake.setTrainControl('S001','brake',false),'可解除紧急制动');const restored=brake.buildState(brake.time).svcState.S001;
check(near(restored.seg.km,waiting.seg.km) && restored.seg.speed===0,'解除紧急制动从真实停车点恢复');
const restarting=brake.buildState(brake.time+2).svcState.S001;
check(restarting.seg.speed>0 && restarting.seg.speed<=MODEL.ACCEL*2*3.6+.001,'解除制动后逐步加速，不跳位置或速度');
check(brake.buildState(21119).svcState.S001.seg.speed>150,'控制指令不改写制动前历史');
check(brake.buildState(brake.time).events.filter(e=>e.kind==='control').length===2,'制动及解除均记录到日志');
brake.reset();check(!Object.keys(brake.trainAt(brake.time)).length,'复位清除扣车和制动指令');
check(!brake.setTrainControl('bad','hold') && !brake.setTrainControl('S001','bad') && !brake.setTrainControl('S001','brake'),'非法车次、指令及未始发紧急制动被拒绝');
const pending=new Sim();pending.jump(21120);check(pending.setTrainControl('S001','hold'),'运行中扣车作用于下一正常停站');
check(pending.buildState(pending.time).svcState.S001.seg.speed===160 && pending.trainAt(pending.time).S001.hold.si===2,'扣车不代替区间紧急制动，列车先运行到景洪路');
const configured=new Sim();configured.setTrainControl('S001','hold');configured.setSectionLimit(0,120,'down');configured.setSkipStop('S002',2);
check(configured.trainAt(configured.time).S001.hold.si===0 && configured.buildState(21000).svcState.S001.seg.action==='调度扣车','开台前设置限速或越站不会清除已有扣车指令');
check(Object.values(configured.buildState(21000).svcState).every(st=>!Number.isNaN(st.readyAt) && !Number.isNaN(st.endAct)),'长时间扣停及后续交路不会产生无效时间或凭空列车');
console.log(count+' tracking/control checks passed.');
