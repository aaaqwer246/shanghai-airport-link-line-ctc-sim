/* 原图连接关系回归。期望端点依据2026-10-14重新渲染的本地两份配线PDF。 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..', 'src');
const source = ['data.js', 'engine.js', 'yard.js'].map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
const { YS, YGEO, HQ_FIELD, PASSING_TRACK, YARD_CROSSOVERS, pvg12TrackSegments, hongqiaoTrackSegments, passingTrackSegments, crossoverSegments, Sim, yardPlacements, pathYAt } = new Function(source + '\nreturn {YS,YGEO,HQ_FIELD,PASSING_TRACK,YARD_CROSSOVERS,pvg12TrackSegments,hongqiaoTrackSegments,passingTrackSegments,crossoverSegments,Sim,yardPlacements,pathYAt};')();
let passed = 0;
function check(ok, message) { assert.ok(ok, message); passed++; console.log('PASS', message); }
// 地理展开顺序从虹桥向浦东；源图景洪路/康桥东为 /，三林南为 \。
const singles = [
  { i: 2, west: true, rising: true },
  { i: 3, west: false, rising: false },
  { i: 4, west: false, rising: true },
];
for (const { i, west, rising } of singles) {
  const c = YARD_CROSSOVERS[i], seg = crossoverSegments(i);
  check(seg.length === 1, YS[i].name + '只有一条跨股连接');
  check((c.x0 < 0 && c.x1 < 0) === west, YS[i].name + '站前/站后位置与原图一致');
  check((c.y1 < c.y0) === rising, YS[i].name + '单渡线连接方向与原图一致');
  check(Math.abs(c.y0) === 9 && c.y0 === -c.y1, YS[i].name + '连接两条正线');
}
for (const i of [0, 5]) {
  const seg = crossoverSegments(i);
  check(seg.length === 2, YS[i].name + '保留交叉渡线');
  check(seg[0][1] === seg[1][3] && seg[0][3] === seg[1][1], YS[i].name + '两条交叉连接端点正确');
}
for (const i of [1, 6]) check(crossoverSegments(i).length === 0, YS[i].name + '不增加原图未显示的正线渡线');
check(HQ_FIELD.platforms.length === 5 && new Set(HQ_FIELD.platforms).size === 5, '虹桥参考图的5处站台独立展开');
check(HQ_FIELD.tracks.length===5 && HQ_FIELD.platforms.slice(0,4).every((y,i)=>y>Math.min(HQ_FIELD.tracks[i],HQ_FIELD.tracks[i+1]) && y<Math.max(HQ_FIELD.tracks[i],HQ_FIELD.tracks[i+1])), '虹桥站台位于相邻股道之间，最外侧站台单独显示');
check(HQ_FIELD.north.every(s=>s[0]<0 && s[2]<0) && HQ_FIELD.south.every(s=>s[0]>0 && s[2]>0), '虹桥保持横向，北端在左、南端在右');
check(HQ_FIELD.sidingY>HQ_FIELD.adjacentY && HQ_FIELD.tracks[0]>HQ_FIELD.tracks[4], '虹桥西侧绕行股道在下，东侧股道在上');
check(HQ_FIELD.throughTracks.length === 4 && hongqiaoTrackSegments().filter(s => s[0] === -YS[0].halfW && s[2] === YS[0].halfW).length === 4, '虹桥四股贯通，无站台股道端部车挡');
const reference = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'HQ_connections.json'), 'utf8'));
const pairs = a => a.map(p => p.join('/')).sort().join(',');
for (const end of ['north','south']) {
  // PDF为西左东右；逆时针横向展开后，西侧对应屏幕正y（下）。
  check(pairs(HQ_FIELD[end].map(s => [-s[1],-s[3]])) === pairs(reference[end].map(s => s.lanes)), '虹桥'+end+'端每根斜向连接与PDF矢量端点一致');
  const actualGroups = [...new Set(HQ_FIELD[end].map(s => s[0]))].sort((a,b)=>a-b).map(x => HQ_FIELD[end].filter(s => s[0] === x).length);
  const refGroups = [...new Set(reference[end].map(s => s.pdf_endpoints[1]))].sort((a,b)=>a-b).map(y => reference[end].filter(s => s.pdf_endpoints[1] === y).length);
  check(JSON.stringify(actualGroups) === JSON.stringify(refGroups), '虹桥'+end+'端道岔顺序及组合同原图');
}
for (const i of [2,4]) {
  const c = YARD_CROSSOVERS[i], sidings = passingTrackSegments('down');
  const gap = i === 2 ? sidings[0][0]-c.x1 : c.x0-sidings[2][2];
  check(gap >= 40, YS[i].name+'渡线与侧线道岔之间保留独立直线段');
}
check(YARD_CROSSOVERS[3].x0 - 142 >= 40, '三林南单渡线与支线接轨之间保留独立直线段');
const slope = s => Math.abs((s[3] - s[1]) / (s[2] - s[0]));
for (const i of [0, 2, 3, 4, 5]) check(crossoverSegments(i).every(s => Math.abs(slope(s) - .5) < 1e-9), YS[i].name + '渡线斜率统一');
check(hongqiaoTrackSegments().filter(s=>s[1]!==s[3]).every(s=>Math.abs(slope(s)-.5)<1e-9), '虹桥全部咽喉斜向连接保持统一角度');
for (const dir of ['down','up']) for (const side of [1,2]) for (let dx=0;dx<=YS[0].halfW;dx+=2) {
  const y=pathYAt(YGEO.cx[0]+dx,dir,side,0,0);
  assert.ok(hongqiaoTrackSegments().some(([a,b,c,d])=>dx>=a && dx<=c && Math.abs(y-(b+(d-b)*(dx-a)/(c-a)))<1e-8));
}
check(true, '虹桥两股道到发、跨渡线径路均落在原图连接上');
for (const i of [2, 4]) for (const dir of ['down', 'up']) {
  const segments = passingTrackSegments(dir);
  const flat=segments[1],length=flat[2]-flat[0];
  check(length===PASSING_TRACK.platformWidth*2,YS[i].name+dir+'400米到发线为200米站台的两倍');
  check(Math.abs(flat[1])-9<=13,YS[i].name+dir+'到发线与正线间距收紧');
  check(segments.filter(s => s[1] !== s[3]).every(s => Math.abs(slope(s) - .5) < 1e-9), YS[i].name + dir + '待避线与渡线的角度一致');
  for (const [a, b, c, d] of segments) for (const f of [0, .25, .5, .75, 1])
    assert.ok(Math.abs(pathYAt(YGEO.cx[i] + a + (c - a) * f, dir, 1, i, i) - (b + (d - b) * f)) < 1e-8);
}
const pvg=pvg12TrackSegments(),flat=pvg.filter(s=>s[1]===s[3]);
check(flat.length===4 && new Set(flat.map(s=>s[1])).size===4,'PVG12完整显示两股站台线及两股越行线');
check(flat.some(s=>s[1]===-22) && flat.some(s=>s[1]===22) && flat.some(s=>s[1]===-9) && flat.some(s=>s[1]===9),'PVG12越行线位于站台股道外侧');
const bypasses=flat.filter(s=>Math.abs(s[1])>9);
check(bypasses.every(s=>s[2]-s[0]===PASSING_TRACK.platformWidth*2),'PVG12越行线平直段统一400米');
check(bypasses.every(s=>Math.abs(s[1])-9<=13),'PVG12越行线向站台股道靠近');
for(const sign of [-1,1]) {
  const ramps=pvg.filter(s=>s[1]!==s[3] && Math.sign(s[1])===sign);
  check(ramps.length===2 && ramps[0][1]===sign*9 && ramps[0][3]===sign*22 && ramps[1][1]===sign*22 && ramps[1][3]===sign*9,'PVG12侧'+sign+'越行线两端各接回同侧股道');
}
check(pvg.every(s=>s[0]>=-YS[6].halfW && s[2]<=YS[6].halfW),'PVG12越行线与道岔均在站场范围内');
check(pvg.filter(s=>s[1]!==s[3]).every(s=>Math.abs(slope(s)-.5)<1e-9),'PVG12越行线道岔与其余配线角度一致');
for(const dir of ['down','up']) for(const side of [1,2]) for(let dx=-110;dx<=110;dx+=5)
  assert.equal(pathYAt(YGEO.cx[6]+dx,dir,side,6,6),side===1?-9:9);
check(true,'PVG12停站与换端继续使用同一站台股道，不误走越行线');
// 正常行车、光带与站场必须使用同一个径路函数；站内经过及站间接近目标站均核对。
const sim = new Sim();
let checked = 0;
for (let t = 7 * 3600; t < 8 * 3600; t += 10) {
  const st = sim.buildState(t);
  for (const p of yardPlacements(st, t)) {
    if (p.kind !== 'run' && p.kind !== 'dwell') continue;
    assert.ok(Math.abs(p.y - pathYAt(p.x, p.dir, p.routeSide || p.side, p.fromSi, p.toSi)) < .001);
    checked++;
  }
}
check(checked > 1000, checked + '个布点与光带径路一致');
console.log(passed + ' topology checks passed.');
