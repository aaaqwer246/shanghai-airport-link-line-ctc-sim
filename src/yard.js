/* 微信公众号：Guillaume的工作间 */
/* ============================================================
 * 市域机场线 OCC 调度仿真系统 · 站场图（CTC / 信号平面显示）
 *  - 依据《上海轨道交通全网配线V2025.26.2》逐站核定配线
 *  - 显示元素：股道 / 道岔 / 交叉渡线 / 信号机 / 轨道区段占用 /
 *    进路锁闭（光带）/ 站台 / 车挡 / 区段 / 预留延伸（灰显）
 *  - 站台与股道对位（核定结论，2026-10-08）：
 *      虹桥2号  市域场全部站台展开；本线两股折返为运行图仿真约定
 *      中春路   侧式2座·2线·无配线
 *      景洪路   侧式2座+越行·4线（外侧到发线 / 内侧正线）
 *      三林南   双岛式4线（机场线）+ 南站支线预留2线（预留站台，深色）
 *      康桥东   同景洪路
 *      度假区   侧式2座·2线·东侧渡线（单线往返区段起点）
 *      浦东1号2号 岛式站台·两股站台线＋两股外侧越行线·站台原地换端
 *  - 仿真约定：单线区段侧别——侧1=下侧线、侧2=上侧线（仅显示约定，不影响行车间隔）
 * ============================================================ */
'use strict';

/* ---------- 布局常量（虚拟坐标系；y 轴：负=北/上行侧，正=南） ---------- */
const YG = {
  yDown: -9, yUp: 9,             // 正线（下行在上侧、上行在下侧）
  yPlt4D: -22, yPlt4U: 22,       // 到发线与正线靠近显示
  barH: 8,                       // 站台条厚
  sideY: 15.5,                   // 简单站 侧式站台中心（±）
  sideY4: 29,                    // 4 线站 侧式站台中心（±）
  slnIslD: -19.5, slnIslU: 19.5, // 三林南 岛式站台中心（正线 ±9 与支线到发线 ±30 之间）
  slnBrD: -30, slnBrU: 30,       // 三林南 支线预留到发线（南站支线，东端接正线）
  hqLane: 9,                     // 虹桥仿真到发径路落在中间两股贯通线
};

