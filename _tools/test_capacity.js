/* 能力-时刻表一致性自检：把运行图（时刻）落到「区段线资源 + 浦东站股道资源」上，验证是否重叠。
 * 说明：运行图只排时刻，不含线/股道占用约束；本脚本即补这一层校验。 */
'use strict';
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'src');
const src = fs.readFileSync(path.join(dir, 'data.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(dir, 'engine.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(dir, 'yard.js'), 'utf8');
const ctx = new Function(src + '\n; return { Sim, CFG, fmtHMS, sideOfDown, sideOfUp, downSeq, upSeq, upOfDownSeq };')();
const { Sim, CFG, fmtHMS, sideOfDown, sideOfUp, downSeq, upSeq, upOfDownSeq } = ctx;

const sim = new Sim();
const st = sim.buildState(12 * 3600);          // 无延误基线
const hm = t => fmtHMS(t).slice(0, 5);
const segs = { A: [], B: [] };                // A=下行线, B=上行线
const tracks = { 1: [], 2: [] };              // 浦东站股道

for (const id in st.svcState) {
  const s = st.svcState[id], svc = s.svc;
  if (svc.dir === 'down') {
    const i = downSeq(id);
    const line = sideOfDown(i) === 1 ? 'A' : 'B';
    segs[line].push([id, s.events[5].dep, s.events[6].arr]);          // 度假区发 → 浦东到
    const tk = sideOfDown(i);
    // 到站 → 折返后发车（占股道）；另加 60 s 出清余量
    const ret = upOfDownSeq(i);
    tracks[tk].push([id, s.endAct, ret ? st.svcState[ret].depAct + 60 : CFG.DAY_END + 60]);
  } else {
    const k = upSeq(id);
    const line = sideOfUp(k) === 1 ? 'A' : 'B';
    segs[line].push([id, s.depAct, s.events[1].arr]);                  // 浦东发 → 度假区到
    if (svc.overnight) tracks[sideOfUp(k)].push([id, CFG.DAY_START, s.depAct + 60]);
  }
}

function overlap(list) {
  const bad = [];
  const arr = list.slice().sort((a, b) => a[1] - b[1]);
  for (let i = 0; i < arr.length; i++) {
    for (let j = i + 1; j < arr.length; j++) {
      if (arr[j][1] < arr[i][2] - 0.5) bad.push([arr[i][0], arr[j][0]]);
      else break;
    }
  }
  return bad;
}

console.log('== 区段线占用（下行线 A / 上行线 B）==');
for (const L of ['A', 'B']) {
  const list = segs[L];
  const bad = overlap(list);
  console.log(`  线 ${L}: ${list.length} 段占用，重叠 ${bad.length} 处` + (bad.length ? ' ← ' + bad.slice(0, 6).map(b => b[0] + '×' + b[1]).join(' , ') : ''));
}
console.log('== 浦东站股道占用（实际到达 → 图定返程发车 + 60″ 出清；前夜及末班留驻计入）==');
for (const T of ['1', '2']) {
  const bad = overlap(tracks[T]);
  console.log(`  股道 ${T}: ${tracks[T].length} 次停靠，重叠 ${bad.length} 处` + (bad.length ? ' ← ' + bad.slice(0, 6).map(b => b[0] + '×' + b[1]).join(' , ') : ''));
}
console.log('== 抽样：07:05-07:35 下行线 A 占用时序 ==');
segs.A.filter(s => s[1] >= 7 * 3600 && s[1] <= 7 * 3600 + 35 * 60).sort((a, b) => a[1] - b[1]).forEach(s => console.log(`   ${s[0]}  ${hm(s[1])} → ${hm(s[2])}`));
console.log('== 抽样：07:05-07:35 上行线 B 占用时序 ==');
segs.B.filter(s => s[1] >= 7 * 3600 && s[1] <= 7 * 3600 + 35 * 60).sort((a, b) => a[1] - b[1]).forEach(s => console.log(`   ${s[0]}  ${hm(s[1])} → ${hm(s[2])}`));

const ok = overlap(segs.A).length === 0 && overlap(segs.B).length === 0 &&
  overlap(tracks[1]).length === 0 && overlap(tracks[2]).length === 0;
console.log(ok ? '\n结果：运行图时刻 ↔ 线/股道占用 一致，无重叠' : '\n结果：存在重叠');
process.exit(ok ? 0 : 1);
