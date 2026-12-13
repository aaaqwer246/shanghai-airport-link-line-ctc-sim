'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const source=['data.js','engine.js'].map(f=>fs.readFileSync(path.join(__dirname,'..','src',f),'utf8')).join('\n');
const {Sim,CFG,MODEL,STATIONS,serviceLane,RAIL_BLOCKS,motionTimeAtDistance}=new Function(source+';return {Sim,CFG,MODEL,STATIONS,serviceLane,RAIL_BLOCKS,motionTimeAtDistance};')();
let count=0;const check=(ok,msg)=>{assert.ok(ok,msg);count++;console.log('PASS',msg);};
function assertExclusive(sim,name) {
  const state=sim.buildState(sim.time),bookings=[],tracking=new Map(),blocks=new Map();
  for(const st of Object.values(state.svcState)) for(let j=0;j<6;j++) {
    const a=st.events[j],b=st.events[j+1],si=Math.min(a.si,b.si),lane=si===5?serviceLane(st.svc,6):st.svc.dir==='down'?1:2;
    if(Number.isFinite(a.dep)) {
      bookings.push({id:st.svc.id,dir:st.svc.dir,key:si+'/'+lane,from:a.dep,to:b.arr});
      const key=si+'/'+lane+'/'+st.svc.dir,row=tracking.get(key)||[];row.push(a.dep);tracking.set(key,row);
      const sign=st.svc.dir==='down'?1:-1,leg=st.legs[j],origin=STATIONS[a.si].km-sign*leg.d0/1000;
      for(const block of RAIL_BLOCKS.filter(block=>block.si===si && block.lane===lane)) {
        const from=leg.start+motionTimeAtDistance(leg.profile,sign*((sign>0?block.from:block.to)-origin)*1000);
        const to=leg.start+motionTimeAtDistance(leg.profile,sign*((sign>0?block.to:block.from)-origin)*1000+MODEL.TRAIN_LENGTH);
        const row=blocks.get(block.id)||[];if(Number.isFinite(from)) row.push({id:st.svc.id,from,to});blocks.set(block.id,row);
      }
    }
  }
  for(let i=0;i<bookings.length;i++) for(let k=i+1;k<bookings.length;k++) {
    const a=bookings[i],b=bookings[k];
    assert.ok(a.key!==b.key || a.dir===b.dir || a.from>=b.to-1e-6 || b.from>=a.to-1e-6,`${name}: ${a.id}/${b.id}同股道对向相遇${a.key}`);
  }
  for(const row of tracking.values()) {row.sort((a,b)=>a-b);for(let i=1;i<row.length;i++) assert.ok(row[i]-row[i-1]>=MODEL.MIN_HEADWAY-.001,name+'追踪小于180秒');}
  for(const [id,row] of blocks) {row.sort((a,b)=>a.from-b.from);for(let i=1;i<row.length;i++) assert.ok(row[i].from>=row[i-1].to-.001,`${name}: ${id}闭塞区段被${row[i-1].id}/${row[i].id}重叠占用`);}
  check(true,name+'全天满足180秒追踪、实际闭塞互斥及对向防护');
}
for(const dir of ['down','up']) for(let si=0;si<6;si++) {
  const sim=new Sim();sim.setSectionLimit(si,20,dir);assertExclusive(sim,dir+'区间'+si+'低速积压');
}
const baseline=new Sim();assertExclusive(baseline,'默认运行图');
for(const cap of [20,10]) {
  const sim=new Sim();sim.setSectionLimit(0,cap,'up');const state=sim.buildState(sim.time),arrival=state.svcState.N067,next=state.svcState.S006;
  check(arrival.endAct>arrival.svc.endAbs && next.turnMinimum===300,'虹桥晚点到达启用5分钟最短折返');
  check(next.depAct>=arrival.endAct+300 && next.depAct<arrival.endAct+1200,'压缩实际虹桥折返时间，保留5分钟作业下限');
  check(next.depAct>=next.svc.depAbs,'追点折返不提前图定发车');
  if(cap===20) check(next.depAct===next.svc.depAbs,'晚点在虹桥折返余量内追回，返程恢复图定');
  assertExclusive(sim,'虹桥折返压缩');
}
const slow=new Sim(),following=slow.byId.S002;
// 500米闭塞已能在原15分钟间隔内出清；用3分钟图定追踪检验真正的阻挡。
following.depAbs-=720;following.endAbs-=720;
for(const e of following.ev){e.arr-=720;e.dep-=720;}
slow.invalidateDispatch();slow.setSectionLimit(1,10,'down');const plan=slow.buildState(slow.time),a=plan.svcState.S001,b=plan.svcState.S002;
check(b.events[1].dep>b.svc.ev[1].dep && b.events[1].dep<a.events[2].arr,'3分钟追踪遇低速占用时延后进入，前车到站前可跟进');
const t=b.events[1].arr+10,state=slow.buildState(t),waiting=state.svcState.S002;
check(waiting.seg.kind==='dwell' && waiting.seg.speed===0 && waiting.seg.action==='区间待避','被占用区间前后车真实停车等待');
check(state.rail.signals.find(s=>s.si===1 && s.dir==='down' && s.kind==='exit').aspect==='R','近端闭塞区段有车时出站信号关闭');
const released=slow.buildState(b.events[1].dep+2).svcState.S002;
check(released.seg.kind==='run' && released.seg.speed>0 && released.seg.speed<10,'前车出清后后车从停车点加速进入');
for(let time=5.5*3600;time<=7*3600;time+=15) {
  const st=slow.buildState(time);
  assert.ok(st.rail.blocks.every(block=>block.occupied.length<=1),'实际轨道区段重叠占用');
  assert.ok(st.rail.platforms.every(p=>p[1].length<=1 && p[2].length<=1),'实际站台重叠占用');
}
check(true,'低速积压时实际区段及站台扫描无重叠');
const skips=new Sim();for(const si of [1,2,3,4,5]) skips.setSkipStop('S001',si);
const skipPlan=skips.buildState(skips.time),pass=skipPlan.svcState.S001.events[5];
check(pass.skipped && pass.dep>=skipPlan.svcState.N067.events[1].arr+MODEL.BLOCK_RELEASE,'连续越站也等候同股道对向列车出清');
// 接车、发车分开：出站冲突时先接入空闲站台，越站车关闭车门等候。
const red=skips.buildState(pass.arr+1);
check(red.svcState.S001.seg.kind==='dwell' && red.svcState.S001.seg.doorsClosed && red.svcState.S001.seg.speed===0,'越站列车在站内遇出站红灯停车，保持车门关闭');
assertExclusive(skips,'连续越站与对向列车');
const live=new Sim();live.jump(5*3600+52*60);live.setSectionLimit(1,0,'down');live.jump(6*3600+2*60);live.setSectionLimit(1,160,'down');
assertExclusive(live,'实时封锁后解除');
console.log(count+' occupancy/turnback checks passed.');
