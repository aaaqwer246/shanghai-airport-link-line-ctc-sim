/* 微信公众号：Guillaume的工作间 */
/* ============================================================
 * 机场联络线 行车调度指挥系统 · 界面主程序
 * ============================================================ */
'use strict';

const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));

const app = {
  sim: null,
  tab: 'yard',
  yardView: { zoom: 1, px: 0, py: 0 },     // 站场图 视图
  yardMainView: { zoom: 1, px: 0, py: 0 }, // 保留上屏原配线视图
  activeYardPanel: 'detail',
  yardStation: 0,                         // 下屏显示的车站
  graphView: { t0: 0, t1: 0 },
  span: 2.6 * 3600,
  followMode: true,
  chainsOn: true,
  selSvc: null,
  selStation: -1,
  hoverSvc: null,
  lastFrame: 0,
  lastState: null,
  frameDirty: true,
  yardHits: { trains: [], stations: [] },
  yardLabelOffsets: {},                 // 手动车次窗偏移，按屏幕、车站及车次分别保存
  modalPosition: null,
  modalDrag: null,
  drag: null,
  acc: { hdr: -1e9, train: -1e9, alarm: -1e9, modal: -1e9 },
  speed: 1,
};

/* ---------------- 工具 ---------------- */
function statusText(st, t) {
  const svc = st.svc;
  if (st.phase === 'pre') {
    const until = st.depAct - t;
    return until <= 60 * 60 ? `待发 ${fmtHM(st.depAct)}` : `未始发`;
  }
  if (st.phase === 'done') return `终到 ${STATIONS[svc.ev[6].si].short}`;
  const seg = st.seg;
  if (!seg) return '运行中';
  if (seg.kind === 'dwell') return `${['限速停车','调度扣车','紧急停车'].includes(seg.action)?seg.action:seg.waitingForTime ? '待点' : '停站'} ${STATIONS[seg.si].short}`;
  if (seg.action.includes('信号停车')) return `${STATIONS[seg.si].short} → ${STATIONS[seg.nextSi].short} · 信号前待避`;
  return `${STATIONS[seg.si].short} → ${STATIONS[seg.nextSi].short}`;
}
function nextStop(st, t) {
  for (let j = 0; j < st.events.length; j++) {
    const e = st.events[j];
    if (e.arr > t) return { si: e.si, arr: e.arr, dep: e.dep, j };
  }
  return null;
}
function dirText(svc) { return svc.dir === 'down' ? `下行 · ${STATIONS[0].name}→${STATIONS[6].name}` : `上行 · ${STATIONS[6].name}→${STATIONS[0].name}`; }
function setText(svc) { return svc.overnight ? '前夜停放' : `C${svc.set}`; }
function phaseText(t) {
  if (t < CFG.FIRST_DOWN) return '运营前 · 出库整备';
  if (t < 22 * 3600 + 55 * 60 + 120) return '运营中';
  return '运营结束';
}

/* ---------------- 主渲染 ---------------- */
function invalidateFrame() { app.frameDirty = true; }
function renderAll(ts) {
  const sim = app.sim;
  const state = sim.buildState(sim.playing?Math.round(sim.time * 20) / 20:sim.time);
  app.lastState = state;
  const t = state.t;
  $$('#sectionLimits select').forEach(select=>{select.value=String(state.sectionLimits[select.dataset.dir][Number(select.dataset.section)]);});

  // 时钟（标题栏 + 仿真时间）
  $('#clock').textContent = fmtHMS(t);
  $('#dateLine').textContent = '方案日 2026-10-08 · ' + phaseText(t);

  if (app.tab === 'yard') {
    const canvas = $('#yardCanvas');
    app.yardHits = drawYard(canvas, state, app.yardView, { selSvc: app.selSvc, station: app.yardStation, mainView: app.yardMainView,labelOffsets:app.yardLabelOffsets,labelDrag:app.drag && app.drag.kind==='label'?app.drag:null }) || { trains: [], stations: [] };
    renderTurnoutList(canvas,app.yardHits);
  } else {
    $('#turnoutList').hidden = true;
    if (app.followMode) {
      let t0 = t - app.span * 0.42;
      t0 = Math.max(CFG.DAY_START - 900, Math.min(CFG.DAY_END + 1200 - app.span, t0));
      app.graphView = { t0, t1: t0 + app.span };
    }
    drawGraph($('#graphCanvas'), state, app.graphView, {
      chains: app.chainsOn, selSvc: app.selSvc, hoverSvc: app.hoverSvc,
    });
  }

  // 播放时节流，暂停操作立即刷新。
  if (!sim.playing || ts - app.acc.hdr > 220) { app.acc.hdr = ts; renderHdr(state); }
  if (!sim.playing || ts - app.acc.train > 120) { app.acc.train = ts; renderTrainList(state); }
  if (!sim.playing || ts - app.acc.alarm > 150) { app.acc.alarm = ts; renderAlarmList(state); }
  if (app.selSvc && $('#modal').classList.contains('on') && (!sim.playing || ts - app.acc.modal > 200)) {
    app.acc.modal = ts; renderModal(state);
  }
  app.frameDirty = false;
}

