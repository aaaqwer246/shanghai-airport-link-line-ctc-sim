/* 冲突自检：全天扫描站场布点，检测"同股道且位置过近"（撞车/重叠）与浦东同股道同时折返 */
'use strict';
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'src');
const src = fs.readFileSync(path.join(dir, 'data.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(dir, 'engine.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(dir, 'yard.js'), 'utf8');
const ctx = new Function(src + '\n; return { Sim, yardPlacements, CFG, fmtHMS, YS, YGEO };')();
const { Sim, yardPlacements, CFG, fmtHMS, YS, YGEO } = ctx;

const sim = new Sim();
const hm = t => fmtHMS(t).slice(0, 5);
const NEAR = 100;   // 车图形宽 40 px ≈ 100 虚拟单位：小于此间距即重叠          // 虚拟单位：车长约 40 px ≈ 100 单位，取 90 为重叠阈值

let conflicts = [];
for (let t = CFG.DAY_START; t <= 23 * 3600; t += 30) {
  const st = sim.buildState(t);
  const ps = yardPlacements(st, t);
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i], b = ps[j];
      // 处于道岔过渡区（|y| 明显小于股道值）时不计：那是咽喉作业的正常空间关系
      if (Math.abs(a.y) < 8.4 || Math.abs(b.y) < 8.4) continue;
      if (Math.abs(a.y - b.y) < 3 && Math.abs(a.x - b.x) < NEAR) {
        conflicts.push([hm(t), a.id, b.id, Math.round(Math.abs(a.x - b.x)), a.y.toFixed(0)]);
      }
    }
  }
}
console.log('== 1. 同股道且间距 < ' + NEAR + '（撞车/重叠风险）: ' + conflicts.length + ' 对');
conflicts.slice(0, 15).forEach(c => console.log('   ' + c[0] + '  ' + c[1] + ' 与 ' + c[2] + '  间距 ' + c[3] + '  y=' + c[4]));

let same = 0, samples = [];
for (let t = 6 * 3600; t <= 22 * 3600; t += 60) {
  const st = sim.buildState(t);
  const pv = yardPlacements(st, t).filter(p => p.kind === 'turn' && p.fromSi === 6);
  if (pv.length >= 2) {
    const ys = pv.map(p => p.y);
    if (new Set(ys).size < ys.length) {
      same++;
      if (samples.length < 5) samples.push([hm(t), pv.map(p => p.id + '@y' + p.y).join(' , ')]);
    }
  }
}
console.log('== 2. 浦东同时折返且占同一股道: ' + same + ' 次');
samples.forEach(s => console.log('   ' + s[0] + '  ' + s[1]));

console.log('== 3. 浦东折返车与区间列车的股道连续性抽样 ==');
[7 * 3600 + 20 * 60, 7 * 3600 + 28 * 60, 7 * 3600 + 40 * 60].forEach(t => {
  const st = sim.buildState(t);
  const ps = yardPlacements(st, t);
  const pv = ps.filter(p => Math.abs(p.x - YGEO.cx[6]) <= YS[6].halfW + 48);
  console.log('   ' + hm(t) + ' 浦东区域: ' + pv.map(p => p.id + '@y' + p.y.toFixed(0)).join(' , '));
});
process.exit(conflicts.length || same ? 1 : 0);
