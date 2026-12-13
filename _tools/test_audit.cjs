'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {Sim,CFG}=new Function(['data.js','engine.js'].map(f=>fs.readFileSync(path.join(__dirname,'..','src',f),'utf8')).join('\n')+';return {Sim,CFG}')();
let n=0;const check=(ok,message)=>{assert.ok(ok,message);n++;console.log('PASS',message);};
const sim=new Sim();
for(let t=CFG.DAY_START;t<CFG.DAY_END;t+=300) {
  const state=sim.buildState(t);
  assert.ok(state.rail.blocks.every(b=>b.occupied.length<=1),'全天采样无闭塞重叠');
  for(const si of [2,4])for(const dir of ['up','down']){
    const sig=state.rail.signals.filter(s=>s.si===si&&s.dir===dir&&s.kind==='exit');
    assert.equal(sig.length,2);assert.equal(new Set(sig.map(s=>s.bypass)).size,2);
    assert.ok(sig.filter(s=>s.aspect!=='R').length<=1,'两条汇入进路不得同时开放');
  }
}
check(true,'全天每5分钟采样：实际闭塞互斥，越行站正侧线信号独立且不同时放行');
for(const id of ['S001','N067'])for(const si of [2,4]){
  const s=new Sim();s.setSkipStop(id,si);const plan=s.buildState(s.time).svcState[id],j=plan.events.findIndex(e=>e.si===si);
  const at=plan.yardTimes[j].lockFrom+.1,state=s.buildState(at);
  const signals=state.rail.signals.filter(x=>x.si===si&&x.dir===plan.svc.dir&&x.kind==='exit');
  check(signals.some(x=>x.bypass&&x.aspect==='G')&&signals.some(x=>!x.bypass&&x.aspect==='R'),id+'车站'+si+'越行正线绿灯、侧线红灯同时存在');
  check(s.skipStopStatus(id,si,at).reason==='进路已锁闭',id+'车站'+si+'锁闭后说明禁止改径路的原因');
  check(s.skipStopStatus(id,si,plan.events[j].arr+.1).reason==='已到达或通过',id+'车站'+si+'到站后说明禁止操作的原因');
}
const history=new Sim();history.jump(22000);history.setTrainControl('S003','hold');const orders=history.limitHistory.slice();
history.jump(21000);
check(!history.setSectionLimit(0,120,'down')&&history.limitHistory.length===orders.length&&history.limitHistory[0]===orders[0],'回放中重复相同限速不截断未来命令');
check(history.trainAt(22000).S003.hold,'未来扣车仍可正常重放');
check(history.setSectionLimit(0,100,'down')&&!history.trainAt(22000).S003,'真正修改历史时才建立新分支');
const hold=new Sim();hold.jump(hold.buildState(hold.time).svcState.S001.events[2].arr+10);hold.setTrainControl('S001','hold');
check(hold.skipStopStatus('S001',2).reason==='本站已扣车','被扣车无法越站并显示原因');
const cached=new Sim();
let solves=0;
const solve=cached.solveDispatch;
cached.solveDispatch=function(...args){solves++;return solve.apply(this,args);};
const departure=cached.byId.S001.depAbs;
const first=cached.buildState(departure+30);
const next=cached.buildState(departure+31);
check(solves===1 && first.svcState.S001.events===next.svcState.S001.events &&
  first.svcState.S001.seg.km<next.svcState.S001.seg.km,'连续采样复用已求解计划，列车位置仍随时刻更新');
const snapshot=JSON.stringify(first);
cached.jump(departure+40);
assert.ok(cached.setSectionLimit(0,80,'down'));
const limited=cached.buildState(cached.time);
assert.equal(solves,2);
assert.equal(limited.sectionLimits.down[0],80);
assert.equal(cached.buildState(departure+30).sectionLimits.down[0],120);
assert.equal(cached.buildState(departure+40).sectionLimits.down[0],80);
check(JSON.stringify(first)===snapshot && solves===4,'跨越命令时刻的双向回放重建计划，旧帧保持原状态');
cached.jump(departure+300);
assert.ok(cached.injectDelay('S004',120,'测试'));
const delayed=cached.buildState(departure+300);
assert.ok(delayed.events.some(event=>event.kind==='delay' && event.svc==='S004'));
assert.ok(!cached.buildState(departure+299).events.some(event=>event.kind==='delay'));
cached.reset();
const reset=cached.buildState(cached.time);
check(!reset.events.some(event=>event.kind==='delay') && cached.limitHistory.length===0 &&
  reset.sectionLimits.down[0]===80,'延误指令按生效时刻处理，复位清除历史并继承当前限速');
console.log(n+' audit checks passed.');
