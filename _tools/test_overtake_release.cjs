'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {Sim,MODEL}=new Function(['data.js','engine.js'].map(f=>fs.readFileSync(path.join(__dirname,'..','src',f),'utf8')).join('\n')+';return {Sim,MODEL}')();
let count=0;
for(const [held,pass] of [['S001','S002'],['N067','N068']]) for(const si of [2,4]) for(const offset of [-30,-5,0,2,10]) {
  const sim=new Sim(),base=sim.buildState(sim.time);
  sim.jump(base.svcState[held].events.find(e=>e.si===si).arr+10);
  assert.ok(sim.setTrainControl(held,'hold'));assert.ok(sim.setSkipStop(pass,si));
  const passing=sim.buildState(sim.time).svcState[pass],event=passing.events.find(e=>e.si===si);
  sim.jump(event.arr+offset);
  const before=sim.buildState(sim.time),old=before.svcState[pass].seg;
  assert.equal(old.speed,160);
  assert.ok(sim.setTrainControl(held,'hold',false));
  const after=sim.buildState(sim.time),now=after.svcState[pass].seg;
  assert.ok(Math.abs(old.speed-now.speed)<1e-7 && Math.abs(old.km-now.km)<1e-7,'解除扣车不跳越行列车位置/速度');
  const departure=after.svcState[held].events.find(e=>e.si===si).dep;
  assert.ok(departure>=event.dep+MODEL.MIN_HEADWAY-.001,'侧线出站必须排在获准越行列车之后');
  assert.ok(after.rail.signals.some(s=>s.si===si&&s.dir===after.svcState[held].svc.dir&&s.kind==='exit'&&(s.bypass||s.aspect==='R')),'侧线出站信号保持红灯');
  for(let t=sim.time;t<=departure+10;t+=2) {
    const st=sim.buildState(t);
    assert.ok(st.rail.blocks.every(b=>b.occupied.length<=1),'无实际闭塞重叠');
    if(t<event.arr+10) assert.equal(st.svcState[pass].seg.speed,160,'越行经过站场继续160，无瞬间停车');
    if(t<departure) assert.equal(st.svcState[held].seg.speed,0,'未获准时侧线车不发车');
  }
  assert.equal(sim.buildState(sim.time-0.01).svcState[pass].seg.speed,160,'不改写指令前历史');
  console.log('PASS',held,pass,si,offset);count++;
}
console.log(count+' overtake release scenarios passed.');
