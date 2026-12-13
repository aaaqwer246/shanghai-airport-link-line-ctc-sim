/* 微信公众号：Guillaume的工作间 */
/* 画布公共工具与列车运行图。站场配线见 yard.js。 */
'use strict';

const GRAPH_LIGHT = Object.freeze({
  bg: '#04070c',
  plot: '#e4ecee',
  grid: '#a3b9b8',
  gridMinor: '#cddadb',
  axis: '#314c56',
  dim: '#4f676f',
  text: '#253c45',
  down: '#357457',
  up: '#af4e51',
  delay: '#c33333',
  hold: '#8b6500',
  now: '#ba3030',
  sel: '#182f99',
  band: 'rgba(251,191,36,0.045)',
  bandEdge: 'rgba(251,191,36,0.35)',
  bandText: '#805d12',
  single: 'rgba(251,191,36,.4)',
  border: '#1e3050',
});
const GRAPH_DARK = Object.freeze({
  ...GRAPH_LIGHT, bg: '#100f11', plot: '#100f11',
  grid: '#465358', gridMinor: '#272e32', axis: '#dce4e2',
  dim: '#a3b5b9', text: '#eceee9', down: '#8ed49e', up: '#de9295',
  delay: '#ff6666', hold: '#e8c773', now: '#ff9b61', sel: '#96baff',
  band: 'rgba(232,199,115,.035)', bandEdge: 'rgba(232,199,115,.4)',
  bandText: '#d8bc76', single: 'rgba(232,199,115,.4)', border: '#71858c',
});
let COL = GRAPH_DARK;
function setGraphTheme(theme) { COL = theme === 'light' ? GRAPH_LIGHT : GRAPH_DARK; }
const SET_COLORS = ['rgba(74,222,128,.6)', 'rgba(56,189,248,.6)', 'rgba(250,204,21,.6)', 'rgba(244,114,182,.6)', 'rgba(167,139,250,.6)', 'rgba(251,146,60,.6)'];

function fitCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* 列车运行图（时距图） */
const GRAPH_PAD = { l: 128, t: 30, r: 14, b: 16 };
const MAXKM = 58.652;