/* ---------- 车站静态数据（配线核定结果） ---------- */
const YS = [
  {
    code: 'HQ2', englishName: 'Hongqiao Airport Terminal 2', name: '虹桥2号航站楼', short: '虹桥2号航站楼', km: 0.000, kind: 'termH', halfW: 370,
    form: '虹桥2号航站楼（市域场完整站台展开）', plat: '参考图中的5处站台全部显示 · 本线仿真占用两股道',
    conf: '四股贯通线＋外侧绕行股道；横向展开为北左南右、西下东上。北端跨四股交叉连接，南端中间交叉渡线＋外侧单渡线与交叉渡线；站台股道端部无车挡',
    note: '站台侧按用户指定从东向西标为1—9。中间两股的列车分配沿用本地20分钟折返运行图模型，实际运营分配未核实。灰色股道及北端连接不参与本线运行推演；站南出入段及线路立交不在本屏展开。',
    src: '本地《上海大都市圈城际市域铁路配线图v1.3.0》第1页虹桥市域场；全网配线V2025.26.2交叉参考',
  },
  {
    code: 'ZCR', englishName: 'Zhongchun Road', name: '中春路', short: '中春路', km: 5.200, kind: 'simple', halfW: 120,
    form: '地面二层侧式站', plat: '侧式站台 ×2 · 2 线',
    conf: '无配线（区间直线通过）',
    note: '换乘 9 号线（地下）',
    src: '环评20180910582-BP·配线图V2025.26.2 实测',
  },
  {
    code: 'JHR', englishName: 'Jinghong Road', name: '景洪路', short: '景洪路', km: 19.890, kind: 'pass4', halfW: 227,
    form: '地下四层侧式站', plat: '侧式站台 ×2 · 4 线（2 正线贯通 + 2 到发线）',
    conf: '正线直股贯通；到发线外靠站台，两端道岔接发；站西侧为单渡线（展开图中由下股左端接上股右端），不是交叉渡线',
    note: '换乘 15 号线 · 快车越行能力预留（现状站站停，停站车走到发线）',
    src: '本地《上海大都市圈城际市域铁路配线图v1.3.0》第1页，2026-10-14重新核对；全网配线V2025.26.2交叉核对',
  },
  {
    code: 'SSL', englishName: 'South Sanlin', name: '三林南', short: '三林南', km: 24.880, kind: 'sln4', halfW: 236,
    form: '地下三层车站（环评口径：两岛+两侧）', plat: '岛式站台 ×2（两岛）· 4 线',
    conf: '正线贯通且紧邻岛式站台；外侧2线为南站支线预留到发线，东端接正线、西端往上海南站；站东侧为单渡线（展开图中由上股左端接下股右端），不是交叉渡线',
    note: '换乘 19 号线（在建，东侧南北穿越）· 邻：三林南主变电站',
    src: '本地《上海大都市圈城际市域铁路配线图v1.3.0》第1页，2026-10-14重新核对；全网配线V2025.26.2交叉核对',
  },
  {
    code: 'EKQ', englishName: 'East Kangqiao', name: '康桥东', short: '康桥东', km: 37.400, kind: 'pass4', halfW: 227,
    form: '地下二层侧式站', plat: '侧式站台 ×2 · 4 线（2 正线贯通 + 2 到发线）',
    conf: '正线直股贯通；到发线外靠站台，两端道岔接发；站东侧为单渡线（展开图中由下股左端接上股右端），不是交叉渡线',
    note: '换乘 21 号线（在建，「康桥东(张江)」站西侧南北穿越）',
    src: '本地《上海大都市圈城际市域铁路配线图v1.3.0》第1页，2026-10-14重新核对；全网配线V2025.26.2交叉核对',
  },
  {
    code: 'SIR', englishName: 'Shanghai International Resort', name: '上海国际旅游度假区', short: '上海国际旅游度假区', km: 43.630, kind: 'djq', halfW: 120,
    form: '地下二层侧式站', plat: '侧式站台 ×2 · 2 线',
    conf: '东侧渡线（交叉渡线）· 单线往返区段起点（度假区→浦东，两侧交替运用）',
    note: '图定折返不在此站 · 本线车辆基地：申昆路（闵行）/ 下盐路＋上海东动车所（浦东，后通段）',
    src: '环评20180910582-BP·配线图V2025.26.2 实测（东侧渡线连接两线）',
  },
  {
    code: 'P12', englishName: 'Pudong Airport Terminal 1&2', name: '浦东1号2号航站楼', short: '浦东1号2号航站楼', km: 58.652, kind: 'termP', halfW: 155,
    form: '地下二层车站（图定临时终点）', plat: '岛式站台 ×1 · 4 线（2 站台股道＋2 外侧越行线）',
    conf: '外侧越行线两端各回接同侧股道；图定列车走站台股道、原地换端，不跨线；南端临时车挡按全网配线V2025.26.2图示',
    note: '越行线完整显示，现有站站停运行图不生成越行列车；后通段灰显。换乘2号线 / 磁浮 / 陆侧捷运。',
    src: '本地市域配线图v1.3.0第1页＋全网配线V2025.26.2第1页，2026-10-14核对外侧越行线及两端接轨',
  },
];
/* 每站索引 */
const YARD_TRANSFERS = [['2','10','DZ','JM'],['9'],['15','19'],['19'],['21'],[],['2','cf']];
YS.forEach((s, i) => { s.idx = i; s.transfers = YARD_TRANSFERS[i]; });

/* 渡线按原图逐站定义，禁止将所有渡线统一画成 X。
 * 依据：本地市域配线图v1.3.0第1页 + 全网配线V2025.26.2第1页。
 * 方向指展开图的几何端点，不表示单向行车限制。
 */
// 所有斜向连接使用相同的横纵比例；不是实测道岔角度。
const TURNOUT_RUN = 2;
const YARD_METRE_SCALE=.5,PLATFORM_WIDTH=MODEL.PLATFORM_LENGTH*YARD_METRE_SCALE,ARRIVAL_HALF_WIDTH=MODEL.ARRIVAL_LENGTH*YARD_METRE_SCALE/2;
const PASSING_TRACK=Object.freeze({platformEnd:ARRIVAL_HALF_WIDTH,platformWidth:PLATFORM_WIDTH,mainY:9,sidingY:22,
  ramp:(22-9)*TURNOUT_RUN});
