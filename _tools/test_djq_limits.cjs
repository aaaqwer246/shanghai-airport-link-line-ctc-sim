'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const source=['data.js','engine.js','yard.js'].map(f=>fs.readFileSync(path.join(__dirname,'..','src',f),'utf8')).join('\n');
const {Sim,STATIONS,motionProfile,motionRoute,motionAt,motionTimeAtDistance,kmToX,laneYAt,serviceLane}=new Function(source+';return {Sim,STATIONS,motionProfile,motionRoute,motionAt,motionTimeAtDistance,kmToX,laneYAt,serviceLane};')();
let count=0;const check=(ok,msg)=>{assert.ok(ok,msg);count++;console.log('PASS',msg);};
const sim=new Sim(),km=STATIONS[5].km;
function speedAt(id,from,to,where,limit=160,skip=[]) {
  const svc=sim.byId[id],profile=motionProfile(from,to,10000,limit,motionRoute(svc,skip)),distance=Math.abs(where-STATIONS[from].km)*1000;
  return motionAt(profile,motionTimeAtDistance(profile,distance)).speed;
}
for(const [id,crossing] of [['S001',false],['S002',true],['N067',true],['N068',false]]) {
  const svc=sim.byId[id],down=svc.dir==='down',west=down?[4,5]:[5,4],east=down?[5,6]:[6,5];
  const westSpeed=speedAt(id,...west,km-.2),eastSpeed=speedAt(id,...east,km+.26);
  check(westSpeed>45 && westSpeed<=80+.001,id+'康桥东侧直股进出不误套45，贴站台仍不超80');
  const y=laneYAt(5,svc.dir,kmToX(km+.26),serviceLane(svc,6));
  check((Math.abs(y)<8.9)===crossing,id+'东侧实际跨线与配线显示一致');
  check(crossing?Math.abs(eastSpeed-45)<.001:eastSpeed>45 && eastSpeed<=80+.001,id+(crossing?'东侧侧向过岔严格45':'东侧直股不误套45'));
  if(crossing) check(Math.abs(speedAt(id,...east,km+(down?.4:.1))-45)<.001,id+'保持45至车尾离开渡线保护范围');
  check(speedAt(id,...west,km-.2,40)<=40+.001 && speedAt(id,...east,km+.26,20)<=20+.001,id+'较低区间限速仍优先于80和45');
  const skippedWest=speedAt(id,down?4:6,down?6:4,km-.2,160,[5]);
  check(skippedWest>45 && skippedWest<=160+.001,id+'连续越站在站台外不误套45或80');
  const skippedPlatform=speedAt(id,down?4:6,down?6:4,km,160,[5]);
  check(skippedPlatform>45 && skippedPlatform<=80+.001,id+'连续越站贴200米站台通过仍不超80');
}
console.log(count+' resort-route speed checks passed.');
