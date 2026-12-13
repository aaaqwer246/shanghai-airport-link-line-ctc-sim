/* 微信公众号：Guillaume的工作间 */
/* ============================================================
 * 市域机场线 OCC 调度仿真系统 · 数据层
 * 阶段口径：2026-10 现状（7 站 · 15 min 间隔 · 无快车）
 * 时刻表与《市域机场线_现状运行图.pyetgr》逐字段一致（见 _tools/verify_data.py）
 * ============================================================ */
'use strict';

const CFG = {
  DAY_START: 5 * 3600 + 30 * 60,      // 05:30 系统开台
  DAY_END: 23 * 3600 + 0,             // 23:00 运营结束
  FIRST_DOWN: 5 * 3600 + 45 * 60,     // 虹桥首班 05:45 发
  FIRST_UP: 6 * 3600 + 0,             // 浦东首班 06:00 发
  HEADWAY: 15 * 60,                   // 行车间隔 15 min
  N_EACH: 66,                         // 每方向 66 趟（全日 132 趟）
  TURN_PV: 6 * 60,                    // 浦东端折返 6 min（用户给定 5 min；时刻表推得 06:24 到 → N069 06:30 发）
  TURN_HQ: 20 * 60,                   // 虹桥端折返 20 min（N069 07:10 到 → S008 07:30 发）
  N_SETS: 7,                          // 运用车底 7 组（一圈 105 min = 7×15）
  SECTION_FROM: 5,                    // 度假区—浦东 两线交替运用区段：度假区(idx5) → 浦东(idx6)
};

// 下列均为动力学/显示假设，不是实际车辆、轨道电路或联锁配置。
const MODEL = Object.freeze({
  MAX_SPEED: 160 / 3.6, ACCEL: .8, BRAKE: .85,
  TURNOUT_SPEED: 45 / 3.6, TURNOUT_ZONE: 300,
  // 虹桥南端中间渡线：按现有咽喉投影把图内232—268换算为站中心外约249—262m，非实测里程。
  HQ_TURNOUT_START: 200 + (232 - 100) / 2.7, HQ_TURNOUT_END: 200 + (268 - 100) / 2.7,
  DJQ_TURNOUT_START: 200 + (109 - 100) / .57, DJQ_TURNOUT_END: 200 + (145 - 100) / .57,             // 东侧渡线按现有站场投影换算；与yard.js的109—145坐标一致。
  PLATFORM_SPEED: 80 / 3.6, PLATFORM_LENGTH: 200, ARRIVAL_LENGTH: 400,
  RECOVERY_DWELL: 45, SKIP_APPROACH: 1.6,
  RECOVERY_TURN_HQ: 5*60, BLOCK_RELEASE: 60, SIGNAL_STOP_OFFSET: 320,
  MIN_HEADWAY: 180, BLOCK_STOP_MARGIN: 20, EMERGENCY_BRAKE: 1.2,
  TRAIN_LENGTH: 200.5, BLOCK_LENGTH: 500, STATION_ZONE: 300,
  ROUTE_PREPARE: 60, ROUTE_APPROACH: 2.4, DOOR_CONFIRM: 3,
});

// 按站间顺序设置默认限速；上下行分别复制，后续调整互不影响。
const DEFAULT_SECTION_LIMITS = Object.freeze([120,160,160,160,160,160]);

const STATIONS = [
  { name: '虹桥2号航站楼', short: '虹桥2号航站楼', km: 0.000, tracks: 2, layout: '市域场四股贯通＋外侧绕行 · 本模型使用中间两股', note: '完整站台与咽喉按本地配线图显示；运营股道分配未核实', tb: 'hq' },
  { name: '中春路', short: '中春路', km: 5.200, tracks: 2, layout: '地面二层侧式 · 2线 · 无配线', note: '换乘 9 号线' },
  { name: '景洪路', short: '景洪路', km: 19.890, tracks: 4, layout: '地下四层侧式 + 越行 · 4线', note: '支持快车越行（现状未启用）· 换乘 15 号线' },
  { name: '三林南', short: '三林南', km: 24.880, tracks: 4, layout: '地下双岛式 · 4线', note: '南站支线预留接入（未实施）· 换乘 19 号线（在建）' },
  { name: '康桥东', short: '康桥东', km: 37.400, tracks: 4, layout: '地下二层侧式 + 越行 · 4线', note: '支持快车越行（现状未启用）· 换乘 21 号线（在建）' },
  { name: '上海国际旅游度假区', short: '上海国际旅游度假区', km: 43.630, tracks: 2, layout: '地下二层侧式 · 2线 · 东侧渡线', note: '单线往返区段起点 · 东侧渡线完成往返换侧', single: true },
  { name: '浦东1号2号航站楼', short: '浦东1号2号航站楼', km: 58.652, tracks: 4, layout: '地下二层岛式 + 越行 · 4线 · 无折返配线', note: '折返利用站台原地换端 · 换乘 2 号线 / 磁浮线', tb: 'pv' },
];

/* 到/发站时刻偏移（秒，相对本车始发时刻；末站 arr 即终到） */
const DOWN_PAT = [[0, 0], [240, 300], [780, 840], [1020, 1080], [1500, 1560], [1860, 1920], [2340, 2340]];
const UP_PAT = [[0, 0], [480, 540], [780, 840], [1260, 1320], [1500, 1560], [2040, 2100], [2400, 2400]];