const PVG12_FIELD=Object.freeze({mainTracks:[-9,9],bypassTracks:[-22,22],bufferX:150,
  bypass:Object.freeze({platformEnd:ARRIVAL_HALF_WIDTH,mainY:9,sidingY:22,ramp:(22-9)*TURNOUT_RUN})});
const HQ_FIELD = Object.freeze({
  // 原图逆时针横向展开：北左南右、西下东上；数组仍按西→东排列。
  tracks: [45,27,9,-9,-27],
  throughTracks: [27,9,-9,-27],
  platforms: [36,18,0,-18,-36],
  sidingStart: -ARRIVAL_HALF_WIDTH, sidingEnd: ARRIVAL_HALF_WIDTH, sidingY: 45, adjacentY: 27,
  north: [[-340,27,-304,9],[-340,-27,-304,-9],
    [-268,9,-232,-9],[-268,-9,-232,9],
    [-196,9,-160,27],[-196,-9,-160,-27]],
  south: [[160,27,196,9],
    [232,9,268,-9],[232,-9,268,9],
    [304,9,340,27],[304,-9,340,-27],[304,-27,340,-9]],
});
const YARD_CROSSOVERS = Object.freeze({
  0: { type: 'scissors', end: 'east', x0: 232, x1: 268, y0: -9, y1: 9 },
  2: { type: 'single', end: 'west', x0: -213, x1: -177, y0: 9, y1: -9 },
  3: { type: 'single', end: 'east', x0: 186, x1: 222, y0: -9, y1: 9 },
  4: { type: 'single', end: 'east', x0: 177, x1: 213, y0: 9, y1: -9 },
  5: { type: 'scissors', end: 'east', x0: 109, x1: 145, y0: -9, y1: 9 },
});

function hongqiaoTrackSegments() {
  const f = HQ_FIELD, hw = YS[0].halfW, ramp = Math.abs(f.adjacentY-f.sidingY)*TURNOUT_RUN;
  return [...f.throughTracks.map(y => [-hw,y,hw,y]),
    [f.sidingStart-ramp,f.adjacentY,f.sidingStart,f.sidingY],
    [f.sidingStart,f.sidingY,f.sidingEnd,f.sidingY],
    [f.sidingEnd,f.sidingY,f.sidingEnd+ramp,f.adjacentY], ...f.north, ...f.south];
}

function passingTrackSegments(dir,p=PASSING_TRACK) {
  const sign=dir==='down'?-1:1,e=p.platformEnd;
  return [[-e - p.ramp, sign * p.mainY, -e, sign * p.sidingY],
    [-e, sign * p.sidingY, e, sign * p.sidingY],
    [e, sign * p.sidingY, e + p.ramp, sign * p.mainY]];
}

// PVG12停站车走岛式站台两侧；外侧两线仅绕行，不改变停站/折返径路。
function pvg12TrackSegments() {
  return [...PVG12_FIELD.mainTracks.map(y=>[-YS[6].halfW,y,PVG12_FIELD.bufferX,y]),
    ...passingTrackSegments('down',PVG12_FIELD.bypass),...passingTrackSegments('up',PVG12_FIELD.bypass)];
}

function crossoverSegments(si) {
  const c = YARD_CROSSOVERS[si];
  if (!c) return [];
  const out = [[c.x0, c.y0, c.x1, c.y1]];
  if (c.type === 'scissors') out.push([c.x0, c.y1, c.x1, c.y0]);
  return out;
}

/* ---------- 布局计算（站距按 √km 缩放，区间展开以便辨认500米分格） ---------- */
const YGEO = (() => {
  const gapW = d => 2 * (46 + 46 * Math.sqrt(d));
  const cx = [];
  for (let i = 0; i < YS.length; i++) {
    if (i === 0) cx.push(YS[0].halfW + 40);
    else cx.push(cx[i - 1] + YS[i - 1].halfW + gapW(YS[i].km - YS[i - 1].km) + YS[i].halfW);
  }
  const total = cx[cx.length - 1] + YS[YS.length - 1].halfW + 280;   // 右侧留后通段延伸
  return { cx, total, gapW };
})();