function renderTurnoutList(canvas,hits) {
  const list = $('#turnoutList');
  const turnouts = hits.detailTurnouts || [];
  list.hidden = turnouts.length === 0;
  if (list.hidden) return;
  const top = canvas.offsetTop + hits.detailTop;
  const position = top + 'px';
  if (list.style.getPropertyValue('--detail-top') !== position) list.style.setProperty('--detail-top',position);

  const rows = [...turnouts].sort((a,b)=>a.id.localeCompare(b.id));
  const markup = rows.map(p=>{
    const status = p.locked?'locked':p.reverse?'reverse':'normal';
    return `<li data-status="${status}">${p.id} ${p.reverse?'反位':'定位'} ${p.locked?'锁闭':'解锁'}</li>`;
  }).join('');
  if (app.turnoutMarkup !== markup) {
    list.firstElementChild.innerHTML = markup;
    app.turnoutMarkup = markup;
  }
  if (list.dataset.station !== String(app.yardStation)) {
    list.dataset.station = app.yardStation;
    list.scrollTop = 0;
  }
}

/* ---------------- 顶栏 / 状态栏 ---------------- */
function renderHdr(state) {
  const k = state.kpi, t = state.t;
  let sysCls = 'ok', sysTxt = 'CTC 推演';
  if (k.holds > 0) { sysCls = 'alert'; sysTxt = `区间待避 ×${k.holds}`; }
  else if (k.delayCount > 0) { sysCls = 'warn'; sysTxt = `晚点列车 ×${k.delayCount}`; }
  else if (k.completed === state.kpi.completedTotal) { sysCls = 'ok'; sysTxt = '运营结束'; }
  const led = $('#ledStatus');
  led.className = 'led ' + sysCls;
  led.querySelector('b').textContent = sysTxt;
  $('#modeLabel').textContent = '离线仿真 · ' + (app.sim.playing ? `运行 ${app.speed}×` : '暂停');

  $('#sbOnline').textContent = k.online;
  $('#sbDone').textContent = k.completed;
  $('#sbHold').textContent = k.holds;
}

/* ---------------- 列车运行信息（右栏） ---------------- */
function renderTrainList(state) {
  const rows = Object.values(state.svcState).filter(st => st.phase === 'run');
  rows.sort((a, b) => a.depAct - b.depAct);
  const container = $('#trainBody');
  const table = container.querySelector('table');
  const body = table.tBodies[0];
  const existing = new Map(Array.from(body.rows, row => [row.dataset.id, row]));
  const activeIds = new Set(rows.map(st => st.svc.id));
  for (const [id, row] of existing) if (!activeIds.has(id)) row.remove();

  rows.forEach((st, index) => {
    const svc = st.svc;
    let row = existing.get(svc.id);
    if (!row) {
      row = document.createElement('tr');
      row.dataset.id = svc.id;
      const code = row.insertCell();
      code.className = 'c-id';
      code.title = `原运行图编号 ${svc.id}`;
      code.textContent = displayServiceCode(svc);
      const direction = document.createElement('i');
      direction.className = `c-dir ${svc.dir}`;
      direction.textContent = svc.dir === 'down' ? '下' : '上';
      code.append(direction);
      const stock = row.insertCell();
      stock.className = 'c-set';
      stock.textContent = setText(svc);
      row.insertCell().className = 'st-run';
      const speed = row.insertCell();
      speed.className = 'c-speed';
      speed.title = '速度为动力学模型推算';
      row.insertCell().className = 'c-pos';
    }
    if (body.rows[index] !== row) body.insertBefore(row, body.rows[index] || null);
    row.classList.toggle('sel', svc.id === app.selSvc);
    const position = statusText(st, state.t);
    const values = [st.seg.action || '运行', String(Math.round(st.seg.speed || 0)), position];
    values.forEach((value, i) => {
      const cell = row.cells[i + 2];
      if (cell.textContent !== value) cell.textContent = value;
    });
    if (row.cells[4].title !== position) row.cells[4].title = position;
  });
  table.hidden = rows.length === 0;
  container.querySelector('.empty-state').hidden = rows.length > 0;
  const count = $('#trainCount');
  const label = `${rows.length} 列`;
  if (count.textContent !== label) count.textContent = label;
}

/* ---------------- 事件日志（右栏） ----------------
 * 只按时间倒序列出真实发生的事件（始发/终到/区段进出/待避/调度指令），
 * 不做人为分级、不做确认流程（那不是仿真能给出的信息）。
 * -------------------------------------------------- */
function evKindName(k) {
  if (k === 'hold') return '待避';
  if (k === 'single') return '区段';
  if (k === 'sys') return '系统';
  if (k === 'arrival') return '到站';
  if (k === 'depart') return '发车';
  if (k === 'pass') return '通过';
  if (k === 'control') return '命令';
  return '运行';
}
function renderAlarmList(state) {
  const t = state.t;
  const list = state.events.filter(e => e.t <= t).slice(0, 120);
  $('#alarmCount').textContent = `${list.length} 条`;
  const html = list.map(e => {
    const k = e.kind;
    return `<div class="alm al-${k}">
      <span class="a-lv">${evKindName(k)}</span>
      <span class="a-t">${fmtHMS(e.t)}</span>
      <span class="a-x">${displayServiceText(e.text,app.sim.byId)}</span>
    </div>`;
  }).join('');
  if (html !== app.alarmMarkup) {
    $('#alarmBody').innerHTML = html;
    app.alarmMarkup = html;
  }
}

