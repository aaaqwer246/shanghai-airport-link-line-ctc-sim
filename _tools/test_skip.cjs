'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=['data.js','engine.js','yard.js'].map(f=>fs.readFileSync(path.join(__dirname,'..','src',f),'utf8')).join('\n');
const {Sim,CFG,STATIONS,YGEO,pathYAt,yardPlacements}=new Function(source+';return {Sim,CFG,STATIONS,YGEO,pathYAt,yardPlacements};')();
let passed=0;const check=(ok,name)=>{assert.ok(ok,name);passed++;console.log('PASS',name);};
for(const [id,dir] of [['S001','down'],['N067','up']]) for(const si of [2,4]) {
  const sim=new Sim();sim.time=CFG.DAY_START;
  const before=sim.buildState(sim.time).svcState[id];
  check(sim.setSkipStop(id,si),'允许对'+id+'车站'+si+'下达越站');
  const planned=sim.buildState(sim.time).svcState[id],ev=planned.events.find(e=>e.si===si);
  check(ev.skipped && ev.arr===ev.dep && ev.arr<before.events.find(e=>e.si===si).arr,'越站不安排停站，连续运行时间生效');
  for(const dt of [-2,0,2]) {
    const state=sim.buildState(ev.arr+dt),st=state.svcState[id],p=yardPlacements(state,state.t).find(p=>p.id===id);
    assert.equal(st.seg.kind,'run');assert.equal(st.seg.speed,160);assert.equal(p.y,dir==='down'?-9:9);
    assert.ok(state.rail.mainOccupancy[si][dir==='down'?1:2].includes(id));
    assert.ok(!state.rail.platforms[si][dir==='down'?1:2].includes(id));
  }
  check(true,'不贴站台的内侧越行正线可持续160通过，不套用侧向45或站台80，占用不落入到发线');
  const state=sim.buildState(ev.arr-10);
  check(state.rail.routes.some(r=>r.si===si && r.skipStops.includes(si)) && state.rail.signals.some(s=>s.si===si && s.kind==='exit' && s.bypass && s.aspect==='G'),'越站进路和直股出站信号同步');
  check(sim.buildState(ev.arr+1).events.some(e=>e.kind==='pass' && e.svc===id && e.t===ev.arr),'日志记录通过，避免虚构到站乘降');
  check(!sim.setSkipStop(id,si,false,ev.arr),'已进站后不能撤销越站改变径路');
  check(!sim.buildState(CFG.DAY_START).svcState[id==='S001'?'S002':'N068'].skipStops.length,'指令只作用于指定车次');
  for(let x=-80;x<=80;x+=5) assert.equal(pathYAt(YGEO.cx[si]+x,dir,1,si,si,[si]),dir==='down'?-9:9);
}
const sim=new Sim();sim.time=5*3600+55*60;
const original=sim.buildState(sim.time).svcState.S001;
check(sim.setSkipStop('S001',2),'运行中可提前下达越站指令');
const changed=sim.buildState(sim.time).svcState.S001;
check(Math.abs(changed.seg.km-original.seg.km)<1e-7 && changed.seg.speed===original.seg.speed,'指令下达瞬间不跳位置、不跳速度');
check(sim.setSkipStop('S001',2,false),'接近道岔前可撤销未来指令');
check(!sim.setSkipStop('S001',0) && !sim.setSkipStop('S001',6) && !sim.setSkipStop('S001',-1) && !sim.setSkipStop('S001',7) && !sim.setSkipStop('S001',1.5) && !sim.setSkipStop('X999',2),'不跳过始发终到，拒绝无效车站及车次');
const event=sim.buildState(sim.time).svcState.S001.events[2];
check(!sim.setSkipStop('S001',2,true,event.arr-5),'已进入近站范围不临时改道');
sim.time=CFG.DAY_START;sim.setSkipStop('S001',2);sim.setSectionLimit(1,0,'down');
check(sim.buildState(6*3600).svcState.S001.seg.speed===0,'越站指令不能绕过0限速封锁');
sim.reset();check(Object.keys(sim.skipOrders).length===0,'复位清除车次越站指令');
for(const id of ['S001','S002','N067','N068']) for(const si of [1,3,5]) {
  const sim=new Sim(),svc=sim.byId[id],dir=svc.dir,lane=dir==='down'?1:2;
  check(sim.setSkipStop(id,si),'允许'+id+'在'+STATIONS[si].short+'沿正线越站');
  const ev=sim.buildState(sim.time).svcState[id].events.find(e=>e.si===si);
  const cap=80; // 度假区站台位置为直股；侧向45只作用于浦东侧渡线。
  for(const dt of [-2,0,2]) {
    const state=sim.buildState(ev.arr+dt),st=state.svcState[id];
    assert.equal(st.seg.kind,'run');assert.ok(st.seg.doorsClosed && st.seg.speed>0 && st.seg.speed<=cap+1e-7);
    assert.ok(state.rail.platforms[si][lane].includes(id));
    assert.ok(!state.rail.mainOccupancy[si][lane].includes(id));
    const p=yardPlacements(state,state.t).find(p=>p.id===id);
    assert.equal(p.y,dir==='down'?-9:9);
  }
  check(true,'贴站台越站不停靠不开门，限速'+cap+'，占用实际站台股道');
  const state=sim.buildState(ev.arr-10);
  check(state.rail.signals.some(s=>s.si===si && s.dir===dir && s.kind==='exit' && !s.bypass && s.aspect==='G'),'贴站台通过进路提前开放出站信号');
  check(sim.setSkipStop(id,si,false,CFG.DAY_START),'新增中间站指令可在接近前撤销');
}
for(const id of ['S001','N067']) {
  const sim=new Sim();
  for(const si of [1,2,3,4,5]) assert.ok(sim.setSkipStop(id,si));
  const st=sim.buildState(sim.time).svcState[id];
  for(const ev of st.events.slice(1,-1)) {
    assert.ok(ev.skipped && ev.dep>=ev.arr);
    const state=sim.buildState(ev.dep+.1);
    assert.ok(state.svcState[id].seg.doorsClosed);
    assert.ok(state.events.some(e=>e.kind==='pass' && e.svc===id && e.t===ev.dep));
    assert.ok(!state.events.some(e=>['arrival','depart'].includes(e.kind) && e.svc===id && e.t===ev.dep));
  }
  check(!st.events[0].skipped && !st.events[6].skipped && sim.buildState(st.endAct+.1).svcState[id].phase==='done','上下行可以连续越过全部中间站，始发终到保留');
}
console.log(passed+' skip-stop checks passed.');