/* ---------- 构建全日车次 ---------- */
function buildServices() {
  const list = [];
  const mk = (id, dir, k, pat) => {
    const dep = (dir === 'down' ? CFG.FIRST_DOWN : CFG.FIRST_UP) + k * CFG.HEADWAY;
    // 按【运行方向顺序】组织车站：下行=虹桥→浦东(0..6)，上行=浦东→虹桥(6..0)
    const order = dir === 'down' ? [0, 1, 2, 3, 4, 5, 6] : [6, 5, 4, 3, 2, 1, 0];
    const ev = order.map((si, j) => ({
      si,
      arr: dep + pat[j][0],
      dep: dep + pat[j][1],
    }));
    return {
      id, dir, k,
      depAbs: dep,
      ev,                       // 站序为运行方向顺序
      pat,
      endAbs: dep + pat[6][1],
      set: 0, setSeq: 0,
    };
  };
  for (let k = 0; k < CFG.N_EACH; k++) list.push(mk(`S${String(k + 1).padStart(3, '0')}`, 'down', k, DOWN_PAT));
  for (let k = 0; k < CFG.N_EACH; k++) list.push(mk(`N${String(67 + k).padStart(3, '0')}`, 'up', k, UP_PAT));

  const byId = {}; list.forEach(t => byId[t.id] = t);
  // 车底：下行 i → 上行 (68+i) → 下行 (i+7)；set = ((i-1)%7)+1（7 组，一圈 105′）
  const mod7 = n => ((n % 7) + 7) % 7;
  for (let i = 1; i <= 66; i++) byId[`S${String(i).padStart(3, '0')}`].set = mod7(i - 1) + 1;
  for (let k = 67; k <= 132; k++) byId[`N${String(k).padStart(3, '0')}`].set = mod7(k - 62) + 1;
  // setSeq：同车底内按时间排序
  const bySet = {};
  list.forEach(t => { if (t.set) (bySet[t.set] = bySet[t.set] || []).push(t); });
  Object.values(bySet).forEach(arr => {
    arr.sort((a, b) => a.depAbs - b.depAbs);
    arr.forEach((t, idx) => t.setSeq = idx);
  });
  // 前夜停放浦东（06:00 / 06:15 两班上行，为 C6/C7 首班）——仅用于显示标注
  // ⛔ N069（06:30 发）不是前夜停放车：它就是 S001 到浦东后的返程（同为 C1，05:45 发、06:24 到）
  ['N067', 'N068'].forEach(id => { byId[id].overnight = true; });

  list.sort((a, b) => a.depAbs - b.depAbs);
  return { list, byId };
}

/* 下行车次序号（1..66） */
function downSeq(id) { return id[0] === 'S' ? parseInt(id.slice(1), 10) : 0; }
/* 上行车次序号（67..132） */
function upSeq(id) { return id[0] === 'N' ? parseInt(id.slice(1), 10) : 0; }
/* 浦东折返从 S_i 接续至 N(68+i)。下行接续查询另供既有虹桥接车约束使用。 */
function upOfDownSeq(i) { return i >= 1 && i <= 64 ? `N${String(68 + i).padStart(3, '0')}` : null; }
function downOfUpSeq(k) { return k >= 69 && k <= 127 ? `S${String(k - 61).padStart(3, '0')}` : null; }
/* 度假区—浦东交替使用两股，浦东原地换端，去程与对应返程共用一股。 */
function sideOfDown(i) { return i % 2 === 1 ? 1 : 2; }
function sideOfUp(k) {
  // 浦东端无渡线 ⇒ 去程与返程走同一条线、停同一条股道（浦东折返仅 6′，站上同时最多 1 列车，无股道压力）
  // 正常交路的上行是 S_i 的返程 ⇒ k = 68+i ≥ 69；k = 67/68 为前夜停放的两班（无去程前序）
  if (k >= 69) return sideOfDown(k - 68);
  // N067（06:00 发）走下侧线、N068（06:15 发）走上侧线：既分占两条股道，又避开各自时段内
  // 相向而来的下行车（N068 若走下侧线，会与 06:16 进入区段的 S001 顶头）
  return k === 67 ? 1 : 2;
}

/* ---------- 工具 ---------- */
function fmtHM(t) { if(!Number.isFinite(t)) return '—'; t = ((t % 86400) + 86400) % 86400; const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; }
function fmtHMS(t) { if(!Number.isFinite(t)) return '—'; t = ((t % 86400) + 86400) % 86400; const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = Math.floor(t % 60); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`; }
function fmtOff(sec) { if(!Number.isFinite(sec)) return '—'; sec = Math.max(0, Math.round(sec)); const m = Math.floor(sec / 60), s = sec % 60; return `${m}:${String(s).padStart(2, '0')}`; }
function fmtDelay(sec) { if (Math.abs(sec) < 30) return '正点'; const sign = sec > 0 ? '+' : '−'; sec = Math.abs(sec); const m = Math.floor(sec / 60), s = Math.round(sec % 60); return s ? `${sign}${m}′${String(s).padStart(2, '0')}″` : `${sign}${m}′`; }

// 用户确认的仿真显示编号：SM + 三位车底号 + 三位交路趟序（从001起）。
// 保留S/N内部键，避免改动车底接续、指令和重放索引；此规则不是现场编码规范。
function displayServiceCode(svc) {
  return svc ? 'SM'+String(svc.set).padStart(3,'0')+String(svc.setSeq+1).padStart(3,'0') : '—';
}
function displayServiceText(text,byId) {
  return String(text).replace(/\b[SN]\d{3}\b/g,id=>byId[id]?displayServiceCode(byId[id]):id);
}
