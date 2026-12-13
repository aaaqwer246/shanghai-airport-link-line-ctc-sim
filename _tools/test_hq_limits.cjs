'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const source=['data.js','engine.js','yard.js'].map(f=>fs.readFileSync(path.join(__dirname,'..','src',f),'utf8')).join('\n');
const {Sim,MODEL,motionProfile,motionRoute,motionAt,motionTimeAtDistance,turnoutKmRange,kmToX,YGEO,YARD_CROSSOVERS}=new Function(source+';return {Sim,MODEL,motionProfile,motionRoute,motionAt,motionTimeAtDistance,turnoutKmRange,kmToX,YGEO,YARD_CROSSOVERS};')();
let count=0;const check=(ok,msg)=>{assert.ok(ok,msg);count++;console.log('PASS',msg);};
const sim=new Sim();
for(const [metres,x] of [[MODEL.HQ_TURNOUT_START,YARD_CROSSOVERS[0].x0],[MODEL.HQ_TURNOUT_END,YARD_CROSSOVERS[0].x1]])
  check(Math.abs(kmToX(metres/1000)-YGEO.cx[0]-x)<1e-7,'虹桥渡线限速边界与显示位置一致：'+x);
for(const [id,crossing] of [['S001',true],['S002',false],['N067',true],['N068',false]]) {
  const svc=sim.byId[id],down=svc.dir==='down',sign=down?1:-1,route=motionRoute(svc);
  const profile=motionProfile(down?0:1,down?1:0,10000,sim.sectionLimits[svc.dir],route);
  const speedAt=metres=>motionAt(profile,motionTimeAtDistance(profile,down?metres:5200-metres)).speed;
  check(route.turnouts.includes(0)===crossing,id+'只在跨线进路选择虹桥道岔限速');
  if(crossing) {
    const [a,b]=turnoutKmRange(0,sign);
    check(Math.abs((b-a)*1000-(MODEL.HQ_TURNOUT_END-MODEL.HQ_TURNOUT_START+200.5))<1e-7,id+'保护范围包含整列200.5米车长');
    for(let metres=a*1000;metres<=b*1000;metres+=.5) assert.ok(speedAt(metres)<=45+1e-7);
    check(true,id+'车头入岔前降至45，车尾出岔前不提速');
    if(down) {
      check(speedAt(100)>45,id+'站台起步不再整段误限45');
      check(speedAt(400)<=45+1e-7 && speedAt(520)>45,id+'出站后车尾仍在渡线时保持45，出清后加速');
    } else check(speedAt(400)>45,id+'进站提前制动，不在远离渡线处固定限45');
  } else {
    check(speedAt(250)>45 && speedAt(250)<=80+1e-7,id+'直股经过渡线位置不误限45');
    check(speedAt(400)>80,id+'离开站台保护范围后不再套用80');
  }
  check(Math.abs(Math.max(...profile.v)*3.6-120)<1e-7,id+'区间仍可达到默认120');
}
console.log(count+' Hongqiao-route speed checks passed.');