/* ---------------- 列车详情弹窗 ---------------- */
function updateModalBody(html) {
  const template=document.createElement('template');template.innerHTML=html;
  // 原位更新内容；保留按钮及其祖先，防止实时刷新吞掉鼠标按下/松开和键盘焦点。
  const sync=(parent,source)=>{
    Array.from(source.childNodes).forEach((next,i)=>{
      const current=parent.childNodes[i];
      if(!current) {parent.appendChild(next.cloneNode(true));return;}
      if(current.nodeType!==next.nodeType || current.nodeName!==next.nodeName) {
        parent.replaceChild(next.cloneNode(true),current);return;
      }
      if(current.nodeType===Node.TEXT_NODE) {
        if(current.nodeValue!==next.nodeValue) current.nodeValue=next.nodeValue;
      } else if(current.nodeType===Node.ELEMENT_NODE) {
        for(const {name} of Array.from(current.attributes)) if(!next.hasAttribute(name)) current.removeAttribute(name);
        for(const {name,value} of Array.from(next.attributes)) if(current.getAttribute(name)!==value) current.setAttribute(name,value);
        sync(current,next);
      }
    });
    while(parent.childNodes.length>source.childNodes.length) parent.lastChild.remove();
  };
  sync($('#modalBody'),template.content);
}
function renderModal(state) {
  const st = state.svcState[app.selSvc];
  if (!st) return;
  const svc = st.svc, t = state.t;
  const set = svc.set;
  const chain = sim0.services.filter(x => x.set === set && x.set !== 0).sort((a, b) => a.depAbs - b.depAbs);
  const idx = chain.findIndex(x => x.id === svc.id);
  const prev = idx > 0 ? chain[idx - 1] : null;
  const next = idx >= 0 && idx + 1 < chain.length ? chain[idx + 1] : null;

  let sides = '';
  if (svc.dir === 'down') {
    const i = downSeq(svc.id);
    const side = sideOfDown(i);
    const cause = i <= 2 ? (i === 1 ? 'N067' : 'N068') : upOfDownSeq(i - 2);
    const causeArr = state.svcState[cause] ? state.svcState[cause].events[1].arr : null;
    sides = `<div class="m-sec"><div class="m-h">单线区段</div>
      <div class="m-kv"><span>占用侧别</span><b>侧${side}</b></div>
      <div class="m-kv"><span>进入时刻</span><b>${fmtHM(st.events[5].dep)}</b></div>
      <div class="m-kv"><span>前序同侧（i-2）</span><b>${cause}${causeArr ? ' 返抵 ' + fmtHM(causeArr) : ''}</b></div>
    </div>`;
  } else {
    // 与布点同一函数取侧（前夜停放两班 N067/N068 无去程前序，不能按 k−68 反推）
    const side = sideOfUp(upSeq(svc.id));
    sides = `<div class="m-sec"><div class="m-h">单线区段</div>
      <div class="m-kv"><span>返程占用侧</span><b>侧${side}</b></div>
      <div class="m-kv"><span>返抵${STATIONS[5].name}</span><b>${fmtHM(st.events[1].arr)}</b></div>
    </div>`;
  }

  const rowsHtml = st.events.map((e, j) => {
    const stn = STATIONS[e.si];
    const mark = e.dep <= t ? 'past' : (e.arr <= t ? 'now' : 'next');
    return `<tr class="${mark}">
      <td>${stn.short}${e.skipped?'（越站）':''}</td>
      <td>${j > 0 ? fmtHMS(e.arr) : '—'}</td>
      <td>${e.skipped?'通过':j === 6 ? '—' : fmtHMS(e.dep)}</td>
    </tr>`;
  }).join('');

  $('#modalTitle').innerHTML = `${displayServiceCode(svc)} <span class="m-sub">原图编号 ${svc.id} · ${dirText(svc)} · ${svc.overnight ? `前夜停放${STATIONS[6].name} · C${svc.set} 首班` : `车底 C${svc.set}`}</span>`;
  updateModalBody(`
    <div class="m-left">
      <div class="m-sec"><div class="m-h">模拟到发时刻</div>
      <table class="m-tbl">
        <thead><tr><th>车站</th><th>到站（模拟）</th><th>发车</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table></div>
    </div>
    <div class="m-right">
      <div class="m-sec"><div class="m-h">当前状态</div>
        <div class="m-kv"><span>状态</span><b>${statusText(st, t)}</b></div>
        <div class="m-kv"><span>作业（模拟）</span><b>${st.seg ? st.seg.action : st.phase === 'pre' ? '待发' : '终到'}</b></div>
        <div class="m-kv"><span>速度（模拟）</span><b>${st.seg ? (st.seg.speed || 0).toFixed(1) : '0.0'} km/h</b></div>
        <div class="m-kv"><span>当前晚点</span><b>${fmtOff(st.delay||0)}</b></div>
        ${svc.ev[0].si===0 && prev && st.turnMinimum<CFG.TURN_HQ?`<div class="m-kv"><span>虹桥追点折返</span><b>最短 ${fmtOff(st.turnMinimum)}</b></div>`:''}
        <div class="m-kv"><span>车门（模拟）</span><b>${st.seg ? st.seg.doorsClosed ? '关闭' : st.seg.action : '—'}</b></div>
        <div class="m-kv"><span>车底接续</span><b>${prev ? displayServiceCode(prev) : '—'} → <u>${displayServiceCode(svc)}</u> → ${next ? displayServiceCode(next) : '收车'}</b></div>
      </div>
      ${sides}
      <div class="m-sec"><div class="m-h">列车控制</div>
        <div class="skip-row"><span>${st.control.hold?'扣车于 '+STATIONS[st.control.hold.si].name:st.phase==='run' && st.seg.kind==='run'?'在下一停站扣车':'车站扣车'}</span><button class="gbtn" data-control="hold" data-enable="${st.control.hold?'0':'1'}"${st.control.hold || app.sim.holdTarget(st,t)!==null?'':' disabled'}>${st.control.hold?'解除扣车':'扣车'}</button></div>
        <div class="skip-row"><span>${st.control.brake?'紧急制动已下达':'立即制动至停车'}</span><button class="gbtn" data-control="brake" data-enable="${st.control.brake?'0':'1'}"${st.control.brake || st.phase==='run'?'':' disabled'}>${st.control.brake?'解除制动':'紧急制动'}</button></div>
      </div>
      <div class="m-sec"><div class="m-h">越站指令</div>
        ${STATIONS.slice(1,-1).map((s,i)=>i+1).map(si=>{
          const active=st.skipStops.includes(si),permission=app.sim.skipStopStatus(svc.id,si,t),allowed=permission.allowed;
          const held=[2,4].includes(si) && Object.values(state.svcState).some(other=>other.svc.id!==svc.id && other.svc.dir===svc.dir && other.control.hold?.si===si && other.seg?.kind==='dwell' && other.seg.si===si);
          return `<div class="skip-row"><span>${STATIONS[si].short}${active?' · 已下达':held?' · 到发线扣车':''}${allowed?'':' · '+permission.reason}</span><button class="gbtn" data-skip="${si}" title="${permission.reason||'调整本站停站方式'}" data-enable="${active?'0':'1'}"${allowed?'':' disabled'}>${active?'取消越站':held?'越行通过':'越站通过'}</button></div>`;
        }).join('')}
      </div>
    </div>`);
  $$('#modalBody [data-skip]').forEach(button=>button.onclick=()=>{
    if(app.sim.setSkipStop(svc.id,Number(button.dataset.skip),button.dataset.enable==='1',app.sim.time)) {
      renderAll(performance.now());renderAlarmList(app.lastState);renderModal(app.lastState);
    }
  });
  $$('#modalBody [data-control]').forEach(button=>button.onclick=()=>{
    if(app.sim.setTrainControl(svc.id,button.dataset.control,button.dataset.enable==='1')) {
      renderAll(performance.now());renderAlarmList(app.lastState);renderModal(app.lastState);
    }
  });
}

