/* 米制长度与动力学边界校验；Node.js，无浏览器依赖。 */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const source=['data.js','engine.js','yard.js'].map(f=>fs.readFileSync(path.join(__dirname,'..','src',f),'utf8')).join('\n');
const {MODEL,STATIONS,RAIL_BLOCKS,YS,YGEO,stationOffsetX,kmToX,Sim,railTelemetry,motionProfile,motionAt,motionTimeAtDistance,trackingClearBlocks}=new Function(source+';return {MODEL,STATIONS,RAIL_BLOCKS,YS,YGEO,stationOffsetX,kmToX,Sim,railTelemetry,motionProfile,motionAt,motionTimeAtDistance,trackingClearBlocks};')();
let count=0;
const near=(a,b,eps=1e-7)=>assert.ok(Math.abs(a-b)<eps,`${a} != ${b}`);
const check=(ok,msg)=>{assert.ok(ok,msg);count++;console.log('PASS',msg);};
check(MODEL.BLOCK_LENGTH===500 && MODEL.PLATFORM_LENGTH===200 && MODEL.ARRIVAL_LENGTH===400,'区间500米、站台200米、到发线400米');
check(MODEL.TRAIN_LENGTH===200.5,'所有列车统一200.5米，不取整');
const expectedCounts=[10,29,9,24,12,29],expectedTails=[100,90,390,420,130,422];
for(let si=0;si<6;si++) {
  const lanes=[1,2].map(lane=>RAIL_BLOCKS.filter(b=>b.si===si && b.lane===lane));
  for(const blocks of lanes) {
    assert.equal(blocks.length,expectedCounts[si]);
    near(blocks[0].from,STATIONS[si].km+.3);near(blocks.at(-1).to,STATIONS[si+1].km-.3);
    blocks.forEach((b,i)=>{
      near((b.to-b.from)*1000,i===blocks.length-1?expectedTails[si]:500);
      if(i) near(b.from,blocks[i-1].to);
      near(b.from,lanes[0][i].from);near(b.to,lanes[0][i].to);
    });
  }
  check(true,STATIONS[si].name+'—'+STATIONS[si+1].name+'双向500米分格，末段'+expectedTails[si]+'米，无空洞或重叠');
}
for(let si=0;si<7;si++) {
  near(stationOffsetX(si,100)-stationOffsetX(si,-100),100);
  near(stationOffsetX(si,200)-stationOffsetX(si,-200),200);
  if(si>0 && si<6) for(const offset of [-200,-100,100,200]) near(kmToX(STATIONS[si].km+offset/1000)-YGEO.cx[si],offset*.5);
  check(true,YS[si].name+'站台与到发线长度比1:2，使用相同局部米制比例');
}
const sim=new Sim(),base=sim.buildState(21300);
for(const [id,sign] of [['S001',1],['N067',-1]]) {
  for(let si=0;si<7;si++) for(const [offset,expected] of [[-201,false],[-199,true],[400.4,true],[400.6,false]]) {
    const st={...base.svcState[id],phase:'run',seg:{...base.svcState[id].seg,kind:'run',km:STATIONS[si].km+sign*offset/1000}};
    const rail=railTelemetry({[id]:st},{},21300);
    assert.equal(rail.platforms[si][1].includes(id)||rail.platforms[si][2].includes(id),expected);
  }
  check(true,id+'按400米到发线及200.5米车尾判定占用和出清');
  const block=RAIL_BLOCKS.find(b=>b.si===1 && b.lane===(sign>0?1:2)),boundary=sign>0?block.to:block.from;
  for(const [distance,expected] of [[200.4,true],[200.6,false]]) {
    const st={...base.svcState[id],phase:'run',seg:{...base.svcState[id].seg,kind:'run',km:boundary+sign*distance/1000}};
    const rail=railTelemetry({[id]:st},{},21300);
    assert.equal(rail.blocks.find(b=>b.id===block.id).occupied.includes(id),expected);
  }
  check(true,id+'车头越界200.4米仍占用，200.6米出清，保留0.5米精度');
}
for(const [from,to] of [[1,2],[2,1],[3,4],[4,3]]) for(const limit of [10,80,160]) {
  const p=motionProfile(from,to,10000,limit);
  for(let i=0;i<=100;i++) {
    const d=p.distance*i/100,time=motionTimeAtDistance(p,d);
    near(motionAt(p,time).distance,d,1e-5);
  }
}
check(true,'500米区段预约使用的距离/时间换算在双向牵引、巡航和制动过程中一致');
const protectedDistance=(trackingClearBlocks()-1)*500;
check(protectedDistance>=MODEL.MAX_SPEED**2/(2*MODEL.BRAKE)+200.5+20,'160运行时闭塞接近防护距离覆盖制动距离、200.5米车长和停车余量');
console.log(count+' dimension checks passed.');
