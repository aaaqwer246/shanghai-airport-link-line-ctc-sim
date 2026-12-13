'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const source=['data.js','engine.js'].map(f=>fs.readFileSync(path.join(__dirname,'..','src',f),'utf8')).join('\n');
const {Sim,MODEL,STATIONS,serviceLane}=new Function(source+';return {Sim,MODEL,STATIONS,serviceLane};')();
let count=0;const check=(ok,msg)=>{assert.ok(ok,msg);count++;console.log('PASS',msg);};
function exclusive(state,label){
  const rows=new Map();
  const add=(key,st,from,to)=>{if(!Number.isFinite(from)||to<=from)return;const row=rows.get(key)||[];row.push({id:st.svc.id,owner:st.svc.set,from,to});rows.set(key,row);};
  for(const st of Object.values(state.svcState)) {
    st.yardTimes.forEach((r,j)=>{const e=st.events[j];add(`${e.skipped&&[2,4].includes(e.si)?'M':'P'}/${e.si}/${serviceLane(st.svc,e.si)}`,st,r.lockFrom,r.to);});
    for(const r of st.crossingTimes) for(const lane of r.lanes) add(`T/${r.si}/${lane}`,st,r.from,r.to);
    for(const [id,r] of Object.entries(st.trackTimes)) add('R/'+id,st,r.from,r.to);
  }
  for(const [key,row] of rows) for(let i=0;i<row.length;i++) for(let k=i+1;k<row.length;k++) {
    const a=row[i],b=row[k];if(a.owner===b.owner)continue;
    assert.ok(a.from>=b.to-.001||b.from>=a.to-.001,`${label}: ${key} ${JSON.stringify([a,b])}`);
  }
  check(true,label+'：股道、闭塞和跨线咽喉的锁闭区间无重叠');
}
const sim=new Sim(),plan=sim.buildState(sim.time);exclusive(plan,'默认全日计划');
const target=plan.svcState.S001,lock=target.yardTimes[1];
const early=sim.buildState(lock.lockFrom+.1),train=early.svcState.S001;
check(STATIONS[1].km-train.seg.km>1.6&&STATIONS[1].km-train.seg.km<=2.4,'2.4公里范围内提前接车，早于原1.6公里');
check(early.rail.signals.some(s=>s.si===1&&s.kind==='entry'&&s.dir==='down'&&s.aspect!=='R'),'提前接车信号与已锁定股道一致');
check(!sim.canSkipStop('S001',1,early.t),'进路锁闭后不能更改接车径路');
sim.jump(early.t);sim.setTrainControl('S001','brake',true);
let stopped=sim.buildState(sim.time);
check(stopped.svcState.S001.yardTimes[1].lockFrom===lock.lockFrom,'接车放行后紧急制动仍保留原锁闭起点');
exclusive(stopped,'接车锁闭后紧急制动');
sim.jump(early.t+60);sim.setTrainControl('S001','brake',false);exclusive(sim.buildState(sim.time),'解除制动后继续运行');
const depart=new Sim();depart.jump(depart.byId.S001.depAbs-2);
const before=depart.buildState(depart.time),cross=before.svcState.S001.crossingTimes.find(r=>r.si===0);
check(before.rail.signals.some(s=>s.si===0&&s.kind==='exit'&&s.dir==='down'&&s.aspect==='G'),'测试时出站信号已放行');
depart.setTrainControl('S001','hold',true);const held=depart.buildState(depart.time);
check(held.svcState.S001.crossingTimes.find(r=>r.si===0).from===cross.from,'出站放行后扣车仍保留跨线进路所有权');
check(held.rail.routes.some(r=>r.svcId==='S001'&&r.si===0&&r.kind==='exit'&&r.locked),'放行后扣车仍保留白色锁闭光带');
exclusive(held,'放行后扣车');
check(before.rail.blocks.filter(b=>b.reservedBy.includes('S001')).length>=4,'出站放行即锁定前方制动防护范围的闭塞区段');
for(const dt of [-.1,.1]) {
  const at=new Sim().buildState(cross.to+dt),active=at.svcState.S001.crossingTimes.find(r=>r.si===0);
  check((active.from<=at.t&&at.t<active.to)===(dt<0),'跨线进路按200.5米车尾出清释放 '+dt);
}
for(const id of ['S001','N067']) {
  const skip=new Sim();for(const si of [1,2,3,4,5]) skip.setSkipStop(id,si);
  exclusive(skip.buildState(skip.time),id+'连续越站');
}
const slow=new Sim();slow.setSectionLimit(0,10,'up');exclusive(slow.buildState(slow.time),'虹桥低速积压');
console.log(count+' route-lock checks passed.');