/* ---------------- 交互 ---------------- */
function openModal(id) {
  app.selSvc = id;
  app.selStation = -1;
  $('#modal').classList.add('on');
  renderModal(app.lastState);
  placeModal();
  invalidateFrame();
}
function placeModal() {
  if(!app.modalPosition || !$('#modal').classList.contains('on')) return;
  const box=$('.m-box'),rect=box.getBoundingClientRect(),p=app.modalPosition;
  p.x=Math.max(8,Math.min(Math.max(8,innerWidth-rect.width-8),p.x));
  p.y=Math.max(8,Math.min(Math.max(8,innerHeight-rect.height-8),p.y));
  box.style.position='fixed';box.style.left=p.x+'px';box.style.top=p.y+'px';
}
function finishModalDrag() {
  const d=app.modalDrag;app.modalDrag=null;
  const head=$('.m-head');head.classList.remove('dragging');
  if(d && head.hasPointerCapture(d.pointerId)) head.releasePointerCapture(d.pointerId);
}
function closeModal() { finishModalDrag();$('#modal').classList.remove('on'); app.selStation = -1; }
/* 点击上屏配线车站，在下屏显示横向配线，不打开资料弹窗。 */
function selectYardStation(idx) {
  if(!Number.isInteger(idx) || !YS[idx]) return;
  app.yardStation=idx;
  app.activeYardPanel='detail';
  app.yardView={zoom:1,px:0,py:0};
  hideTip();
  invalidateFrame();
}

// 主题仅作用于显示；存储不可用时仍可在本次会话切换。
function applyTheme(theme, persist = true) {
  const value = theme === 'light' ? 'light' : 'dark';
  app.theme = value;
  document.documentElement.dataset.theme = value;
  $('#themeSelect').value = value;
  setYardTheme(value);
  setGraphTheme(value);
  if (persist) { try { localStorage.setItem('airport-dispatch-theme', value); } catch (_) {} }
}
function restoreTheme() {
  let value = 'dark';
  try { value = localStorage.getItem('airport-dispatch-theme') || 'dark'; } catch (_) {}
  applyTheme(value, false);
}

