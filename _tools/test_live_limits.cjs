'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=['data.js','engine.js'].map(f=>fs.readFileSync(path.join(__dirname,'..','src',f),'utf8')).join('\n');
const {Sim,CFG,MODEL,STATIONS}=new Function(source+';return {Sim,CFG,MODEL,STATIONS};')();
let passed=0;const check=(ok,name)=>{assert.ok(ok,name);passed++;console.log('PASS',name);};
const near=(a,b)=>Math.abs(a-b)<1e-7;
for(const [id,dir,si,first] of [['S001','down',0,6*3600],['N067','up',5,6*3600+60]]) {
  const sim=new Sim();sim.setSectionLimit(si,0,dir);sim.jump(first);
  const held=sim.buildState(sim.time).svcState[id],oldTime=first-20,old=sim.buildState(oldTime).svcState[id];
  check(held.seg.kind==='dwell' && held.seg.speed===0 && held.delay>0,'0限速下'+id+'原地等候并累计晚点');
  check(sim.setSectionLimit(si,160,dir),'运营中解除'+dir+' 0限速');
  const now=sim.buildState(sim.time).svcState[id];
  check(near(now.seg.km,held.seg.km) && now.seg.speed===0 && now.events[0].dep>=first+MODEL.DOOR_CONFIRM && now.delay>=held.delay,'解除0限速瞬间保持原位置和晚点，安排门闭确认后发车');
  const after=sim.buildState(now.events[0].dep+2).svcState[id];
  check(after.seg.kind==='run' && after.seg.speed>0 && after.seg.speed<=MODEL.ACCEL*2*3.6+1e-7 && (dir==='down'?after.seg.km>now.seg.km:after.seg.km<now.seg.km),'解除封锁后逐步加速，沿原方向移动');
  const replay=sim.buildState(oldTime).svcState[id];
  check(replay.seg.km===old.seg.km && replay.seg.speed===old.seg.speed && replay.events[0].dep===old.events[0].dep,'恢复限速不改写解除之前的停车历史');
  const family=Object.values(sim.buildState(first+1).svcState).filter(st=>st.svc.set===now.svc.set).sort((a,b)=>a.svc.setSeq-b.svc.setSeq);
  for(let i=1;i<family.length;i++) assert.ok(family[i].readyAt>=family[i-1].endAct+family[i].turnMinimum);
  check(true,'实际晚点继续约束同车底后续车次');
}
for(const [id,dir] of [['S001','down'],['N067','up']]) {
  const sim=new Sim();sim.jump(id==='S001'?5*3600+52*60:6*3600+2*60);
  const before=sim.buildState(sim.time).svcState[id],si=Math.min(before.seg.si,before.seg.nextSi),at=sim.time;
  check(before.seg.kind==='run' && before.seg.speed>100,'区间内运行列车准备实时封锁');
  sim.setSectionLimit(si,0,dir);const instant=sim.buildState(at).svcState[id];
  check(near(instant.seg.km,before.seg.km) && near(instant.seg.speed,before.seg.speed),'下达0限速时不移动位置、不瞬间清零速度');
  const braking=sim.buildState(at+2).svcState[id],stopped=sim.buildState(at+120).svcState[id];
  check(near(before.seg.speed-braking.seg.speed,MODEL.BRAKE*2*3.6) && stopped.seg.speed===0 && stopped.seg.action.includes('限速停车'),'按制动减速度停稳后在区间内等候');
  const prefix=before.events.filter(e=>e.arr<=at).map(e=>[e.si,e.arr,e.dep<=at?e.dep:null]);
  sim.jump(at+600);sim.setSectionLimit(si,160,dir);const resumed=sim.buildState(sim.time).svcState[id];
  check(near(resumed.seg.km,stopped.seg.km) && resumed.seg.speed===0 && resumed.delay>0,'区间内解除封锁从真实停车点恢复，不跳到原图定位置');
  const accelerating=sim.buildState(sim.time+2).svcState[id];
  check(accelerating.seg.speed>0 && accelerating.seg.speed<=MODEL.ACCEL*2*3.6+1e-7,'区间内重新起步保留加速度上限');
  for(const [si,arr,dep] of prefix) {const e=resumed.events.find(e=>e.si===si);assert.equal(e.arr,arr);if(dep!==null) assert.equal(e.dep,dep);}
  check(true,'已经发生的到发记录保留');
  const past=sim.buildState(at-1).svcState[id];
  check(past.seg.speed>100,'回放封锁前仍显示当时运行速度');
}
const sim=new Sim();sim.jump(7.5*3600);
const before=sim.buildState(sim.time).svcState.N071;
sim.setSectionLimit(1,80,'up');const instant=sim.buildState(sim.time).svcState.N071;
check(near(before.seg.km,instant.seg.km) && near(before.seg.speed,instant.seg.speed),'160降80保持初始位置和速度');
check(sim.buildState(sim.time+30).svcState.N071.seg.speed<=80+1e-7,'实时降限速后制动至80');
sim.jump(sim.time+35);const slow=sim.buildState(sim.time).svcState.N071;
sim.setSectionLimit(1,160,'up');const lifted=sim.buildState(sim.time).svcState.N071;
check(near(slow.seg.km,lifted.seg.km) && near(slow.seg.speed,lifted.seg.speed),'80升160不瞬移、不瞬间切到巡航速度');
check(sim.buildState(sim.time+2).svcState.N071.seg.speed<=slow.seg.speed+MODEL.ACCEL*2*3.6+1e-7,'提速按牵引能力继续加速');
sim.jump(7.5*3600+10);sim.setSectionLimit(1,100,'up');
check(sim.limitHistory.every(order=>order.at<=sim.time),'回放中修改限速建立新分支，不继续套用原未来指令');
sim.reset();check(sim.limitHistory.length===0 && sim.sectionLimits.up[1]===100,'复位清除运行历史并保留当前所选限速');
for(const id of ['S001','N067']) for(let j=0;j<6;j++) {
  const s=new Sim(),baseline=s.buildState(CFG.DAY_START).svcState[id],a=baseline.events[j],b=baseline.events[j+1],dir=baseline.svc.dir,si=Math.min(a.si,b.si);
  s.jump((a.dep+b.arr)/2);const first=s.buildState(s.time).svcState[id];
  s.setSectionLimit(si,0,dir);const closed=s.buildState(s.time).svcState[id];
  check(near(closed.seg.km,first.seg.km) && near(closed.seg.speed,first.seg.speed),id+'区间'+si+'实时封锁位置、速度连续');
  s.jump(s.time+180);const stopped=s.buildState(s.time).svcState[id];s.setSectionLimit(si,160,dir);
  const restored=s.buildState(s.time).svcState[id];
  check(stopped.seg.speed===0 && near(restored.seg.km,stopped.seg.km) && restored.seg.speed===0,id+'区间'+si+'解除0限速后从停车点重新起步');
}
for(const [id,t,behind] of [['S001',5*3600+55*60,0],['N067',6*3600+8*60,5]]) {
  const s=new Sim();for(const si of [1,2,3,4,5]) s.setSkipStop(id,si);
  s.jump(t);const before=s.buildState(t).svcState[id];s.setSectionLimit(behind,0,before.svc.dir);
  const after=s.buildState(t).svcState[id];
  check(near(before.seg.km,after.seg.km) && near(before.seg.speed,after.seg.speed) && !after.seg.action.includes('限速'),id+'连续越站后不受已通过区间新封锁影响');
  for(let j=0;j<7;j++) if(before.events[j].arr<=t) assert.equal(after.events[j].arr,before.events[j].arr);
  check(true,'限速切换保留连续越站已发生的通过记录');
}
for(const [id,dir,section] of [['S001','down',3],['N067','up',2]]) {
  const sim = new Sim();
  for(const si of [1,2,3,4,5]) assert.ok(sim.setSkipStop(id,si));
  const plan = sim.buildState(CFG.DAY_START).svcState[id];
  const at = plan.depAct + 60;
  const entrance = dir === 'down' ? section : section + 1;
  const km = STATIONS[entrance].km;
  const j = plan.events.findIndex(e => e.si === entrance);
  const before = sim.buildState(at).svcState[id];
  sim.jump(at);
  assert.ok(sim.setSectionLimit(section,0,dir));
  const immediate = sim.buildState(at).svcState[id];
  assert.ok(near(immediate.seg.km,before.seg.km) && near(immediate.seg.speed,before.seg.speed));
  assert.ok(Number.isFinite(immediate.events[j].arr));
  const heldTime = immediate.events[j].arr + 90;
  const held = sim.buildState(heldTime).svcState[id];
  assert.equal(held.seg.km,km);
  assert.equal(held.seg.action,'限速停车');
  assert.equal(held.seg.speed,0);
  assert.ok(held.seg.doorsClosed && held.events[j].skipped && held.events[j].dep === Infinity);
  assert.ok(sim.buildState(heldTime).rail.signals.some(s=>s.si===entrance && s.dir===dir && s.kind==='exit' && s.aspect==='R'));
  sim.jump(heldTime);
  assert.ok(sim.setSectionLimit(section,160,dir));
  const resumed = sim.buildState(heldTime).svcState[id];
  assert.ok(near(resumed.seg.km,km) && resumed.seg.speed === 0 && resumed.seg.doorsClosed);
  const moving = sim.buildState(resumed.events[j].dep + 2).svcState[id];
  assert.ok((dir === 'down' ? moving.seg.km > km : moving.seg.km < km) && moving.seg.speed > 0);
  const replay = sim.buildState(heldTime - 1).svcState[id];
  assert.ok(near(replay.seg.km,km) && replay.seg.speed === 0 && replay.events[j].dep === Infinity);
  check(true,id+'连续越站遇远端封锁，在入口闭门停车，双向解除与回放位置连续');
}
console.log(passed+' live-limit checks passed.');