/* km → 虚拟 x（分段线性，以车站中心为锚点） */
function stationExtent(si,east) {
  const c=YARD_CROSSOVERS[si];
  return Math.max(YS[si].halfW,c?(east?c.x1+12:-c.x0+12):0);
}
function stationOffsetX(si,metres) {
  const sign=metres>=0?1:-1,d=Math.abs(metres),half=MODEL.ARRIVAL_LENGTH/2;
  if(d<=half) return metres*YARD_METRE_SCALE;
  return sign*(ARRIVAL_HALF_WIDTH+(stationExtent(si,sign>0)-ARRIVAL_HALF_WIDTH)*(d-half)/(MODEL.STATION_ZONE-half));
}
function yardEntrySignalX(si,dir) {
  const sign=dir==='down'?1:-1;
  return YGEO.cx[si]-sign*(stationExtent(si,sign<0)+12);
}
function kmToX(km) {
  const cx = YGEO.cx;
  if (km <= YS[0].km) return cx[0];
  for (let i = 0; i < YS.length - 1; i++) {
    if (km <= YS[i + 1].km) {
      // 中央400m到发线采用统一米制比例，200m站台居中；咽喉与区间另行压缩。
      const a = YS[i].km, b = YS[i + 1].km, z = MODEL.STATION_ZONE / 1000;
      const east=stationExtent(i,true),west=stationExtent(i+1,false);
      if (km < a + z) return cx[i] + stationOffsetX(i,(km-a)*1000);
      if (km > b - z) return cx[i + 1] + stationOffsetX(i+1,(km-b)*1000);
      return cx[i] + east + (cx[i + 1] - west - cx[i] - east) * (km - a - z) / (b - a - 2 * z);
    }
  }
  return cx[cx.length - 1];
}

/* 某 x 属于哪个站场区间（不在站内返回 -1） */
function zoneOf(x) {
  for (let i = 0; i < YS.length; i++) {
    if (Math.abs(x - YGEO.cx[i]) <= YS[i].halfW) return i;
  }
  return -1;
}

/* ---------- 站内股道径路（列车走行 & 进路光带共用） ----------
 * side 仅在单线区段（度假区起）有意义
 * ------------------------------------------------------------ */
function laneYAt(stIdx, dir, x, side,skipStops=[]) {
  const S = YS[stIdx], cx = YGEO.cx[stIdx], hw = S.halfW, k = S.kind;
  const yD = YG.yDown, yU = YG.yUp;
  if (k === 'pass4') {
    // 显示、列车位置与光带共用到发线几何，防止只改底图造成脱轨。
    const yMain = dir === 'down' ? yD : yU;
    if(skipStops.includes(stIdx)) return yMain;
    for (const [a, b, c, d] of passingTrackSegments(dir)) {
      if (x - cx >= a && x - cx <= c) return b + (d - b) * (x - cx - a) / (c - a);
    }
    return yMain;
  }
  if (k === 'sln4') {
    // 三林南：岛式站台紧贴正线，停站列车走正线（不做侧线过渡）
    return dir === 'down' ? yD : yU;
  }
  if (k === 'termH') {
    // 图定模型交替使用中间两股（±9）；南端中间渡线与背景拓扑共用端点。
    const xw0 = cx + YARD_CROSSOVERS[0].x0, xw1 = cx + YARD_CROSSOVERS[0].x1;
    const yh = YG.hqLane;
    if (x >= xw1) return dir === 'down' ? yD : yU;
    if (dir === 'down') {                              // 出发（向东）
      if (side === 2) {                                // 自发 +7 的车次：东行经渡线转 -7
        if (x <= xw0) return yh;
        if (x >= xw1) return -yh;
        return yh + (-2 * yh) * (x - xw0) / (xw1 - xw0);
      }
      return -yh;
    }
    if (side === 1) {                                  // 到达 -7 的车次：西行经渡线 +7→-7
      if (x >= xw1) return yh;
      if (x <= xw0) return -yh;
      return yh + (-2 * yh) * (xw1 - x) / (xw1 - xw0);
    }
    return yh;                                         // 到达 +7：直进
  }
  // 度假区—浦东区段：**两条单线双向线**——每条线只承担一个往返（去程东行、返程西行分别落在不同线），
  // 由度假区东侧渡线完成"进线/出线"，从而同一条线上不会同时出现对向列车。
  if (k === 'djq') {
    const xa = cx + YARD_CROSSOVERS[5].x0, xb = cx + YARD_CROSSOVERS[5].x1;
    const yMain = dir === 'down' ? yD : yU;            // 西端：站内正线（下行走上股、上行走下股）
    const yLine = side === 1 ? yD : yU;                // 东端：区段线（按本车次侧别）
    if (x <= xa) return yMain;
    if (x >= xb) return yLine;
    return yMain + (yLine - yMain) * (x - xa) / (xb - xa);
  }
  if (k === 'termP') {
    // 浦东终端：车停在**到达股道**原地换端，出站后仍走同一条线（往返同线、不换线）
    // ⇒ 上下行在浦东端取同一股道值，避免"发车瞬间跳到对侧股道再过渡回来"。
    return side === 1 ? yD : yU;
  }
  return dir === 'down' ? yD : yU;
}
/* 组合径路：段内按站点上下文逐段取股道 */
function pathYAt(x, dir, side, fromSi, toSi,skipStops=[]) {
  const z = zoneOf(x);
  if (z >= 0) return laneYAt(z, dir, x, side,skipStops);
  // 单线区段（度假区→浦东）：按侧别（含东侧渡线窗口）
  if (x > YGEO.cx[5] + YS[5].halfW && x < YGEO.cx[6] - YS[6].halfW) return laneYAt(5, dir, x, side);
  // 区间：接近 toSi 站端（站外 48 内）时仍按 toSi 上下文
  if (Math.abs(x - YGEO.cx[toSi]) <= YS[toSi].halfW + 48) return laneYAt(toSi, dir, x, side,skipStops);
  if (Math.abs(x - YGEO.cx[fromSi]) <= YS[fromSi].halfW + 8) return laneYAt(fromSi, dir, x, side,skipStops);
  return dir === 'down' ? YG.yDown : YG.yUp;
}