function bindUI() {
  $('#themeSelect').onchange = e => { applyTheme(e.target.value); renderAll(performance.now()); };
  $('#sectionLimits').innerHTML='<div class="limit-head"><span>区间</span><span>上行→虹桥</span><span>下行→浦东</span></div>'+STATIONS.slice(0,-1).map((s,i)=>{
    const label=`${s.short}—${STATIONS[i+1].short}`;
    return `<div class="limit-row"><span>${label}</span>${['up','down'].map(dir=>`<select class="sel" data-section="${i}" data-dir="${dir}" aria-label="${label}${dir==='up'?'上行虹桥方向':'下行浦东方向'}最高限速">${Array.from({length:17},(_,j)=>j*10).map(v=>`<option value="${v}"${v===app.sim.sectionLimits[dir][i]?' selected':''}>${v}</option>`).join('')}</select>`).join('')}</div>`;
  }).join('');
  $$('#sectionLimits select').forEach(select=>select.onchange=()=>{
    if(app.sim.setSectionLimit(Number(select.dataset.section),Number(select.value),select.dataset.dir)) {
      hideTip();renderAll(performance.now());
    }
  });
  $('#btnFullscreen').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch (err) { toast('浏览器未开放全屏权限，可使用 F11'); }
  };
  document.addEventListener('fullscreenchange', () => { $('#btnFullscreen').textContent = document.fullscreenElement ? '退出全屏' : '全屏'; });
  // 播放 / 倍速 / 复位 / 跳转
  $('#btnPlay').onclick = () => {
    app.sim.playing = !app.sim.playing; updatePlayBtn(); invalidateFrame();
  };
  $$('.spd').forEach(b => b.onclick = () => {
    app.speed = parseInt(b.dataset.spd, 10);
    $$('.spd').forEach(x => x.classList.toggle('on', x === b));
    invalidateFrame();
  });
  $('#btnReset').onclick = () => {
    app.sim.reset(); app.selSvc = null; app.selStation = -1; app.followMode = true;
    app.yardView = { zoom: 1, px: 0, py: 0 };
    app.yardLabelOffsets={};app.drag=null;
    closeModal(); updatePlayBtn(); invalidateFrame();
  };
  const jumpInput = $('#jumpTime');
  const jumpToInput = () => {
    const parts=jumpInput.value.trim().replace(/：/g,':').match(/^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/);
    if (!parts) {
      toast('时刻格式如 07:15 或 07:15:30');
      jumpInput.focus();
      return;
    }
    const time=Number(parts[1])*3600+Number(parts[2])*60+Number(parts[3]||0);
    if (time<CFG.DAY_START-60 || time>CFG.DAY_END+60) {
      toast(`请输入 ${fmtHMS(CFG.DAY_START-60)} 至 ${fmtHMS(CFG.DAY_END+60)} 之间的时刻`);
      jumpInput.focus();
      return;
    }
    app.sim.jump(time);
    app.followMode=true;
    jumpInput.value=fmtHMS(time);
    $('#toast').classList.remove('on');
    hideTip();
    renderAll(performance.now());
  };
  $('#btnJump').onclick=jumpToInput;
  jumpInput.onkeydown=e=>{
    if (e.key==='Enter') {e.preventDefault();jumpToInput();}
  };
  $$('[data-panel-toggle]').forEach(button=>button.onclick=()=>{
    const collapse=button.getAttribute('aria-expanded')==='true';
    button.setAttribute('aria-expanded',String(!collapse));
    document.getElementById(button.dataset.panelToggle).classList.toggle('collapsed',collapse);
    document.getElementById(button.getAttribute('aria-controls')).hidden=collapse;
  });
  const applyTouchLayout=enabled=>{
    document.body.classList.toggle('touch-mode',enabled);
    $('#btnTouch').setAttribute('aria-pressed',String(enabled));
    $('#btnTouch').textContent=enabled?'触控模式':'紧凑模式';
    placeModal();
    invalidateFrame();
  };
  let touchLayout=true;
  try { touchLayout=localStorage.getItem('airport-dispatch-layout')!=='compact'; } catch (_) {}
  applyTouchLayout(touchLayout);
  $('#btnTouch').onclick=()=>{
    touchLayout=!touchLayout;
    applyTouchLayout(touchLayout);
    try { localStorage.setItem('airport-dispatch-layout',touchLayout?'touch':'compact'); } catch (_) {}
  };
  // 视图切换
  $$('.vt').forEach(b => b.onclick = () => {
    app.tab = b.dataset.v;
    $$('.vt').forEach(x => x.classList.toggle('on', x === b));
    $('#yardCanvas').classList.toggle('hidden', app.tab !== 'yard');
    $('#graphCanvas').classList.toggle('hidden', app.tab !== 'graph');
    updateViewHint(); hideTip(); app.drag = null; invalidateFrame();
  });

  // 站场图交互
  const yc = $('#yardCanvas');
  let yardClickTimer = null;
  yc.addEventListener('wheel', e => {
    e.preventDefault();
    const panels=yardPanels(yc.clientWidth,yc.clientHeight,app.yardStation);
    const upper=e.offsetY<panels.detail.top;
    app.activeYardPanel=upper?'overview':'detail';
    const f = e.deltaY > 0 ? 0.86 : 1.16;
    const v = upper?app.yardMainView:app.yardView;
    const nz = Math.max(0.55, Math.min(7, v.zoom * f));
    const k = nz / v.zoom;
    const centerY=upper?panels.overview.height*.54:panels.detail.top+panels.detail.height*.54;
    v.px=(e.offsetX-(upper?30:yc.clientWidth/2))*(1-k)+v.px*k;
    v.py = (e.offsetY - centerY) * (1 - k) + v.py * k;
    v.zoom = nz;
    invalidateFrame();
  }, { passive: false });
  const labelAt=(x,y)=>app.yardHits.trains.slice().reverse().find(h=>Math.abs(x-h.labelX)<=h.labelW/2+3 && Math.abs(y-h.labelY)<=h.labelH/2+3);
  yc.addEventListener('pointerdown', e => {
    if(e.button!==0 || !e.isPrimary || app.drag) return;
    e.preventDefault();clearTimeout(yardClickTimer);hideTip();app._ydragMoved=false;
    const upper=e.offsetY<yardPanels(yc.clientWidth,yc.clientHeight,app.yardStation).detail.top;
    app.activeYardPanel=upper?'overview':'detail';
    const hit=labelAt(e.offsetX,e.offsetY);
    if(hit) app.drag={kind:'label',pointerId:e.pointerId,labelKey:hit.labelKey,startX:e.clientX,startY:e.clientY,originX:hit.labelX,originY:hit.labelY,labelX:hit.labelX,labelY:hit.labelY,moved:false};
    else {
      const v=upper?app.yardMainView:app.yardView;
      app.drag={kind:'yard',pointerId:e.pointerId,startX:e.clientX,startY:e.clientY,px:v.px,py:v.py,view:v};
    }
    yc.setPointerCapture(e.pointerId);
  });
  yc.addEventListener('pointermove', e => {
    const d=app.drag;if(!d || d.pointerId!==e.pointerId) return;
    const dx=e.clientX-d.startX,dy=e.clientY-d.startY;
    if(Math.abs(dx)+Math.abs(dy)>3) {app._ydragMoved=true;d.moved=true;}
    if(!d.moved) return;
    hideTip();app.hoverSvc=null;
    if(d.kind==='label') {d.labelX=d.originX+dx;d.labelY=d.originY+dy;}
    else {d.view.px=d.px+dx;d.view.py=d.py+dy;}
    yc.classList.add('grabbing');renderAll(performance.now());
  });
  const finishYardDrag=(e,cancel=false)=>{
    const d=app.drag;if(!d || d.pointerId!==e.pointerId) return;
    if(d.kind==='label' && d.moved && !cancel) {
      renderAll(performance.now());
      const hit=app.yardHits.trains.find(h=>h.labelKey===d.labelKey);
      if(hit) app.yardLabelOffsets[d.labelKey]={x:hit.labelX-hit.autoLabelX,y:hit.labelY-hit.autoLabelY};
    }
    app.drag=null;yc.classList.remove('grabbing');
    if(yc.hasPointerCapture(e.pointerId)) yc.releasePointerCapture(e.pointerId);
    renderAll(performance.now());
  };
  yc.addEventListener('pointerup', e=>finishYardDrag(e));
  yc.addEventListener('pointercancel', e=>finishYardDrag(e,true));
  yc.addEventListener('lostpointercapture', e=>finishYardDrag(e,true));
  yc.addEventListener('mousemove', e => {
    if(app.drag) return;
    yc.classList.remove('grabbing');
    yc.style.cursor=labelAt(e.offsetX,e.offsetY)?'grab':'';
    const hit = yardHit(app.yardHits, e.offsetX, e.offsetY);
    if (hit && hit.type === 'train' && hit.item.svcId) {
      app.hoverSvc = hit.item.svcId;
      showTip(e, hit.item.svcId);
    } else if (hit && hit.type === 'station') {
      app.hoverSvc=null;hideTip();
    } else { app.hoverSvc = null; hideTip(); }
  });
  yc.addEventListener('mouseleave', () => { app.hoverSvc = null; hideTip();if(!app.drag || app.drag.pointerId===undefined) app.drag=null; });
  yc.addEventListener('dblclick', e => {
    clearTimeout(yardClickTimer);
    const hit=labelAt(e.offsetX,e.offsetY);
    if(hit) {delete app.yardLabelOffsets[hit.labelKey];renderAll(performance.now());return;}
    if(e.offsetY<yardPanels(yc.clientWidth,yc.clientHeight,app.yardStation).detail.top) app.yardMainView={zoom:1,px:0,py:0};
    else app.yardView = { zoom: 1, px: 0, py: 0 };
    invalidateFrame();
  });
  yc.addEventListener('click', e => {
    if (app._ydragMoved) { app._ydragMoved = false; return; }
    clearTimeout(yardClickTimer);
    if (e.detail > 1) return;
    const hit = yardHit(app.yardHits, e.offsetX, e.offsetY);
    if (!hit) return;
    // 让双击先完成，避免第一次点击打开弹窗后挡住第二次点击。
    yardClickTimer = setTimeout(() => {
      if (hit.type === 'train' && hit.item.svcId) openModal(hit.item.svcId);
      else if (hit.type === 'station') selectYardStation(hit.item.idx);
    }, 250);
  });

  // 运行图交互
  const gc = $('#graphCanvas');
  const clampSpan = s => Math.max(0.6 * 3600, Math.min(19 * 3600, s));
  const zoomAt = (f, cx) => {
    const v = app.graphView, span = v.t1 - v.t0;
    const newSpan = clampSpan(span * f);
    if (app.followMode) { app.span = newSpan; return; }
    const canvasW = gc.clientWidth;
    const plotW = canvasW - GRAPH_PAD.l - GRAPH_PAD.r;
    const fx = cx == null ? 0.5 : Math.max(0, Math.min(1, (cx - GRAPH_PAD.l) / plotW));
    const tc = v.t0 + span * fx;
    app.graphView = { t0: tc - newSpan * fx, t1: tc + newSpan * (1 - fx) };
    app.span = newSpan;
  };
  $('#btnViewReset').onclick=()=>{
    if (app.tab==='graph') {
      app.followMode=true;
      app.span=2.6*3600;
    } else {
      app.yardMainView={zoom:1,px:0,py:0};
      app.yardView={zoom:1,px:0,py:0};
    }
    hideTip();
    invalidateFrame();
  };
  const buttonZoom=factor=>{
    if (app.tab==='graph') zoomAt(1/factor);
    else {
      const view=app.activeYardPanel==='overview'?app.yardMainView:app.yardView;
      const zoom=Math.max(.55,Math.min(7,view.zoom*factor));
      const ratio=zoom/view.zoom;
      view.px*=ratio;
      view.py*=ratio;
      view.zoom=zoom;
    }
    invalidateFrame();
  };
  $('#btnZoomIn').onclick=()=>buttonZoom(1.25);
  $('#btnZoomOut').onclick=()=>buttonZoom(.8);
  gc.addEventListener('dblclick', () => { app.followMode = true; app.span = 2.6 * 3600; invalidateFrame(); });
  gc.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.deltaY > 0 ? 1.25 : 0.8, e.offsetX); invalidateFrame(); }, { passive: false });
  gc.addEventListener('pointerdown', e => {
    if (e.button!==0 || !e.isPrimary) return;
    app.drag={x:e.offsetX,view0:{...app.graphView},pointerId:e.pointerId};
    app._dragMoved=false;
    gc.setPointerCapture(e.pointerId);
  });
  const finishGraphDrag=e=>{
    if (app.drag?.view0 && app.drag.pointerId===e.pointerId) app.drag=null;
    gc.classList.remove('grabbing');
  };
  for (const name of ['pointerup','pointercancel','lostpointercapture']) gc.addEventListener(name,finishGraphDrag);
  gc.addEventListener('pointermove', e => {
    if (app.drag?.view0 && app.drag.pointerId===e.pointerId) {
      const dx = e.offsetX - app.drag.x;
      if (Math.abs(dx) > 3) { app.followMode = false; app._dragMoved = true; }
      const span = app.drag.view0.t1 - app.drag.view0.t0;
      const secPerPx = span / (gc.clientWidth - GRAPH_PAD.l - GRAPH_PAD.r);
      app.graphView = { t0: app.drag.view0.t0 - dx * secPerPx, t1: app.drag.view0.t1 - dx * secPerPx };
      gc.classList.add('grabbing');
      invalidateFrame();
      return;
    }
    gc.classList.remove('grabbing');
    const id = graphHit(app.lastState, app.graphView, e.offsetX, e.offsetY, gc.clientWidth, gc.clientHeight);
    if (app.hoverSvc !== id) invalidateFrame();
    app.hoverSvc = id;
    showTip(e, id);
  });
  gc.addEventListener('pointerleave', () => { app.hoverSvc=null; hideTip(); invalidateFrame(); });
  gc.addEventListener('click', e => {
    if (app._dragMoved) { app._dragMoved = false; return; }
    const id = graphHit(app.lastState, app.graphView, e.offsetX, e.offsetY, gc.clientWidth, gc.clientHeight);
    if (id) openModal(id);
  });

  // 列车信息表
  $('#trainBody').addEventListener('click', e => {
    const tr = e.target.closest('tr');
    if (tr && tr.dataset.id) openModal(tr.dataset.id);
  });
  // 弹窗
  const modalHead=$('.m-head'),modalBox=$('.m-box');
  modalHead.title='拖动标题栏移动窗口，双击标题栏恢复居中';
  modalHead.addEventListener('pointerdown',e=>{
    if(e.button!==0 || e.target.closest('button,a,input,select,textarea')) return;
    const rect=modalBox.getBoundingClientRect();
    app.modalDrag={pointerId:e.pointerId,x:e.clientX,y:e.clientY,left:rect.left,top:rect.top};
    modalHead.setPointerCapture(e.pointerId);modalHead.classList.add('dragging');e.preventDefault();
  });
  modalHead.addEventListener('pointermove',e=>{
    const d=app.modalDrag;if(!d || d.pointerId!==e.pointerId) return;
    app.modalPosition={x:d.left+e.clientX-d.x,y:d.top+e.clientY-d.y};placeModal();
  });
  for(const event of ['pointerup','pointercancel','lostpointercapture']) modalHead.addEventListener(event,e=>{
    if(app.modalDrag?.pointerId===e.pointerId) finishModalDrag();
  });
  modalHead.addEventListener('dblclick',e=>{
    if(e.target.closest('button')) return;
    finishModalDrag();app.modalPosition=null;
    modalBox.style.position='';modalBox.style.left='';modalBox.style.top='';
  });
  window.addEventListener('resize',placeModal);
  const resizeObserver = new ResizeObserver(invalidateFrame);
  resizeObserver.observe(yc);
  resizeObserver.observe(gc);
  new ResizeObserver(placeModal).observe(modalBox);
  $('#btnModalClose').onclick = closeModal;
  $('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
}

