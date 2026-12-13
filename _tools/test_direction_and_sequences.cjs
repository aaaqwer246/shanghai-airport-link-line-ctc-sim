'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {Sim,MODEL}=new Function(['data.js','engine.js'].map(f=>fs.readFileSync(path.join(__dirname,'..','src',f),'utf8')).join('\n')+';return {Sim,MODEL}')();
let n=0;const check=(ok,msg)=>{assert.ok(ok,msg);n++;console.log('PASS',msg);};
for(const id of ['S001','S002','N067','N068']){
 const sim=new Sim(),plan=sim.buildState(sim.time).svcState[id],j=plan.svc.dir==='down'?5:0;
 const time=(plan.events[j].dep+plan.events[j+1].arr)/2,st=sim.buildState(time);
 const occupied=st.rail.blocks.find(b=>b.si===5&&b.occupied.includes(id));assert.ok(occupied);
 const track=st.rail.blocks.filter(b=>b.si===5&&b.lane===occupied.lane);
 check(track.every(b=>b.direction===plan.svc.dir),id+'双向股道全段箭头跟随实际方向');
 const red=track.filter(b=>b.occupied.length),sign=plan.svc.dir==='down'?1:-1;
 const rear=red.reduce((a,b)=>sign*(a.index-b.index)<0?a:b);
 const approach=track.find(b=>b.index===rear.index-sign);
 check(approach && !approach.occupied.length && approach.aspects[plan.svc.dir]==='Y',id+'按行驶方向检查前方占用，后方接近区显示黄灯');
}
const idle=new Sim().buildState(5.5*3600);
check(idle.rail.blocks.filter(b=>b.si===5).every(b=>b.direction===null),'尚未建立方向的双向区段不画固定方向三角');
const sim=new Sim(),history=[];
function change(t,fn){
 sim.jump(t);const before=sim.buildState(t);assert.ok(fn());const after=sim.buildState(t);
 for(const [id,st] of Object.entries(before.svcState)){
  const v=after.svcState[id];
  if(st.seg&&v.seg)assert.ok(Math.abs(st.seg.km-v.seg.km)<1e-6&&Math.abs(st.seg.speed-v.seg.speed)<1e-5,'组合命令使'+id+'位置或速度突变');
 }
 check(true,'组合命令时刻'+t+'所有列车位置速度连续');
 history.push({t,rows:Object.fromEntries(Object.entries(after.svcState).map(([id,s])=>[id,[s.seg?.km,s.seg?.speed,s.phase]]))});
}
change(21120,()=>sim.setTrainControl('S001','brake'));
change(21120,()=>sim.setTrainControl('S001','hold'));
change(21121,()=>sim.setSectionLimit(1,80,'down'));
change(21220,()=>sim.setTrainControl('S001','brake',false));
change(21220,()=>sim.setSectionLimit(1,160,'down'));
change(21600,()=>sim.setTrainControl('S001','hold',false));
change(21700,()=>sim.setSectionLimit(2,0,'up'));
change(21800,()=>sim.setSectionLimit(2,160,'up'));
change(21800,()=>sim.setTrainControl('S002','brake'));
change(21900,()=>sim.setTrainControl('S002','brake',false));
for(const {t,rows} of history.slice().reverse()){
 const replay=sim.buildState(t);
 for(const [id,expected] of Object.entries(rows))assert.deepEqual([replay.svcState[id].seg?.km,replay.svcState[id].seg?.speed,replay.svcState[id].phase],expected,'后续命令不能改写过去');
}
check(true,'组合操作后逆序回放保留原位置速度与运行阶段');
for(let t=21120;t<22500;t+=10)assert.ok(sim.buildState(t).rail.blocks.every(b=>b.occupied.length<=1),'组合操作后无实际区段重叠');
check(true,'组合操作后每10秒检查实际闭塞不重叠');
console.log(n+' direction/sequence checks passed.');