/* 该车底是否已"转交"给后续车次（折返中 / 已开下班 / 全日收车）；
 * 若是，则本车次不再以「终到留驻」形态画在股道上，避免与已发车的后续车次在同一位置重叠。 */
function setMovedOn(state, svc, id) {
  const sst = svc.set ? state.sets[svc.set] : null;
  if (!sst) return false;
  if (sst.state === 'turn') return !!(sst.from && sst.from.id === id);
  if (sst.state === 'run') return !!(sst.cur && sst.cur.id !== id);
  if (sst.state === 'done') return !!(sst.last && sst.last.id !== id);
  return false;
}

/* ---------- 列车布点 ---------- */
function trainKmToX(km,nextSi,dir) {
  const x=kmToX(km);
  if(!Number.isInteger(nextSi)) return x;
  const sign=dir==='down'?1:-1,d=sign*(YS[nextSi].km-km),stop=MODEL.SIGNAL_STOP_OFFSET/1000;
  const stopX=kmToX(YS[nextSi].km-sign*stop),desired=yardEntrySignalX(nextSi,dir)-sign*12;
  const padding=Math.max(0,sign*(stopX-desired));
  if(!padding || d<=0) return x;
  // 物理里程仍由引擎决定；压缩配线在信号灯前留出车头可辨认的间距。
  // 平滑覆盖足够长的接近段，避免停稳/放行时跳位置或显示倒退。
  const span=MODEL.SKIP_APPROACH-stop,slope=Math.abs(kmToX(YS[nextSi].km-sign*MODEL.SKIP_APPROACH)-stopX)/span;
  const radius=stop+Math.max(span,2*padding/Math.max(slope,1e-6));
  const weight=d>=stop?Math.max(0,(radius-d)/(radius-stop)):d/stop;
  return x-sign*padding*weight;
}
function yardPlacements(state, t) {
  const out = [];
  const cx = YGEO.cx;
  const hqSideD = j => (j % 2 === 0) ? 1 : 2;   // 下行 S_j 的虹桥折返股道（-7=1 / +7=2）
  const hqSideU = k => (k % 2 === 1) ? 1 : 2;   // 上行 N_k 的虹桥折返股道
  for (const id in state.svcState) {
    const st = state.svcState[id];
    const svc = st.svc;
    let side = 1;
    if (svc.dir === 'down') side = sideOfDown(downSeq(id));
    else side = sideOfUp(upSeq(id));

    if (st.phase === 'run') {
      const seg = st.seg;
      const x = seg.kind==='run'?trainKmToX(seg.km,seg.nextSi,svc.dir):kmToX(seg.km);
      const fromSi = seg.si;
      // 虹桥站内按折返股道（-7/+7 交替），其余按区段侧别
      let laneSide = side;
      if (seg.si === 0 || seg.nextSi === 0) laneSide = svc.dir === 'down' ? hqSideD(downSeq(id)) : hqSideU(upSeq(id));
      const y = pathYAt(x, svc.dir, laneSide, fromSi, seg.kind === 'run' ? seg.nextSi : seg.si,st.skipStops||[]);
      let hold = null;
      const h = (state.holds || []).find(h => h.svc === id && t < h.at && t >= (h.begin??h.at-h.w));
      if (h) hold = h;
      out.push({
        id, kind: seg.kind === 'dwell' ? 'dwell' : 'run', x, y, dir: svc.dir, side,
        delay: st.delay, svc, fromSi, toSi: seg.kind === 'run' ? seg.nextSi : seg.si, km: seg.km, hold, routeSide: laneSide,skipStops:st.skipStops||[],
      });
    } else if (st.phase === 'pre' && st.originEntry<=t) {
      // 始发端停放显示：① 前夜停放浦东的 C6/C7（N067/N068，开台即在浦东站台）；② 虹桥出库（起飞前 10 min）
      // 其余待发由两端折返监视（turn）覆盖，避免同一物理列车重复显示
      const sst = svc.set ? state.sets[svc.set] : null;
      if (!sst || sst.state === 'idle') {
        const si = svc.dir === 'down' ? 0 : 6;
        const x = si === 0 ? cx[0] : cx[6];
        let y;
        if (si === 0) y = hqSideD(downSeq(id)) === 1 ? -YG.hqLane : YG.hqLane;
        else y = (side === 1 ? YG.yDown : YG.yUp);
        out.push({ id, kind: 'pre', x, y, dir: svc.dir, side, delay: 0, svc, fromSi: si, toSi: si, until: st.depAct, night: !!svc.overnight });
      }
    } else if (st.phase === 'done' && !setMovedOn(state, svc, id)
      // 终到留驻：S065/S066 无返程 ⇒ 浦东端留驻过夜（显示 10 min）；其余车次折返，仅留 90 s
      && (svc.dir === 'down' && downSeq(id) >= 65 || st.endAct + 90 > t)) {
      // 终到后短暂留驻（末班留驻过夜显示 10 min，其余 90 s）
      const si = svc.ev[6].si;
      const x = si === 6 ? cx[6] : cx[0];
      let y;
      if (si === 6) y = side === 1 ? YG.yDown : YG.yUp;
      else y = hqSideU(upSeq(id)) === 1 ? -YG.hqLane : YG.hqLane;
      out.push({ id, kind: 'parked', x, y, dir: svc.dir, side, delay: st.delay, svc, fromSi: si, toSi: si });
    }
  }
  // 折返中的车：**不离开线路**——停在它到达的那条股道上（原地换端），样式与在途车一致；
  // 同时最多两列在浦东（间隔 15′、停留 21′），侧别交替 ⇒ 分占两条股道，互不干扰
  for (let s = 1; s <= CFG.N_SETS; s++) {
    const sst = state.sets[s];
    if (!sst || sst.state !== 'turn') continue;
    const arr = sst.from;                 // 到达车次（浦东=Sxxx / 虹桥=Nxxx）
    const dep = sst.to;                   // 将开出的车次
    const at = sst.at;
    let y, side;
    if (at === 0) {
      side = hqSideU(upSeq(arr.id));                       // 虹桥：到达股道（= 将发车股道）
      y = side === 1 ? -YG.hqLane : YG.hqLane;
    } else {
      side = sideOfDown(downSeq(arr.id));                  // 浦东：到达股道
      y = side === 1 ? YG.yDown : YG.yUp;
    }
    out.push({
      id: arr.id, kind: 'turn',
      x: at === 0 ? cx[0] : cx[6], y,
      dir: arr.dir, side, delay: 0, svc: arr,
      fromSi: at, toSi: at, until: sst.until, since: sst.since,
      turn: { at, set: s, from: arr.id, to: dep.id },
    });
  }
  // 同股道上的待发/留驻多列车：按发车先后前后错开停靠（避免图形重叠）
  const parkG = {};
  for (const p of out) {
    if (p.kind !== 'pre' && p.kind !== 'parked') continue;
    const key = p.fromSi + '|' + p.y.toFixed(0);
    (parkG[key] = parkG[key] || []).push(p);
  }
  Object.values(parkG).forEach(g => {
    if (g.length < 2) return;
    g.sort((a, b) => (a.until || 0) - (b.until || 0));
    g.forEach((p, i) => { p.x += (i - (g.length - 1) / 2) * 100; });
  });

  return out;
}

