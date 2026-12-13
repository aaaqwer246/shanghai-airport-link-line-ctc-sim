/* 仿真引擎逻辑自检（Node 环境，无 DOM）
 * 口径（2026-10-08 用户核定）：7 组车底（S_i → N(68+i) → S(i+7)）、浦东折返 6′、虹桥 20′、间隔 15′；
 * 区段约束=「同方向前车出清」+ 两端接车面；图定 15′ 均匀、基线零待避。 */
'use strict';
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'src');
const src = fs.readFileSync(path.join(dir, 'data.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(dir, 'engine.js'), 'utf8');
const ctx = new Function(src + '\n; return { Sim, CFG, STATIONS, fmtHM, fmtHMS, fmtOff, buildServices };')();
const { Sim, CFG, STATIONS, fmtHMS, fmtOff } = ctx;

let pass = 0, fail = 0;
function eq(name, got, want) {
  const ok = got === want;
  console.log(`${ok ? '  ✓' : '  ✗'} ${name}: ${got}${ok ? '' : ` (期望 ${want})`}`);
  ok ? pass++ : fail++;
}
function near(name, got, want, tol) {
  const ok = Math.abs(got - want) <= tol;
  console.log(`${ok ? '  ✓' : '  ✗'} ${name}: ${got}${ok ? '' : ` (期望 ${want}±${tol})`}`);
  ok ? pass++ : fail++;
}

const sim = new Sim();
console.log('== 1. 基线扫描：全天无待避（图定富余） ==');
for (let t = CFG.DAY_START; t <= 23 * 3600; t += 60) {
  const st = sim.buildState(t);
  if (st.kpi.holds > 0) { console.log(`  ✗ t=${fmtHMS(t)} 出现待避`); fail++; break; }
}
if (fail === 0) { console.log('  ✓ 全天 1050 个采样点无待避'); pass++; }

console.log('== 2. 关键时点状态 ==');
let st = sim.buildState(6 * 3600 + 20 * 60);
let s1 = st.svcState['S001'];
eq('06:20 S001 在途', s1.phase, 'run');
near('06:20 S001 位置(km, 已入区段)', Math.round(s1.seg.km * 10) / 10, 50.1, 1.5);
eq('06:20 S001 晚点', s1.delay, 0);

st = sim.buildState(6 * 3600 + 28 * 60);
s1 = st.svcState['S001'];
eq('06:28 S001 已终到(浦东)', s1.phase, 'done');
eq('06:28 车底C1 折返中', st.sets[1].state, 'turn');
eq('06:28 C1 折返在浦东端', st.sets[1].at, 6);
eq('06:28 浦东提前到站后待图定返程发车', st.sets[1].until, sim.byId.N069.depAbs);
eq('06:28 C1 换端自模拟实际终到开始', st.sets[1].since, s1.endAct);
eq('06:28 浦东提前到站延长站台待发时间', st.sets[1].until - st.sets[1].since > CFG.TURN_PV, true);
eq('06:28 在线列车', st.kpi.online, 4);
eq('06:28 折返作业数', st.kpi.turning, 1);

st = sim.buildState(7 * 3600 + 30 * 60);
console.log(`  07:30 在线=${st.kpi.online} 折返=${st.kpi.turning} 已终到=${st.kpi.completed} 正点率=${Math.round(st.kpi.punctuality * 100)}%`);
eq('07:30 在线列车(稳态)', st.kpi.online, 6);
eq('07:30 已终到数', st.kpi.completed, 9);
eq('07:30 正点率', st.kpi.punctuality, 1);
eq('07:30 折返并发数（浦东 6′ 时常态 1）', st.kpi.turning, 1);
const n71 = st.svcState['N071'];
eq('07:30 N071 位于景洪路→中春路区间', n71.seg.km > STATIONS[1].km && n71.seg.km < STATIONS[2].km, true);
near('07:30 N071 区间巡航速度(km/h)', n71.seg.speed, 160, 1e-7);
eq('07:30 N071 前方站 = 中春路', STATIONS[st.svcState['N071'].seg.nextSi] ? STATIONS[st.svcState['N071'].seg.nextSi].name : '?', '中春路');
const n73 = st.svcState['N073'];
near('07:30 N073 位置(浦东刚发车, km)', Math.round(n73.seg.km * 10) / 10, 58.7, 0.5);
const n72 = st.svcState['N072'];
near('07:30 N072 位置(康桥东→三林南间, km)', Math.round(n72.seg.km * 10) / 10, 35.6, 2);
eq('07:30 N071 抵虹桥计划', fmtHMS(n71.svc.ev[6].arr).slice(0, 5), '07:40');
eq('07:30 N071 模拟提前抵虹桥', n71.endAct < n71.svc.endAbs, true);
const stHQ = sim.buildState(7 * 3600 + 20 * 60);
eq('07:20 车底C1 虹桥折返中', stHQ.sets[1].state, 'turn');
eq('07:20 C1 折返在虹桥端', stHQ.sets[1].at, 0);
eq('07:20 虹桥换端与待点时间超过图定折返', stHQ.sets[1].until - stHQ.sets[1].since > CFG.TURN_HQ, true);
eq('07:20 虹桥下次始发仍按图定', stHQ.sets[1].until, sim.byId.S008.depAbs);

console.log('== 3. 交路链（7 组车底：S_i → N(68+i) → S(i+7)） ==');
const setsOf = ['S001', 'N069', 'S008', 'N076', 'S015'].map(id => sim.byId[id].set).join(',');
eq('S001/N069/S008/N076/S015 同车底（链 +68/+7）', setsOf, '1,1,1,1,1');
eq('N067 前夜停放标记', sim.byId['N067'].overnight, true);
eq('N067 属 C6（前夜停放，接续 S006）', sim.byId['N067'].set + '/' + sim.byId['S006'].set, '6/6');
eq('N068 属 C7（前夜停放，接续 S007）', sim.byId['N068'].set + '/' + sim.byId['S007'].set, '7/7');
eq('S066 车底', sim.byId['S066'].set, 3);

console.log('== 4. 尾班边界 ==');
st = sim.buildState(22 * 3600 + 40 * 60);
eq('22:40 在线', st.kpi.online > 0, true);
let last = sim.buildState(22 * 3600 + 58 * 60);
eq('22:58 全部终到', last.kpi.online, 0);
eq('22:58 完成车次', last.kpi.completed, 132);

console.log('== 5. 延误注入与级联 ==');
// S005 于 07:20 注入 +10 min：其返程 N074 顺延 → S006 待避 150s、S007 150s??、N075 60s，S008 恢复
sim.time = 7 * 3600 + 20 * 60;
const r = sim.injectDelay('S005', 600, '测试');
eq('注入成功', r !== null, true);
st = sim.buildState(8 * 3600);
eq('延误后在各区间产生实际占用待避', st.kpi.holdsTotal>=3, true);
const hS6 = st.holds.find(h => h.svc === 'S006');
const hS7 = st.holds.find(h => h.svc === 'S007');
const hN75 = st.holds.find(h => h.svc === 'N075');
eq('S006 于度假区待避（等 S005）', hS6 && hS6.atName + '/' + hS6.cause, '度假区/S005');
eq('S007 受完整区间占用约束，不越过待避位置', !!hS7 && hS7.w>0 && st.svcState.S007.events.some(e=>e.signalHoldUntil>e.depPlan), true);
eq('N075 于浦东待避（虹桥接车面：等 S012 发车）', hN75 && hN75.atName + '/' + hN75.cause, '浦东/S012');
near('S006 待避时长(s)', hS6 ? hS6.w : 0, 150, 10);
const s6 = st.svcState['S006'];
near('S006 度假区发车推迟(s)', s6.events[5].dep - (sim.byId['S006'].depAbs + 1920), 150, 10);
const s8 = st.svcState['S008'];
near('S008 未被波及（恢复）', s8.events[5].dep - (sim.byId['S008'].depAbs + 1920), 0, 60);

console.log('== 6. 清除指令 ==');
sim.clearSetDelay(sim.byId['S005'].set);
st = sim.buildState(8 * 3600);
eq('清除后待避归零', st.kpi.holds, 0);
eq('清除后 S006 回正点', st.svcState['S006'].events[5].dep - (sim.byId['S006'].depAbs + 1920), 0);

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
