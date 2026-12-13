/* 动力学与区段/信号关系校验，验证物理边界，而非只比对画面颜色。 */
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const source = ['data.js', 'engine.js'].map(name => fs.readFileSync(path.join(__dirname, '..', 'src', name), 'utf8')).join('\n');
const { Sim, MODEL, STATIONS, motionProfile, motionRoute, motionAt, turnoutKmRange, platformKmRange, railTelemetry, markDisplayOccupancy } = new Function(source + '\nreturn {Sim,MODEL,STATIONS,motionProfile,motionRoute,motionAt,turnoutKmRange,platformKmRange,railTelemetry,markDisplayOccupancy};')();
let pass = 0;
const check = (ok, message) => { assert.ok(ok, message); pass++; console.log('PASS', message); };
const sim = new Sim();
for (const id of ['S001', 'N067']) {
  const svc = sim.byId[id];
  for (let j = 0; j < 6; j++) {
    const a = svc.ev[j], b = svc.ev[j + 1], duration = b.arr - a.dep;
    const route=motionRoute(svc),p = motionProfile(a.si, b.si, duration,sim.sectionLimits[svc.dir],route);
    check(p.feasible===(p.duration<=duration+.001) && p.scheduledDuration===duration, id + ' ' + STATIONS[a.si].short + '如实判断运行时分可行性');
    const start = motionAt(p, 0), end = motionAt(p, p.duration);
    check(start.speed === 0 && end.speed === 0 && end.distance === p.distance, '启停速度为零且到达指定里程');
    const cap=sim.sectionLimits[svc.dir][Math.min(a.si,b.si)];
    check(Math.abs(Math.max(...p.v) * 3.6 - cap) < 1e-7 && p.times.filter((t, i) => Math.abs(p.v[i]*3.6-cap)<1e-7).length > 2, id + ' ' + STATIONS[a.si].short + '区间实际达到默认限速'+cap+'，含持续巡航段');
    let oldDistance = -1;
    for (let t = 0; t < duration; t += .5) {
      const m = motionAt(p, t);
      assert.ok(m.distance >= oldDistance && m.speed >= 0 && m.speed <= 160 + 1e-7);
      oldDistance = m.distance;
      const km=STATIONS[a.si].km+(b.si>a.si?1:-1)*m.distance/1000;
      if(route.turnouts.some(si=>{const [lo,hi]=turnoutKmRange(si,b.si>a.si?1:-1);return km>=lo && km<=hi;})) assert.ok(m.speed <= 45 + 1e-7);
      if(route.platforms.some(si=>{const [lo,hi]=platformKmRange(si,b.si>a.si?1:-1);return km>=lo && km<=hi;})) assert.ok(m.speed <= 80 + 1e-7);
    }
    for (let i = 1; i < p.v.length; i++) {
      const accel = (p.v[i] ** 2 - p.v[i - 1] ** 2) / (2 * (p.positions[i]-p.positions[i-1]));
      assert.ok(accel <= MODEL.ACCEL + 1e-7 && accel >= -MODEL.BRAKE - 1e-7);
    }
    check(true, '运动单调，速度/道岔限速及加减速度不突破模型边界');
  }
}
const svc = sim.byId.S001, arrivalState = sim.buildState(svc.depAbs).svcState.S001;
const arr = arrivalState.events[1].arr, dep = arrivalState.events[1].dep;
for (const [time, action, closed] of [[arr + 1, '开门', false], [arr + 30, '乘降', false], [dep - 7, '关门', false], [dep - 2, '门闭确认', true]]) {
  const st = sim.buildState(time).svcState.S001;
  check(st.seg.speed === 0 && st.seg.action === action && st.seg.doorsClosed === closed, action + '与停站/车门状态一致');
}
check(arr < svc.ev[1].arr && dep === svc.ev[1].dep, '提前到站后待点，发车时刻仍为图定');
check(sim.buildState(arr - .1).svcState.S001.seg.kind === 'run', '实际到站前仍在制动运行');
check(sim.buildState(svc.ev[1].arr - 1).svcState.S001.seg.kind === 'dwell' && sim.buildState(svc.ev[1].arr - 1).svcState.S001.seg.waitingForTime, '图定到站前已停稳并显示待点');
check(sim.buildState(dep - .01).svcState.S001.seg.kind === 'dwell' && sim.buildState(dep).svcState.S001.seg.kind === 'run', '只在图定发车时刻转入下一段运行');
const earlyEnd = arrivalState.endAct, terminal = sim.buildState(earlyEnd + 1);
check(earlyEnd < svc.endAbs && terminal.svcState.S001.phase === 'done' && terminal.sets[svc.set].state === 'turn' && terminal.sets[svc.set].since === earlyEnd, '提前终到即时换端，车底不等待原图定到达');
check(terminal.sets[svc.set].until === sim.byId.N069.depAbs && terminal.rail.platforms[6][1].includes('S001'), '终点待图定返程发车期间保留站台占用');
check(terminal.events.some(e => e.svc === 'S001' && e.kind === 'arrival' && e.t === arr) && terminal.events.some(e => e.svc === 'S001' && e.kind === 'end' && e.t === earlyEnd), '到达与终到日志采用模拟实际时刻');
for (const actual of Object.values(terminal.svcState)) {
  for (let j = 0; j < 6; j++) {
    assert.equal(actual.events[j].dep, actual.svc.ev[j].dep, actual.svc.id + '不提前发车或无故延后');
    if (j > 0) {
      assert.ok(actual.events[j].arr <= actual.events[j].dep);
      assert.ok(actual.events[j].dep - actual.events[j].arr >= MODEL.RECOVERY_DWELL);
    }
  }
  assert.ok(actual.endAct <= actual.svc.endAbs && actual.delay >= 0);
}
check(true, '全天132趟各站保持图定发车，乘降不少于模型最低时间，提前到达不记负晚点');
const exit = t => sim.buildState(t).rail.signals.find(s => s.si === 1 && s.dir === 'down' && s.kind === 'exit');
check(exit(dep - 7).aspect === 'R', '关门阶段出站信号保持关闭');
check(exit(dep - 2).aspect === 'G', '门闭确认且前方空闲才开放出站信号');
check(sim.buildState(dep + 2).svcState.S001.seg.speed > 0 && sim.buildState(dep + 2).svcState.S001.seg.speed < 10, '发车后逐渐加速');
const block = sim.buildState(svc.depAbs).rail.blocks.find(b => b.id === 'D101');
const p = motionProfile(0, 1, svc.ev[1].arr - svc.depAbs,sim.sectionLimits.down,motionRoute(svc));
const timeAtKm = km => {
  let a = 0, b = p.duration;
  for (let i = 0; i < 45; i++) { const mid = (a + b) / 2; if (motionAt(p, mid).distance < km * 1000) a = mid; else b = mid; }
  return svc.depAbs + (a + b) / 2;
};
let state = sim.buildState(timeAtKm(block.to + .02));
check(state.rail.blocks.find(b => b.id === 'D101').occupied.includes('S001') && state.rail.blocks.find(b => b.id === 'D102').occupied.includes('S001'), '跨区段时前后两段均占用');
check(state.rail.blocks.find(b => b.id === 'D101').aspect === 'R', '占用区段防护为红灯');
state = sim.buildState(timeAtKm(block.to + (MODEL.TRAIN_LENGTH + 10) / 1000));
check(!state.rail.blocks.find(b => b.id === 'D101').occupied.includes('S001'), '车尾出清后释放前一区段');
check(state.rail.blocks.find(b => b.id === 'D101').aspect === 'Y', '前一区段释放但前方占用时显示黄灯');
state = sim.buildState(6 * 3600 + 28 * 60);
check(state.rail.platforms[6][1].includes('S001') && state.rail.platforms[6][2].length === 0, '浦东折返只占用本侧股道');
check(motionProfile(0, 1, 20).feasible === false, '无法满足的运行秒数显式判定不可行');
const time = 7 * 3600 + 31 * 60 + 58;
state = sim.buildState(time);
const modified = { ...state.svcState, N073: { ...state.svcState.N073, seg: { ...state.svcState.N073.seg, km: 44.5 } } };
const independent = railTelemetry(modified, state.sets, time);
check(independent.blocks.some(b => b.si === 5 && b.lane === 1 && b.occupied.includes('N073')), '对侧资源确有占用');
check(independent.signals.find(s => s.si === 5 && s.dir === 'down' && s.kind === 'exit').aspect === 'G', '度假区出站依据所选线路判断，不被另一侧误阻挡');
check(sim.buildState(dep + 2).events.some(e => e.kind === 'depart' && e.svc === 'S001' && e.t === dep), '到发事件按实际模拟时刻记录');
const fixture=(lane,index)=>[0,1].flatMap(si=>[1,2].flatMap(l=>Array.from({length:5},(_,i)=>({id:`${si}/${l}/${i}`,si,lane:l,index:i,from:si*20+i,to:si*20+i+1,occupied:si===0 && l===lane && i===index?['T']:[]}))));
for(const [dir,lane] of [['down',1],['up',2]]) {
  const blocks=fixture(lane,2),train={svc:{id:'T',dir},seg:{kind:'run'}};
  markDisplayOccupancy(blocks,[train]);
  const shown=blocks.filter(b=>b.displayOccupied.includes('T'));
  check(shown.length===3 && shown.every(b=>b.si===0 && b.lane===lane) && shown.map(b=>b.index).join(',')==='1,2,3',dir+'车次前后各一个相邻区段显示占用');
  check(blocks.filter(b=>b.occupied.includes('T')).length===1,'扩展显示不改变'+dir+'实际车身占用');
  check(!blocks.some(b=>b.displayOccupied.includes('T') && (b.si!==0 || b.lane!==lane)),dir+'占用显示不越过车站或串到对侧股道');
  blocks.find(b=>b.si===0 && b.lane===lane && b.index===2).occupied=[];
  blocks.find(b=>b.si===0 && b.lane===lane && b.index===3).occupied=['T'];
  markDisplayOccupancy(blocks,[train]);
  check(!blocks.find(b=>b.si===0 && b.lane===lane && b.index===1).displayOccupied.includes('T'),dir+'车次移动后释放原有后方显示区段');
}
for(const index of [0,4]) {
  const blocks=fixture(1,index);markDisplayOccupancy(blocks,[{svc:{id:'T',dir:'down'},seg:{kind:'run'}}]);
  check(blocks.filter(b=>b.displayOccupied.includes('T')).length===2,'区段端部'+index+'的占用显示不越界');
}
console.log(pass + ' realism checks passed.');