function drawGraph(canvas, state, view, opts) {
  const { ctx, w, h } = fitCanvas(canvas);
  const pad = GRAPH_PAD;
  const pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
  const X = t => pad.l + (t - view.t0) / (view.t1 - view.t0) * pw;
  const Y = km => pad.t + km / MAXKM * ph;

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = COL.plot; ctx.fillRect(0, 0, w, h);

  // ---- 时间网格 ----
  const span = view.t1 - view.t0;
  const step = span > 6 * 3600 ? 3600 : span > 3 * 3600 ? 1800 : span > 1.6 * 3600 ? 900 : span > 45 * 60 ? 600 : 300;
  const minor = step >= 900 ? 300 : 60;
  ctx.textAlign = 'center'; ctx.font = '10px Consolas, monospace';
  for (let t = Math.ceil(view.t0 / minor) * minor; t <= view.t1; t += minor) {
    const x = X(t), major = t % step === 0;
    ctx.strokeStyle = major ? COL.grid : COL.gridMinor;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, h - pad.b); ctx.stroke();
    if (major && span <= 10 * 3600) {
      ctx.fillStyle = COL.dim;
      ctx.fillText(fmtHM(t), x, pad.t - 10);
    }
  }
  if (span > 10 * 3600) {
    for (let t = Math.ceil(view.t0 / 3600) * 3600; t <= view.t1; t += 3600) {
      ctx.fillStyle = COL.dim; ctx.fillText(fmtHM(t), X(t), pad.t - 10);
    }
  }

  // ---- 单线区段带 ----
  const yA = Y(STATIONS[5].km), yB = Y(STATIONS[6].km);
  ctx.fillStyle = COL.band;
  ctx.fillRect(pad.l, yB, pw, yA - yB);
  ctx.strokeStyle = COL.bandEdge;
  ctx.setLineDash([5, 5]); ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(pad.l, yB); ctx.lineTo(w - pad.r, yB); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = COL.bandText; ctx.textAlign = 'left'; ctx.font = '10px "Microsoft YaHei", sans-serif';
  ctx.fillText(`单线往返区段 · 两侧线路交替（${STATIONS[5].name} → ${STATIONS[6].name}）`, pad.l + 8, yB + 13);

  // ---- 车站横线 ----
  for (const s of STATIONS) {
    const y = Y(s.km);
    ctx.strokeStyle = s.single ? COL.single : COL.grid;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
    ctx.fillStyle = COL.axis;
    ctx.textAlign = 'right'; ctx.font = '11px "Microsoft YaHei", sans-serif';
    ctx.fillText(s.short, pad.l - 10, y + 4);
    ctx.fillStyle = COL.dim; ctx.font = '9px Consolas, monospace';
    ctx.fillText(s.km.toFixed(2) + 'km', pad.l - 10, y + 16);
  }

  // 曲线只在绘图区内显示，保留左侧站名和顶部时间刻度。
  ctx.save();ctx.beginPath();ctx.rect(pad.l,pad.t,pw,ph);ctx.clip();
  // ---- 车底接续线 ----
  if (opts.chains) {
    const bySet = {};
    for (const id in state.svcState) {
      const st = state.svcState[id];
      if (!st.svc.set || st.svc.set > CFG.N_SETS) continue;
      (bySet[st.svc.set] = bySet[st.svc.set] || []).push(st);
    }
    ctx.globalAlpha = 0.9;
    for (const s in bySet) {
      const arr = bySet[s].sort((a, b) => a.depAct - b.depAct);
      ctx.strokeStyle = SET_COLORS[(s - 1) % 6]; ctx.lineWidth = 1.1; ctx.setLineDash([3, 3]);
      for (let k = 0; k + 1 < arr.length; k++) {
        const a = arr[k], b = arr[k + 1];
        if (!Number.isFinite(a.endAct) || !Number.isFinite(b.depAct) || a.endAct < view.t0 - 200 || b.depAct > view.t1 + 200) continue;
        const y = Y(STATIONS[a.svc.ev[6].si].km);
        ctx.beginPath(); ctx.moveTo(X(a.endAct), y); ctx.lineTo(X(b.depAct), y); ctx.stroke();
      }
    }
    ctx.setLineDash([]); ctx.globalAlpha = 1;
  }

  // ---- 列车线 ----
  const hl = opts.hoverSvc, sel = opts.selSvc;
  for (const id in state.svcState) {
    const st = state.svcState[id];
    const svc = st.svc;
    if (st.endAct < view.t0 - 300 || st.depAct > view.t1 + 300) continue;
    const pts = [];
    st.events.forEach((e, j) => {
      const km = STATIONS[svc.ev[j].si].km;
      if(Number.isFinite(e.arr)) pts.push([e.arr,km]);
      if(Number.isFinite(e.dep)) pts.push([e.dep,km]);
    });
    const isSel = id === sel, isHover = id === hl;
    let color = st.delay > 30 ? COL.delay : (svc.dir === 'down' ? COL.down : COL.up);
    ctx.strokeStyle = color;
    ctx.lineWidth = isSel ? 2.6 : isHover ? 2.2 : (st.delay > 30 ? 1.9 : 1.35);
    ctx.globalAlpha = isSel || isHover ? 1 : 0.88;
    if (isSel) { ctx.shadowColor = color; ctx.shadowBlur = 7; }
    ctx.beginPath();
    let started = false;
    for (const [tt, km] of pts) {
      const x = X(tt), y = Y(km);
      if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;
  }

  ctx.restore();
  // ---- 现在线 ----
  if (state.t >= view.t0 && state.t <= view.t1) {
    const x = X(state.t);
    ctx.strokeStyle = COL.now; ctx.lineWidth = 1.4;
    ctx.shadowColor = COL.now; ctx.shadowBlur = 6;
    ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, h - pad.b); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = COL.now; ctx.textAlign = 'center'; ctx.font = 'bold 10px Consolas, monospace';
    ctx.fillText(fmtHMS(state.t).slice(0, 5), x, pad.t - 10);
  }

  ctx.strokeStyle = COL.border; ctx.lineWidth = 1;
  ctx.strokeRect(pad.l + .5, pad.t + .5, pw - 1, ph - 1);
}

/* 运行图命中检测 */
function graphHit(state, view, mx, my, cw, ch) {
  const pad = GRAPH_PAD;
  let best = null, bestD = 7;
  const X = t => pad.l + (t - view.t0) / (view.t1 - view.t0) * (cw - pad.l - pad.r);
  const Y = km => pad.t + km / MAXKM * (ch - pad.t - pad.b);
  for (const id in state.svcState) {
    const st = state.svcState[id];
    const svc = st.svc;
    let prev = null;
    st.events.forEach((e, j) => {
      const km = STATIONS[svc.ev[j].si].km;
      if (prev) {
        const d = segDist(mx, my, X(prev[0]), Y(prev[1]), X(e.arr), Y(km));
        if (d < bestD) { bestD = d; best = id; }
      }
      const d2 = segDist(mx, my, X(e.arr), Y(km), X(e.dep), Y(km));
      if (d2 < bestD) { bestD = d2; best = id; }
      prev = [e.dep, km];
    });
  }
  return best;
}

function segDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const L2 = dx * dx + dy * dy;
  let t = L2 ? ((px - x1) * dx + (py - y1) * dy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  const qx = x1 + t * dx, qy = y1 + t * dy;
  return Math.hypot(px - qx, py - qy);
}

