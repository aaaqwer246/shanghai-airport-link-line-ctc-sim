'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=['data.js','engine.js'].map(f=>fs.readFileSync(path.join(__dirname,'..','src',f),'utf8')).join('\n');
const {Sim,motionProfile,motionRoute,motionAt,motionTimeAtDistance,turnoutKmRange,platformKmRange,CFG,MODEL,STATIONS,fmtHM,fmtHMS,fmtOff}=new Function(source+';return {Sim,motionProfile,motionRoute,motionAt,motionTimeAtDistance,turnoutKmRange,platformKmRange,CFG,MODEL,STATIONS,fmtHM,fmtHMS,fmtOff};')();
let passed=0;
const check=(ok,name)=>{assert.ok(ok,name);passed++;console.log('PASS',name);};
for(let si=0;si<6;si++) for(const [a,b] of [[si,si+1],[si+1,si]]) {
  for(let limit=0;limit<=160;limit+=10) {
    const p=motionProfile(a,b,480,limit);
    if(limit===0) {assert.equal(p.duration,Infinity);assert.deepEqual(motionAt(p,300),{distance:0,speed:0,action:'限速停车',feasible:false});}
    else {
      assert.ok(Number.isFinite(p.duration));assert.ok(p.v.every(v=>Number.isFinite(v) && v*3.6<=limit+1e-7));
      assert.equal(motionAt(p,p.duration).distance,p.distance);
    }
  }
  check(true,`区间${si} ${a}→${b}全部17档限速有效`);
}
const sim=new Sim();
check(['up','down'].every(dir=>sim.sectionLimits[dir].length===6 && sim.sectionLimits[dir].every((v,i)=>v===(i===0?120:160))),'虹桥—中春路上下行默认120，其余区间默认160');
for(const id of ['S001','N067']) {
  const svc=sim.byId[id],from=svc.dir==='down'?0:1,to=svc.dir==='down'?1:0;
  const p=motionProfile(from,to,480,sim.sectionLimits[svc.dir],motionRoute(svc));
  check(p.v.every(v=>v*3.6<=120+1e-7) && Math.abs(Math.max(...p.v)*3.6-120)<1e-7,id+'虹桥—中春路运行曲线实际最高120');
}
for(const value of [-10,170,15,NaN,Infinity]) assert.equal(sim.setSectionLimit(0,value,'up'),false);
check(!sim.setSectionLimit(-1,80,'up') && !sim.setSectionLimit(6,80,'down'),'拒绝越界区间与非法限速');
const t=7.5*3600,original=sim.buildState(t);
sim.setSectionLimit(1,80,'up');
const reduced=sim.buildState(t);
check(reduced!==original,'修改限速后同一时刻的状态缓存失效');
check(reduced.svcState.N071.seg.speed<=80 && reduced.svcState.N071.events[5].arr>original.svcState.N071.events[5].arr,'上行限速实际影响虹桥方向列车');
sim.setSectionLimit(0,0,'down');
const closed=sim.buildState(t);
check(closed.svcState.S001.seg.kind==='dwell' && closed.svcState.S001.seg.km===0 && closed.svcState.S001.seg.speed===0 && closed.svcState.S001.seg.action==='限速停车','0限速时列车在前站等候');
check(closed.rail.signals.find(s=>s.si===0 && s.kind==='exit' && s.dir==='down').aspect==='R','0限速不开出站信号');
check(closed.svcState.N069.phase==='pre' && closed.sets[1].cur.id==='S001','前序被阻断时同车底后续车次不凭空发车');
check([fmtHM(Infinity),fmtHMS(Infinity),fmtOff(Infinity)].every(v=>v==='—'),'未确定的到发时间不显示NaN或Infinity');
for(const dir of ['up','down']) for(let si=0;si<6;si++) sim.setSectionLimit(si,10,dir);
const slow=sim.buildState(12*3600);
for(const st of Object.values(slow.svcState)) {
  if(st.seg) assert.ok(st.seg.speed<=10+1e-7);
  for(const e of st.events) assert.ok(!Number.isNaN(e.arr) && !Number.isNaN(e.dep));
}
const families={};
for(const st of Object.values(slow.svcState)) (families[st.svc.set]||=[]).push(st);
for(const family of Object.values(families)) {
  family.sort((a,b)=>a.svc.setSeq-b.svc.setSeq);
  for(let i=1;i<family.length;i++) assert.ok(family[i].readyAt>=family[i-1].endAct+family[i].turnMinimum);
}
check(true,'全线10限速仍遵守速度上限、停站时间及车底接续');
for(const dir of ['up','down']) for(let si=0;si<6;si++) sim.setSectionLimit(si,160,dir);
check(sim.buildState(t).svcState.N071.seg.speed===160,'开台前配置恢复160后恢复基础运行曲线');
check(reduced.svcState.S001.endAct===original.svcState.S001.endAct && sim.sectionLimits.down[1]===160,'上行配置不修改下行限速或首班下行运行');
const recovery=new Sim();recovery.setSectionLimit(1,80,'down');
const run=recovery.buildState(CFG.DAY_START).svcState.S001;
const initialLate=recovery.buildState(run.events[2].arr+1).svcState.S001.delay;
const laterLate=recovery.buildState(run.events[4].arr+1).svcState.S001.delay;
check(initialLate>180 && laterLate<initialLate && run.endAct-run.svc.endAbs<30,'晚点利用区间裕量及压缩停站逐步减少');
check(run.events.filter(e=>e.recoverySaved>0).every(e=>e.dep-e.arr>=MODEL.RECOVERY_DWELL),'压缩停站仍保留45秒下限');
check(recovery.buildState(run.events[2].dep+50).svcState.S001.seg.recovering,'晚点运行标记为追点');
const next=recovery.buildState(CFG.DAY_START).svcState.N069;
check(recovery.buildState(next.events[1].dep+1).svcState.N069.delay===0,'后续车次恢复图定后当前晚点归零');
for(const id of ['S001','S002','N067','N068']) {
  const svc=sim.byId[id],route=motionRoute(svc);
  for(let j=0;j<6;j++) {
    const from=svc.ev[j].si,to=svc.ev[j+1].si,p=motionProfile(from,to,480,160,route),sign=to>from?1:-1;
    for(let time=0;time<p.duration;time+=.25) {
      const m=motionAt(p,time),km=STATIONS[from].km+sign*m.distance/1000;
      if(route.turnouts.some(s=>{const [a,b]=turnoutKmRange(s,sign);return km>=a && km<=b;})) assert.ok(m.speed<=45+1e-7);
      if(route.platforms.some(s=>{const [a,b]=platformKmRange(s,sign);return km>=a && km<=b;})) assert.ok(m.speed<=80+1e-7);
    }
  }
}
check(true,'上下行交替股道的实际侧向径路不超45，贴站台径路不超80');
for(const [from,to] of [[2,4],[4,2]]) {
  const route={turnouts:[],platforms:[3]},p=motionProfile(from,to,1000,160,route);
  const offset=Math.abs(STATIONS[3].km-STATIONS[from].km)*1000;
  assert.equal(motionAt(p,motionTimeAtDistance(p,offset)).speed,80);
  const [a,b]=platformKmRange(3,to>from?1:-1);
  for(let km=a;km<=b;km+=.01) assert.ok(motionAt(p,motionTimeAtDistance(p,Math.abs(km-STATIONS[from].km)*1000)).speed<=80+1e-7);
  check(true,'直股贴三林南站台通过最高80，且提前制动');
  const unexposed=motionProfile(from,to,1000,160,{turnouts:[],platforms:[]});
  assert.equal(motionAt(unexposed,motionTimeAtDistance(unexposed,offset)).speed,160);
  check(true,'不贴站台的直股通过不误用45或80，相同区间按径路分别缓存');
  const lower=motionProfile(from,to,1000,60,route);
  assert.ok(Math.abs(motionAt(lower,motionTimeAtDistance(lower,offset)).speed-60)<1e-7);
  check(true,'区间60低于站台80时取60');
}
check(!motionRoute(sim.byId.S001,[2,4]).turnouts.includes(2) && !motionRoute(sim.byId.S001,[2,4]).platforms.includes(4),'景洪路与康桥东越站改走不贴站台的直股');
console.log(passed+' speed-limit checks passed.');