function updateViewHint() {
  $('#viewHint').textContent = app.tab === 'yard'
    ? '滚轮或按钮缩放 · 拖动平移或移动车次窗 · 点击查看'
    : '滚轮或按钮缩放 · 拖动平移 · 双击恢复跟随 · 点击车次';
}

function updatePlayBtn() { $('#btnPlay').textContent = app.sim.playing ? '⏸ 暂停' : '▶ 播放'; }

let tipEl = null;
function showTip(e, id) {
  if (!id) { hideTip(); return; }
  const st = app.lastState.svcState[id];
  if (!st) { hideTip(); return; }
  const t = app.lastState.t;
  const ns = nextStop(st, t);
  if (!tipEl) { tipEl = $('#graphTip'); }
  tipEl.innerHTML = `<div class="tp-head">${displayServiceCode(st.svc)} <span class="tp-dir ${st.svc.dir}">${st.svc.dir === 'down' ? '下行' : '上行'}</span>
    <span class="tp-set">${setText(st.svc)}</span></div>
    <div class="tp-row">状态 <b>${statusText(st, t)}</b></div>
    ${st.phase === 'run' ? `<div class="tp-row">里程 <b>K${st.seg.km.toFixed(2)}</b></div>` : ''}
    ${st.phase === 'run' ? `<div class="tp-row">速度（模拟） <b>${(st.seg.speed || 0).toFixed(1)} km/h · ${st.seg.action}</b></div>` : ''}
    ${ns ? `<div class="tp-row">下一站 <b>${STATIONS[ns.si].short} ${fmtHM(ns.arr)}</b>${ns.arr > t ? ` · T-${fmtOff(ns.arr - t)}` : ''}</div>` : ''}
`;
  const pad = 14, w = 240;
  let x = e.clientX + pad, y = e.clientY + pad;
  if (x + w > window.innerWidth - 8) x = e.clientX - w - pad;
  if (y + 130 > window.innerHeight - 8) y = e.clientY - 130;
  tipEl.style.left = x + 'px'; tipEl.style.top = y + 'px';
  tipEl.classList.add('on');
}
function hideTip() { if (tipEl) tipEl.classList.remove('on'); }

let toastTimer = null;
function toast(msg) {
  const el = $('#toast');
  el.textContent = displayServiceText(msg,app.sim.byId);
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 2400);
}

/* ---------------- 启动 ---------------- */
let sim0 = null;
function boot() {
  window.__app = app;
  restoreTheme();
  sim0 = new Sim();
  sim0.jump(7 * 3600 + 30 * 60);
  app.sim = sim0;
  const q = new URLSearchParams(location.search);
  if (q.get('t')) {
    const parts = q.get('t').split(':').map(Number);
    sim0.jump((parts[0] || 0) * 3600 + (parts[1] || 0) * 60 + (parts[2] || 0));
    app.followMode = true;
  }
  if (q.get('speed')) { const speed = Number(q.get('speed')); if ([1, 15, 60].includes(speed)) app.speed = speed; }
  sim0.playing = q.get('play') !== '0';
  // 可选初始视图与下屏车站
  const tabQ = q.get('tab');
  if (tabQ && ['yard', 'graph'].includes(tabQ)) {
    app.tab = tabQ;
    $$('.vt').forEach(x => x.classList.toggle('on', x.dataset.v === tabQ));
    $('#yardCanvas').classList.toggle('hidden', tabQ !== 'yard');
    $('#graphCanvas').classList.toggle('hidden', tabQ !== 'graph');
  }
  updateViewHint();
  $$('.spd').forEach(x => x.classList.toggle('on', parseInt(x.dataset.spd, 10) === app.speed));
  bindUI();
  updatePlayBtn();
  const stQ = q.get('station');
  if (stQ !== null && stQ !== '') selectYardStation(Math.max(0, Math.min(YS.length - 1, parseInt(stQ, 10) || 0)));
  app.lastFrame = performance.now();
  try { renderAll(app.lastFrame); } catch (e) { console.error('首帧渲染异常', e); }
  requestAnimationFrame(loop);
}
function loop(ts) {
  const dt = Math.min(0.6, (ts - app.lastFrame) / 1000) || 0;
  app.lastFrame = ts;
  const sim = app.sim;
  const wasPlaying = sim.playing;
  if (wasPlaying) {
    sim.time += dt * app.speed;
    if (sim.time >= CFG.DAY_END) { sim.time = CFG.DAY_END; sim.playing = false; updatePlayBtn(); }
  }
  if (wasPlaying || app.frameDirty || app.lastState?.t !== sim.time) {
    try { renderAll(ts); } catch (e) { console.error('渲染异常', e); }
  }
  requestAnimationFrame(loop);
}
document.addEventListener('DOMContentLoaded', boot);
