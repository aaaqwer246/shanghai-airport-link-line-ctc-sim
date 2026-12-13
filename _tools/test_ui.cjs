/* 离线浏览器回归。依赖 Playwright 和 Edge；报告写入临时目录，截图按需开启。 */
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
let chromium;
try { ({ chromium } = require('playwright')); }
catch {
  const runtime = path.join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
  ({ chromium } = require(runtime));
}
async function main() {
  const edge = process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  const browser = await chromium.launch({ executablePath: edge, headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = pathToFileURL(path.join(__dirname, '..', 'index.html')).href + '?play=0';
  let count = 0;
  const check = (ok, msg) => { assert.ok(ok, msg); count++; console.log('PASS', msg); };
  const artifacts=process.env.UI_ARTIFACT_DIR || path.join(os.tmpdir(),'airport-dispatch-ui-check');
  const saveScreenshots=process.env.SAVE_UI_SCREENSHOTS==='1';
  fs.mkdirSync(artifacts,{recursive:true});
  const shot = async name => {await page.waitForTimeout(260);if(saveScreenshots)return page.screenshot({ path: path.join(artifacts, name + '.png') });};
  const upperFingerprint=()=>page.evaluate(()=>{
    const c=document.querySelector('#yardCanvas'),height=Math.floor(yardPanels(c.clientWidth,c.clientHeight).overview.height);
    const pixels=c.getContext('2d').getImageData(0,0,c.width,height).data;let hash=2166136261;
    for(const byte of pixels) hash=Math.imul(hash^byte,16777619);
    return hash>>>0;
  });
  try {
    await page.goto(url);await page.waitForFunction(()=>window.__app && window.__app.lastState);
    const baselinePath=path.join(__dirname,'fixtures','upper_canvas.json');
    if(process.argv.includes('--update-baseline')) {
      await page.screenshot({path:path.join(artifacts,'review-dimensions.png')});
      fs.writeFileSync(baselinePath,JSON.stringify({viewport:{width:1600,height:1000},time:27000,hash:await upperFingerprint()},null,2)+'\n');
    }
    const baseline=JSON.parse(fs.readFileSync(baselinePath,'utf8'));
    check(await upperFingerprint()===baseline.hash,'上屏配线画面与已核定绘图基准一致');
    check(await page.evaluate(()=>[2,4].every(si=>['up','down'].every(dir=>{
      const signals=window.__app.lastState.rail.signals.filter(s=>s.si===si&&s.dir===dir&&s.kind==='exit');
      return signals.length===2&&new Set(signals.map(s=>s.bypass)).size===2;
    }))),'越行站正线与侧线出站信号分别保留');
    check(await page.locator('#clock').innerText() === '07:30:00', '默认营业时段 07:30');
    const turnoutList = page.locator('#turnoutList');
    const turnoutRows = turnoutList.locator('li');
    check(await turnoutRows.count()===26 &&
      await turnoutList.evaluate(el=>el.scrollHeight>el.clientHeight) &&
      (await turnoutRows.first().innerText()).startsWith('01-01 '),
    '虹桥下屏道岔状态双列显示，26 项均可滚动查看');
    const turnoutFrames = await page.evaluate(()=>{
      const {sim}=window.__app,depart=sim.byId.S001.depAbs;
      return [depart-61,depart-1,depart+110].map(t=>{
        sim.jump(t);
        renderAll(performance.now());
        const rows=[...document.querySelectorAll('#turnoutList li')];
        const points=new Map(app.yardHits.detailTurnouts.map(p=>[p.id,p]));
        return {
          valid:rows.every(row=>{
            const [id,position,lock]=row.textContent.split(' '),p=points.get(id);
            return p && position===(p.reverse?'反位':'定位') && lock===(p.locked?'锁闭':'解锁');
          }),
          locked:rows.filter(row=>row.dataset.status==='locked').length,
          reverse:rows.some(row=>row.textContent.includes('反位 锁闭'))
        };
      });
    });
    check(turnoutFrames.every(frame=>frame.valid) && !turnoutFrames[0].locked &&
      turnoutFrames[1].reverse && !turnoutFrames[2].locked,
    '真实虹桥发车进路锁闭、反位和车尾出清后的解锁与尖轨同步');
    await page.evaluate(()=>{selectYardStation(1);renderAll(performance.now());});
    check(!await turnoutList.isVisible(),'中春路无道岔时隐藏状态区');
    await page.evaluate(()=>{selectYardStation(2);renderAll(performance.now());});
    check(await turnoutRows.count()===6 && (await turnoutRows.first().innerText()).startsWith('03-01 '),
    '换站后状态区立即显示景洪路道岔');
    await page.locator('#themeSelect').selectOption('light');
    check(await turnoutRows.first().evaluate(el=>getComputedStyle(el).color === 'rgb(53, 116, 87)'),
    '白底道岔定位文字使用深绿色');
    await page.locator('#themeSelect').selectOption('dark');
    await page.locator('[data-v="graph"]').click();
    await turnoutList.waitFor({state:'hidden'});
    await page.goto(url);
    await page.waitForFunction(()=>window.__app?.lastState);
    const panelBodies=[['limitPanel','sectionLimits'],['trainPanel','trainBody'],['alarmPanel','alarmBody']];
    for (const [panel,body] of panelBodies) {
      const button=page.locator(`[data-panel-toggle="${panel}"]`);
      await button.click();
      assert.equal(await button.getAttribute('aria-expanded'),'false');
      assert.ok(await page.locator('#'+body).isHidden());
      await button.press('Enter');
      assert.equal(await button.getAttribute('aria-expanded'),'true');
      assert.ok(await page.locator('#'+body).isVisible());
    }
    check(await page.locator('#clock').innerText()==='07:30:00','三个侧栏可用鼠标和键盘折叠，仿真时刻保持');
    const touch=page.locator('#btnTouch');
    const tall=(await page.locator('#btnPlay').boundingBox()).height;
    await touch.click();
    check(await touch.getAttribute('aria-pressed')==='false' &&
      (await page.locator('#btnPlay').boundingBox()).height<tall,'触控模式与紧凑模式应用两种控件尺寸');
    await touch.click();
    await page.locator('#btnZoomIn').click();
    await page.waitForFunction(()=>__app.yardView.zoom>1);
    check(await page.evaluate(()=>__app.yardMainView.zoom===1),'缩放工具操作当前站场窗');
    await page.locator('#btnZoomOut').click();
    await page.locator('#btnViewReset').click();
    await page.waitForFunction(()=>__app.yardView.zoom===1 && __app.yardMainView.zoom===1);
    await page.locator('#jumpTime').fill('03:00');
    await page.locator('#btnJump').click();
    check(await page.locator('#clock').innerText()==='07:30:00','营业范围外的时刻输入保留当前状态');
    await page.locator('#jumpTime').fill('07:20:03');
    await page.locator('#btnJump').click();
    check(await page.locator('#clock').innerText()==='07:20:03','手工输入可跳转到指定秒');
    await page.goto(url);
    await page.waitForFunction(()=>window.__app?.lastState);
    const signalColors = await page.evaluate(() => {
      const {sim} = window.__app;
      const stateAt = t => sim.buildState(t);
      const plan = stateAt(sim.time);
      const samples = [
        [plan.svcState.S001.depAct - 1, 0, 'down', 'exit', 2],
        [plan.svcState.N067.events[1].arr - 35, 5, 'up', 'entry', 1],
        [plan.svcState.N068.depAct - 1, 6, 'up', 'exit', 2],
      ];
      const canvas = document.querySelector('#yardCanvas');
      const ctx = canvas.getContext('2d');
      const fill = ctx.fill, arc = ctx.arc, beginPath = ctx.beginPath;
      let circle, lamps;
      ctx.beginPath = function() { circle = null; return beginPath.call(this); };
      ctx.arc = function(x,y,r,...args) { circle = {x,y,r}; return arc.call(this,x,y,r,...args); };
      ctx.fill = function(...args) {
        if(circle?.r === 4) lamps.push({...circle, color:this.fillStyle});
        return fill.apply(this,args);
      };
      try {
        return samples.map(([t,si,dir,kind,lane]) => {
          lamps = [];
          const view = {zoom:1,px:0,py:0};
          const pane = yardPanels(canvas.clientWidth,canvas.clientHeight,si).detail;
          const {X,Y} = yardPaneProjection(canvas.clientWidth,pane,view);
          drawYard(canvas,stateAt(t),view,{station:si,mainView:view});
          const sign = dir === 'down' ? 1 : -1;
          const x = X(kind === 'entry' ? yardEntrySignalX(si,dir) : YGEO.cx[si]+sign*(ARRIVAL_HALF_WIDTH-3));
          const colorAt = y => lamps.find(lamp => Math.abs(x-lamp.x)<.001 && Math.abs(Y(y)-lamp.y)<.001)?.color;
          return [colorAt(lane === 1 ? -9 : 9),colorAt(lane === 1 ? 9 : -9)];
        });
      } finally {
        ctx.fill = fill; ctx.arc = arc; ctx.beginPath = beginPath;
        renderAll(performance.now());
      }
    });
    check(signalColors.every(([active,other])=>active==='#36ed4c' && other==='#fb2424'),
      '虹桥出站、度假区东端进站和浦东出站的绿灯落在已放行股道：'+JSON.stringify(signalColors));

    check(await page.locator('.vt').count() === 2, '只保留配线和运行图两个视图');
    check(await page.locator('#lineCanvas, #fleetPanel, #stationBoard, #monitorStrip, #btnWall, #yardStationSel, .chipf, [data-spd="300"]').count() === 0, '辅助面板与重复控制已移除');
    check(await page.locator('#trainBody tbody tr').count() === Number(await page.locator('#sbOnline').innerText()), '在途列表与在线统计一致');
    check((await page.locator('#trainBody').innerText()).includes('km/h'), '速度与运行作业可见');
    const firstId = await page.locator('#trainBody tr[data-id]').first().getAttribute('data-id');
    const firstTrain = page.locator(`#trainBody tr[data-id="${firstId}"] .c-id`);
    const originalCell = await firstTrain.elementHandle();
    const target = await firstTrain.boundingBox();
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(500);
    await page.mouse.up();
    check(await page.locator('#modal.on').count() === 1 &&
      await originalCell.evaluate(cell => cell.isConnected),
    '暂停时右栏保留车次节点，按住后松手仍可打开详情');
    await page.keyboard.press('Escape');
    await page.locator('#btnPlay').click();
    await page.waitForTimeout(500);
    await page.locator('#btnPlay').click();
    check(await originalCell.evaluate(cell => cell.isConnected),
    '播放时车次行随速度更新并保留原节点');
    await page.goto(url);
    await page.waitForFunction(() => window.__app?.lastState);

    check(await page.evaluate(() => Math.abs(window.__app.lastState.svcState.N071.seg.speed - 160) < 1e-7), '默认07:30画面N071实际以160 km/h巡航');
    check((await page.locator('#trainBody').innerText()).includes('待点'), '提前到站的列车在列表显示待点');
    check(await page.locator('#sectionLimits select').count()===12,'六个站间区间各有独立上下行限速框');
    check(await page.locator('#sectionLimits select').evaluateAll(els=>els.every(el=>el.value===(el.dataset.section==='0'?'120':'160') && Array.from(el.options,o=>Number(o.value)).join(',')===Array.from({length:17},(_,i)=>i*10).join(','))),'各下拉框0至160每10一档，虹桥—中春路上下行默认120，其余160');
    check((await page.locator('#sectionLimits').innerText()).includes('浦东1号2号航站楼') && await page.evaluate(()=>Array.from(document.querySelectorAll('.c-pos')).every(el=>getComputedStyle(el).whiteSpace==='normal')),'限速面板显示完整站名，在途位置允许换行显示全名');
    const labels=await page.evaluate(()=>{
      const canvas=document.querySelector('#yardCanvas'),ctx=canvas.getContext('2d'),original=ctx.fillText,out=[];
      ctx.fillText=function(value,x,y,...rest){out.push({text:String(value),x,y});return original.call(this,value,x,y,...rest);};
      try{drawYard(canvas,window.__app.lastState,window.__app.yardView,{station:window.__app.yardStation,mainView:window.__app.yardMainView});}finally{ctx.fillText=original;}
      return out;
    });
    check(labels.some(s=>s.text==='虹桥2号航站楼') && !labels.some(s=>s.text==='虹桥市域场'),'虹桥图中使用完整车站名称');
    check(!labels.some(s=>['虹桥 — 三林南','康桥东 — 浦东'].includes(s.text)),'上屏不恢复已删除的区段标题');
    check(!labels.some(s=>s.text.includes('接康桥东')),'右上角不显示接康桥东提示');
    const hqBounds=await page.evaluate(()=>window.__app.yardHits.detail);
    const hqLabels=labels.filter(s=>/^[1-9] 站台$/.test(s.text) && Math.abs(s.x-(hqBounds.x0+hqBounds.x1)/2)<2).sort((a,b)=>a.y-b.y);
    check(hqLabels.map(s=>s.text).join(',')==='1 站台,2 站台,3 站台,4 站台,5 站台,6 站台,7 站台,8 站台,9 站台','虹桥站台从东侧上方起按1至9标注');
    check(await page.evaluate(()=>window.__app.lastState.rail.blocks.some(b=>b.displayOccupied.some(id=>!b.occupied.includes(id)))),'车次前后相邻区段显示为占用');
    check(await page.evaluate(() => window.__app.yardHits.stations.map(s=>s.idx).join(',')==='0,1,2' && window.__app.yardHits.stations.every(s=>s.y1<window.__app.yardHits.detailTop)), '上屏按放大比例默认显示虹桥、中春路、景洪路，其余车站可平移查看');
    check(await page.evaluate(() => { const p=window.__app.yardHits.trains.filter(p=>p.panel==='main');return new Set(p.map(s=>s.svcId)).size===p.length && p.every(s=>s.labelY+s.labelH/2<window.__app.yardHits.detailTop); }), '上屏车次布局保持原样');
    const lowerLabels=labels.filter(s=>s.y>hqBounds.y0).map(s=>s.text);
    check(lowerLabels.every(s=>!/(资料|换乘|形式|里程|空闲股道|排列进路)/.test(s)),'下屏只显示本站调度图，不加入文字资料或图例');
    check(lowerLabels.includes('X1') && lowerLabels.includes('S') && lowerLabels.some(s=>s==='SM001003') && lowerLabels.some(s=>s==='SM002002'),'下屏显示本站信号机、始发列车与折返列车');
    check(await page.evaluate(()=>window.__app.yardHits.detailTrains.every(p=>p.panel==='detail' && p.labelY>window.__app.yardHits.detailTop) && window.__app.yardHits.detailTrains.length===2),'下屏车次窗正确定位且不混入其他站列车');
    const upperTop=await page.evaluate(()=>window.__app.yardHits.detailTop);
    const upperLabels=labels.filter(s=>s.y<upperTop).map(s=>s.text);
    check(['HQ2','ZCR','JHR','1 站台','2 站台','3 站台','4 站台','5 站台','X','S'].every(s=>upperLabels.includes(s)),'上屏恢复完整站场、站台编号和信号标记，不是简化直线');
    await shot('preview_workstation');
    const limit=page.locator('#sectionLimits select[data-section="1"][data-dir="up"]');
    const speedBeforeLimit=await page.evaluate(()=>({km:window.__app.lastState.svcState.N071.seg.km,speed:window.__app.lastState.svcState.N071.seg.speed}));
    await limit.selectOption('80');
    check(await page.evaluate(before=>window.__app.sim.sectionLimits.up[1]===80 && window.__app.sim.sectionLimits.up.every((v,i)=>v===(i===0?120:i===1?80:160)) && window.__app.sim.sectionLimits.down.every((v,i)=>v===(i===0?120:160)) && window.__app.lastState.svcState.N071.seg.km===before.km && window.__app.lastState.svcState.N071.seg.speed===before.speed,speedBeforeLimit),'修改区间限速不改写当前位置速度，其他区间保持原值');
    check(await page.evaluate(()=>!window.__app.sim.playing),'原本暂停时修改限速保持暂停，指令从当前时刻生效');
    const downLimit=page.locator('#sectionLimits select[data-section="1"][data-dir="down"]');
    const completedBefore=await page.evaluate(()=>window.__app.lastState.svcState.S001.endAct);
    await downLimit.selectOption('0');
    check(await page.evaluate(end=>window.__app.lastState.svcState.S001.phase==='done' && window.__app.lastState.svcState.S001.endAct===end,completedBefore),'0限速不把已完成车次撤回到始发站');
    await page.evaluate(()=>{const app=window.__app;app.sim.jump(app.lastState.svcState.S008.events[1].arr+1);renderAll(performance.now());});
    check(await page.evaluate(()=>{const s=window.__app.lastState.svcState.S008;return s.seg.speed===0 && s.seg.kind==='dwell' && s.seg.si===1 && s.seg.action==='限速停车';}),'0限速生效后后续列车在前站等候');
    check(!/NaN|Infinity/.test(await page.locator('#app').innerText()),'0限速页面不出现无效数值');
    await page.locator('[data-v="graph"]').click();await page.waitForTimeout(100);
    check(await page.locator('#graphCanvas').isVisible(),'0限速下运行图仍可正常显示');
    await page.locator('[data-v="yard"]').click();
    const releaseBefore=await page.evaluate(()=>({km:window.__app.lastState.svcState.S008.seg.km,speed:window.__app.lastState.svcState.S008.seg.speed,delay:window.__app.lastState.svcState.S008.delay,t:window.__app.sim.time}));
    await limit.selectOption('160');await downLimit.selectOption('160');
    check(await page.evaluate(before=>{const s=window.__app.lastState.svcState.S008;return s.seg.km===before.km && s.seg.speed===before.speed && s.delay>=before.delay && s.events[1].dep>=before.t+3;},releaseBefore),'0恢复160后保持原停车位置和晚点，不跳回图定位置');
    await page.evaluate(()=>{const app=window.__app;app.sim.jump(app.lastState.svcState.S008.events[1].dep+2);renderAll(performance.now());});
    check(await page.evaluate(()=>{const s=window.__app.lastState.svcState.S008;return s.seg.kind==='run' && s.seg.km>5.2 && s.seg.speed>0 && s.seg.speed<=.8*2*3.6+1e-7;}),'实际页面解除0限速后从车站逐步加速');
    const dynamics=await page.evaluate(()=>{
      const app=window.__app,c=document.querySelector('#yardCanvas'),ctx=c.getContext('2d');
      const dep=app.sim.byId.S001.ev[1].dep;
      selectYardStation(1);
      const capture=t=>{
        app.sim.jump(t);app.lastState=app.sim.buildState(t);
        const arcs=[],originalArc=ctx.arc,originalFill=ctx.fill;let last=null;
        ctx.arc=function(x,y,r,...args){last={x,y,r};return originalArc.call(this,x,y,r,...args);};
        ctx.fill=function(...args){if(last){arcs.push({...last,color:this.fillStyle});last=null;}return originalFill.apply(this,args);};
        let hit;
        try{hit=drawYard(c,app.lastState,app.yardView,{station:1,mainView:app.yardMainView});}finally{ctx.arc=originalArc;ctx.fill=originalFill;}
        const pane=yardPanels(c.clientWidth,c.clientHeight,1).detail,proj=yardPaneProjection(c.clientWidth,pane,app.yardView);
        const target={x:proj.X(YGEO.cx[1]+ARRIVAL_HALF_WIDTH-3),y:proj.Y(-9)};
        const signal=arcs.find(a=>a.r===4 && Math.abs(a.x-target.x)<.1 && Math.abs(a.y-target.y)<.1);
        const train=hit.detailTrains.find(p=>p.id==='S001');
        const sample=(x,y)=>Array.from(ctx.getImageData(Math.round(x),Math.round(y),1,1).data).slice(0,3);
        return {signal:signal&&signal.color,train,speed:app.lastState.svcState.S001.seg.speed,occupancy:sample(proj.X(YGEO.cx[1]-20),proj.Y(-9)),route:sample(proj.X(YGEO.cx[1]+110),proj.Y(-9))};
      };
      return {closing:capture(dep-7),ready:capture(dep-2),moving:capture(dep+20)};
    });
    check(dynamics.closing.signal==='#fb2424' && dynamics.ready.signal==='#36ed4c','下屏信号灯随关门和门闭确认从红转绿');
    check(dynamics.ready.occupancy.join(',')==='255,36,36' && dynamics.ready.route.join(',')==='240,240,240','下屏实际画出红色站台占用与白色出站进路');
    check(dynamics.ready.train.kind==='dwell' && dynamics.moving.train.kind==='run' && dynamics.moving.train.x>dynamics.ready.train.x && dynamics.moving.speed>0,'下屏列车从停站转为运行并沿股道移动');
    await page.goto(url);await page.waitForFunction(()=>window.__app && window.__app.lastState);
    const lowerTrain=await page.evaluate(()=>window.__app.yardHits.detailTrains.find(p=>p.id==='S008'));
    await page.locator('#yardCanvas').click({position:{x:lowerTrain.labelX,y:lowerTrain.labelY}});
    await page.locator('#modal.on').waitFor({state:'visible'});
    check((await page.locator('#modalTitle').innerText()).includes('S008'),'下屏车次窗也可点击查看列车详情');
    await page.keyboard.press('Escape');
    const hit = await page.evaluate(() => window.__app.yardHits.trains.find(h => h.svcId && h.kind === 'run'));
    check(Boolean(hit), '运行列车可点击');
    await page.locator('#yardCanvas').click({ position: { x: hit.labelX, y: hit.labelY } });
    await page.locator('#modal.on').waitFor({ state: 'visible' });
    check(await page.locator('#modal').getAttribute('class') === 'on', '车次窗打开详情');
    check((await page.locator('.m-tbl').innerText()).includes('浦东1号2号航站楼') && (await page.locator('#modalTitle').innerText()).includes('浦东1号2号航站楼'),'列车详情时刻表与标题均使用完整站名');
    check(await page.locator('#modalBody [data-skip]').count()===5 && await page.locator('#modalBody [data-skip="0"], #modalBody [data-skip="6"]').count()===0 && await page.locator('#modalBody [data-delay], #modalBody #delayInput').count()===0,'全部五个中间站提供越站指令，首末站除外，不恢复晚点操作');
    check(await page.locator('.m-tbl thead th').count() === 3, '时刻表去除重复的图定/推演列');
    await shot('preview_train');
    await page.keyboard.press('Escape');
    await page.locator('#btnPlay').click(); await page.waitForTimeout(1250); await page.locator('#btnPlay').click();
    check(await page.evaluate(() => window.__app.sim.time > 27000 && window.__app.sim.time < 27005), '1倍速播放与暂停');
    for (const tab of ['graph', 'yard']) {
      await page.locator(`[data-v="${tab}"]`).click(); await page.waitForTimeout(120);
      check(await page.locator(`#${tab}Canvas`).isVisible(), tab + ' 视图可用');
      if(tab==='graph') check(await page.evaluate(()=>{
        const c=document.querySelector('#graphCanvas'),ctx=c.getContext('2d'),original=ctx.fillText,labels=[];
        ctx.fillText=function(value,x,y,...rest){labels.push({text:String(value),left:ctx.textAlign==='right'?x-ctx.measureText(String(value)).width:x});return original.call(this,value,x,y,...rest);};
        try {renderAll(performance.now());} finally {ctx.fillText=original;}
        return labels.some(s=>s.text==='浦东1号2号航站楼' && s.left>=0) && !labels.some(s=>s.text==='浦东1号2号');
      }),'运行图显示完整浦东站名，轴标签不被裁切');
    }
    const canvas = page.locator('#yardCanvas');
    const lowerY=await page.evaluate(()=>window.__app.yardHits.detailTop+130);
    const overviewBefore=await page.evaluate(()=>JSON.stringify(window.__app.yardHits.stations));
    await canvas.hover({ position: { x: 500, y: lowerY } }); await page.mouse.wheel(0, -150); await page.waitForTimeout(100);
    check(await page.evaluate(() => window.__app.yardView.zoom > 1), '下屏配线可单独滚轮放大');
    check(await page.evaluate(before=>JSON.stringify(window.__app.yardHits.stations)===before,overviewBefore),'下屏缩放不改变上屏原配线布局');
    await canvas.dblclick({ position: { x: 500, y: lowerY } }); await page.keyboard.press('Escape');
    check(await page.evaluate(() => window.__app.yardView.zoom === 1), '双击复位替代适配按钮');
    await page.waitForTimeout(300);
    check(await page.locator('#modal.on').count() === 0, '在站场范围双击复位不触发详情弹窗');
    await page.waitForTimeout(150);
    const selectStation=async idx=>{
      for(let attempt=0;attempt<4;attempt++) {
        const hit=await page.evaluate(i=>window.__app.yardHits.stations.find(s=>s.idx===i),idx);
        if(hit) {
          const before=await page.evaluate(()=>JSON.stringify(window.__app.yardMainView));
          await canvas.click({position:{x:(hit.x0+hit.x1)/2,y:hit.y0+8}});
          await page.waitForFunction(i=>window.__app.yardStation===i,idx);
          check(await page.evaluate(i=>window.__app.yardHits.detail.idx===i,idx) && await page.locator('#modal.on').count()===0,'车站'+idx+'点击只切换下屏配线');
          check(await page.evaluate(v=>JSON.stringify(window.__app.yardMainView)===v,before),'车站'+idx+'点击不改变上屏视图');
          return;
        }
        const delta=await page.evaluate(i=>{
          const c=document.querySelector('#yardCanvas'),pane=yardPanels(c.clientWidth,c.clientHeight).overview;
          return c.clientWidth/2-yardOperatingProjection(c.clientWidth,pane,window.__app.yardMainView).X(YGEO.cx[i]);
        },idx);
        const box=await canvas.boundingBox(),move=Math.max(-box.width+80,Math.min(box.width-80,delta)),start=move<0?box.width-40:40;
        await page.mouse.move(box.x+start,box.y+40);await page.mouse.down();await page.mouse.move(box.x+start+move,box.y+40,{steps:6});await page.mouse.up();await page.waitForTimeout(120);
      }
      throw new Error('Unable to locate station '+idx);
    };
    for(const idx of [2,0,1,3,4,5,6]) {
      await selectStation(idx);
      if(idx===2) await shot('preview_station_jhl');
      if(idx===6) await shot('preview_station_pvg12');
    }
    await page.goto(url+'&station=6');await page.waitForTimeout(300);
    check(await page.evaluate(()=>window.__app.yardStation===6) && await page.locator('#modal.on').count()===0,'station参数只设置下屏车站');
    await page.locator('#btnReset').click(); await page.waitForTimeout(1000);
    check(await page.locator('#clock').innerText() === '05:30:00', '复位到开台');
    await page.locator('#jumpTime').fill('22:30');
    await page.locator('#jumpTime').press('Enter');
    check(await page.locator('#clock').innerText() === '22:30:00', '末班时段跳转');
    await shot('preview_late');
    await page.goto(url+'&t=05:55:00&station=2');await page.waitForFunction(()=>window.__app && window.__app.lastState);
    const skipHit=await page.evaluate(()=>window.__app.yardHits.trains.find(p=>p.id==='S001' && p.panel==='main'));
    await canvas.click({position:{x:skipHit.labelX,y:skipHit.labelY}});await page.locator('#modal.on').waitFor({state:'visible'});
    await page.locator('#modalBody [data-skip="2"]').click();
    check(await page.evaluate(()=>window.__app.lastState.svcState.S001.skipStops.includes(2) && !window.__app.lastState.svcState.S002.skipStops.length),'用户对单列车下达越站，其他车次不受指令影响');
    check((await page.locator('.m-tbl').innerText()).includes('景洪路（越站）'),'列车时刻表标记越站通过');
    check((await page.locator('#alarmBody .al-control').first().innerText()).includes('05:55:00') && (await page.locator('#alarmBody .al-control').first().innerText()).includes('SM001001 景洪路 越行通过'),'越行命令立即记录下达时间、车次和目标站');
    await shot('preview_skip_command');
    await page.locator('#modalBody [data-skip="2"]').click();
    check(await page.evaluate(()=>!window.__app.lastState.svcState.S001.skipStops.length),'越站指令在接近道岔前可撤销');
    check((await page.locator('#alarmBody .al-control').first().innerText()).includes('SM001001 景洪路 取消越行，恢复停站'),'取消越行命令立即置顶，保留原下达记录');
    await page.locator('#modalBody [data-skip="2"]').click();await page.keyboard.press('Escape');
    const bypass=await page.evaluate(()=>{
      const app=window.__app,arr=app.lastState.svcState.S001.events[2].arr;
      app.sim.jump(arr);selectYardStation(2);renderAll(performance.now());
      const c=document.querySelector('#yardCanvas'),ctx=c.getContext('2d'),pane=yardPanels(c.clientWidth,c.clientHeight,2).detail,p=yardPaneProjection(c.clientWidth,pane,app.yardView);
      const pixel=y=>Array.from(ctx.getImageData(Math.round(p.X(YGEO.cx[2]+20)),Math.round(p.Y(y)),1,1).data).slice(0,3).join(',');
      const indicator=Array.from(ctx.getImageData(c.clientWidth-67,pane.top+15,1,1).data).slice(0,3).join(',');
      return {main:pixel(-9),side:pixel(-22),indicator,train:app.yardHits.detailTrains.find(p=>p.id==='S001'),speed:app.lastState.svcState.S001.seg.speed};
    });
    await page.waitForTimeout(220);await shot('preview_skip_jhl');
    check(bypass.main==='255,36,36' && bypass.side==='112,155,200' && bypass.speed===160,'实际画面越站列车160不停站，红色占用走正线越行，外侧到发线保持空闲: '+JSON.stringify(bypass));
    check(await page.evaluate(color=>color===HMI.occupiedLamp.match(/[a-f\d]{2}/gi).map(x=>parseInt(x,16)).join(','),bypass.indicator),
      '景洪路正线越行点亮本站占用指示灯');

    await page.goto(url+'&t=05:40:00&station=1');await page.waitForFunction(()=>window.__app && window.__app.lastState);
    const originHit=await page.evaluate(()=>window.__app.yardHits.trains.find(p=>p.id==='S001' && p.panel==='main'));
    await canvas.click({position:{x:originHit.labelX,y:originHit.labelY}});await page.locator('#modal.on').waitFor({state:'visible'});
    for(const si of [1,2,3,4,5]) await page.locator(`#modalBody [data-skip="${si}"]`).click();
    check(await page.evaluate(()=>window.__app.lastState.svcState.S001.skipStops.length===5) && (await page.locator('.m-tbl').innerText()).split('（越站）').length===6,'实际按钮能对全部五个中间站下达越站，并在时刻表标记');
    check(await page.locator('#alarmBody .al-control').count()===5 && (await page.locator('#alarmBody .al-control').first().innerText()).includes('上海国际旅游度假区 越站通过'),'五个车站的调度操作均记入右下角，同刻最新命令在前');
    await shot('preview_skip_all_command');await page.keyboard.press('Escape');
    for(const si of [1,3,5]) {
      const through=await page.evaluate(si=>{
        const app=window.__app,ev=app.lastState.svcState.S001.events.find(e=>e.si===si);
        app.sim.jump(ev.arr);selectYardStation(si);renderAll(performance.now());
        const st=app.lastState.svcState.S001,c=document.querySelector('#yardCanvas'),ctx=c.getContext('2d'),pane=yardPanels(c.clientWidth,c.clientHeight,si).detail,p=yardPaneProjection(c.clientWidth,pane,app.yardView);
        const occupied=Array.from(ctx.getImageData(Math.round(p.X(YGEO.cx[si]+20)),Math.round(p.Y(-9)),1,1).data).slice(0,3).join(',');
        return {speed:st.seg.speed,kind:st.seg.kind,doors:st.seg.doorsClosed,occupied,train:!!app.yardHits.detailTrains.find(p=>p.id==='S001'),action:st.seg.action};
      },si);
      check((si===5?through.kind==='dwell' && through.speed===0 && through.action==='区间待避':through.kind==='run' && Math.abs(through.speed-80)<1e-7) && through.doors && through.occupied==='255,36,36' && through.train,'中间站'+si+'按占用条件运行，越站车门关闭，列车和红色占用同步: '+JSON.stringify(through));
      if(si===3) await shot('preview_skip_sln');
    }
    check(await page.evaluate(()=>{
      const app=window.__app,st=app.lastState.svcState.S001;
      app.sim.jump(st.endAct+.1);renderAll(performance.now());
      return app.lastState.svcState.S001.phase==='done' && !st.events[0].skipped && !st.events[6].skipped;
    }),'连续越站后仍在首末站始发终到');
    await page.goto(url+'&t=05:30:00&station=1');await page.waitForFunction(()=>window.__app && window.__app.lastState);
    await page.evaluate(()=>{
      const sim=window.__app.sim,svc=sim.byId.S002;
      svc.depAbs-=720;svc.endAbs-=720;
      for(const e of svc.ev){e.arr-=720;e.dep-=720;}
      sim.invalidateDispatch();renderAll(performance.now());
    });
    await page.locator('#sectionLimits [data-section="1"][data-dir="down"]').selectOption('10');
    const heldByOccupancy=await page.evaluate(()=>{
      const app=window.__app,time=app.lastState.svcState.S002.events[1].arr+10;
      app.sim.jump(time);renderAll(performance.now());
      const st=app.lastState.svcState.S002,signal=app.lastState.rail.signals.find(s=>s.si===1 && s.dir==='down' && s.kind==='exit');
      return {kind:st.seg.kind,speed:st.seg.speed,action:st.seg.action,signal:signal.aspect,train:!!app.yardHits.detailTrains.find(h=>h.id==='S002')};
    });
    check(heldByOccupancy.kind==='dwell' && heldByOccupancy.speed===0 && heldByOccupancy.action==='区间待避' && heldByOccupancy.signal==='R' && heldByOccupancy.train,'实际页面前方站间股道占用时，后车停车显示且出站红灯');
    await shot('preview_blocked_section');
    check(await page.evaluate(()=>{
      const app=window.__app;app.sim.jump(app.lastState.svcState.S002.events[1].dep+2);renderAll(performance.now());
      const st=app.lastState.svcState.S002;
      return st.seg.kind==='run' && st.seg.speed>0 && st.seg.speed<10 && app.lastState.rail.blocks.every(b=>b.occupied.length<=1);
    }),'实际页面前车出清后后车从等待位置加速，无重叠进入');
    await page.goto(url+'&t=05:30:00&station=0');await page.waitForFunction(()=>window.__app && window.__app.lastState);
    await page.locator('#sectionLimits [data-section="0"][data-dir="up"]').selectOption('20');
    await page.evaluate(()=>{const app=window.__app;app.sim.jump(app.lastState.svcState.N067.endAct+20);renderAll(performance.now());});
    const recoveryHit=await page.evaluate(()=>window.__app.yardHits.detailTrains.find(h=>h.id==='N067'));
    await canvas.click({position:{x:recoveryHit.labelX,y:recoveryHit.labelY}});await page.locator('#modal.on').waitFor({state:'visible'});
    check((await page.locator('#modalBody').innerText()).includes('虹桥追点折返') && (await page.locator('#modalBody').innerText()).includes('最短 5:00') && await page.evaluate(()=>window.__app.lastState.svcState.S006.depAct===window.__app.sim.byId.S006.depAbs),'实际页面显示虹桥5分钟最短追点折返，并追回返程发车晚点');
    await shot('preview_hq_recovery');await page.keyboard.press('Escape');
    await page.goto(url+'&t=07:30:00&station=1');await page.waitForFunction(()=>window.__app && window.__app.lastState);
    await page.locator('#sectionLimits [data-section="0"][data-dir="up"]').selectOption('0');
    check(await page.evaluate(()=>{
      const app=window.__app;app.sim.jump(28171);renderAll(performance.now());const st=app.lastState.svcState.N072;
      return st.seg.kind==='run' && st.seg.speed===0 && Math.abs(st.seg.km-5.52)<1e-7 && !!app.yardHits.detailTrains.find(h=>h.id==='N072') && app.lastState.kpi.activeHolds.some(h=>h.svc==='N072' && h.cause==='N071');
    }),'N072运行到中春路站外待避，下屏列车、红灯与等待原因可见');
    await shot('preview_station_approach');
    await page.goto(url+'&t=07:30:00&station=5');await page.waitForFunction(()=>window.__app && window.__app.lastState);
    for(const [id,j,fromStart] of [['S002',4,false],['N067',1,true]]) {
      const direct=await page.evaluate(({id,j,fromStart})=>{
        const app=window.__app,st=app.lastState.svcState[id],leg=st.legs[j],d=fromStart?leg.d0+200:leg.d1-200;
        app.sim.jump(leg.start+motionTimeAtDistance(leg.profile,d));renderAll(performance.now());
        const current=app.lastState.svcState[id],hit=app.yardHits.detailTrains.find(h=>h.id===id);
        return {speed:current.seg.speed,hit:!!hit,km:current.seg.km};
      },{id,j,fromStart});
      check(direct.speed>45 && direct.speed<=80+.001 && direct.hit,id+'实际页面度假区西侧直股速度超过45，仍遵守站台80');
    }
    await shot('preview_djq_direct');
    await page.goto(url+'&t=05:30:00&station=2');await page.waitForFunction(()=>window.__app && window.__app.lastState);
    await page.evaluate(()=>{const app=window.__app;app.sim.jump(app.lastState.svcState.S001.events[2].arr+10);renderAll(performance.now());openModal('S001');});
    check(await page.locator('#modalBody [data-control]').count()===2,'车次详情只加入扣车与紧急制动两项控制');
    await page.locator('#modalBody [data-control="hold"]').click();
    check(await page.evaluate(()=>window.__app.lastState.svcState.S001.seg.action==='调度扣车' && window.__app.lastState.svcState.S001.events[2].dep===Infinity),'实际扣车按钮让S001停在景洪路到发线');
    check((await page.locator('#alarmBody .al-control').first().innerText()).includes('SM001001 扣车于景洪路'),'右下角立即显示扣车命令的车次及车站');
    check(await page.locator('#modalBody [data-skip="2"]').getAttribute('title')==='本站已扣车' && (await page.locator('#modalBody').innerText()).includes('本站已扣车'),'禁用越站按钮提供实际原因');
    await shot('preview_dispatch_hold');await page.keyboard.press('Escape');
    await page.evaluate(()=>openModal('S002'));
    check(await page.locator('#modalBody [data-skip="2"]').innerText()==='越行通过','景洪路有扣停前车时，后车按钮显示越行通过');
    await page.locator('#modalBody [data-skip="2"]').click();await page.keyboard.press('Escape');
    check(await page.evaluate(()=>{
      const app=window.__app;app.sim.jump(app.lastState.svcState.S002.events[2].arr+.1);renderAll(performance.now());
      return app.lastState.rail.platforms[2][1].includes('S001') && app.lastState.rail.mainOccupancy[2][1].includes('S002') && app.lastState.svcState.S002.seg.speed===160 && app.yardHits.detailTrains.some(h=>h.id==='S001') && app.yardHits.detailTrains.some(h=>h.id==='S002');
    }),'实际页面前车侧线扣停，后车正线160越行，两个车次与占用同时显示');
    await shot('preview_dispatch_overtake');await page.evaluate(()=>openModal('S001'));
    await page.locator('#modalBody [data-control="hold"]').click();
    check(await page.evaluate(()=>{const st=window.__app.lastState.svcState.S001;return st.seg.km===19.89 && !st.control.hold && !st.seg.action.includes('扣车') && Number.isFinite(st.events[2].dep); }),'解除扣车按钮从原停车点恢复，保留前方区段防护');
    check(await page.evaluate(()=>{
      const app=window.__app,st=app.lastState;
      if(st.svcState.S002.seg.speed!==160 || st.svcState.S001.events[2].dep<st.svcState.S002.events[2].dep+MODEL.MIN_HEADWAY-.001)return false;
      app.sim.jump(app.sim.time+5);renderAll(performance.now());
      return app.lastState.svcState.S002.seg.speed===160 && app.lastState.svcState.S001.seg.speed===0 && app.lastState.rail.blocks.every(b=>b.occupied.length<=1);
    }),'越行中点击解除扣车，正线继续160、侧线等待，不抢占进路');
    check((await page.locator('#alarmBody .al-control').first().innerText()).includes('SM001001 解除扣车于景洪路'),'右下角立即显示解除扣车命令');
    await page.keyboard.press('Escape');
    await page.goto(url+'&t=05:52:00&station=1');await page.waitForFunction(()=>window.__app && window.__app.lastState);
    const brakingStart=await page.evaluate(()=>{openModal('S001');const s=window.__app.lastState.svcState.S001;return {km:s.seg.km,speed:s.seg.speed};});
    await page.locator('#modalBody [data-control="brake"]').click();
    check((await page.locator('#alarmBody .al-control').first().innerText()).includes('SM001001 紧急制动 · 中春路→景洪路'),'右下角立即显示紧急制动命令及所在区间');
    check(await page.evaluate(before=>{const st=window.__app.lastState.svcState.S001;return st.seg.action==='紧急制动' && Math.abs(st.seg.km-before.km)<1e-7 && Math.abs(st.seg.speed-before.speed)<1e-7;},brakingStart),'紧急制动按钮即时生效，不瞬移或瞬间清零速度');
    const emergencyStop=await page.evaluate(()=>{const app=window.__app;app.sim.jump(app.sim.time+100);renderAll(performance.now());return app.lastState.svcState.S001.seg;});
    check(emergencyStop.speed===0 && emergencyStop.action.includes('紧急停车') && emergencyStop.km>brakingStart.km,'实际页面按制动过程运行到停车点，保持紧急停车');
    await shot('preview_emergency_brake');await page.locator('#modalBody [data-control="brake"]').click();
    check((await page.locator('#alarmBody .al-control').first().innerText()).includes('SM001001 解除紧急制动'),'右下角立即显示解除制动命令');
    check(await page.evaluate(km=>{const app=window.__app,st=app.lastState.svcState.S001;if(Math.abs(st.seg.km-km)>1e-7 || st.seg.speed!==0)return false;app.sim.jump(app.sim.time+2);renderAll(performance.now());return app.lastState.svcState.S001.seg.speed>0 && app.lastState.svcState.S001.seg.speed<10;},emergencyStop.km),'解除制动按钮从真实停车点起步，逐步加速');
    await page.keyboard.press('Escape');
    await page.goto(url);await page.waitForFunction(()=>window.__app && window.__app.lastState);
    const labelSnapshot=panel=>page.evaluate(panel=>{
      const app=window.__app;
      return {hit:app.yardHits.trains.find(h=>h.id==='S008' && h.panel===panel),views:JSON.stringify([app.yardMainView,app.yardView]),t:app.sim.time,km:app.lastState.svcState.S008.seg.km,offsets:JSON.stringify(app.yardLabelOffsets)};
    },panel);
    const dragLabel=async(panel,dx,dy)=>{
      const before=await labelSnapshot(panel),rect=await canvas.boundingBox();
      await page.mouse.move(rect.x+before.hit.labelX,rect.y+before.hit.labelY);await page.mouse.down();
      await page.mouse.move(rect.x+before.hit.labelX+dx,rect.y+before.hit.labelY+dy,{steps:8});await page.mouse.up();await page.waitForTimeout(320);
      return {before,after:await labelSnapshot(panel)};
    };
    const upperDrag=await dragLabel('main',100,-55);
    check(Math.abs(upperDrag.after.hit.labelX-upperDrag.before.hit.labelX-100)<1 && Math.abs(upperDrag.after.hit.labelY-upperDrag.before.hit.labelY+55)<1 && upperDrag.after.views===upperDrag.before.views && upperDrag.after.t===upperDrag.before.t && upperDrag.after.km===upperDrag.before.km,'上屏拖动车次窗只移动窗体，配线与列车运行位置保持不变');
    check(await page.locator('#modal.on').count()===0,'拖动车次窗松手不误开详情');
    const lowerDrag=await dragLabel('detail',120,-65),upperAfterLower=await labelSnapshot('main');
    check(Math.abs(lowerDrag.after.hit.labelX-lowerDrag.before.hit.labelX-120)<1 && Math.abs(lowerDrag.after.hit.labelY-lowerDrag.before.hit.labelY+65)<1 && lowerDrag.after.views===lowerDrag.before.views && upperAfterLower.hit.labelX===upperDrag.after.hit.labelX && upperAfterLower.hit.labelY===upperDrag.after.hit.labelY,'同一车次的下屏车次窗独立拖动，不影响上屏位置或配线视图');
    await page.evaluate(()=>{const app=window.__app;app.sim.jump(app.sim.time+12);renderAll(performance.now());});
    const movingUpper=await labelSnapshot('main'),movingLower=await labelSnapshot('detail');
    check(movingUpper.hit.x>upperDrag.after.hit.x && Math.abs(movingUpper.hit.labelX-movingUpper.hit.autoLabelX-100)<1 && Math.abs(movingLower.hit.labelY-movingLower.hit.autoLabelY+65)<1,'列车继续移动和画面重绘后保持手动偏移，引线仍跟随列车');
    await page.evaluate(()=>{selectYardStation(2);renderAll(performance.now());selectYardStation(0);renderAll(performance.now());});
    const returned=await labelSnapshot('detail');
    check(Math.abs(returned.hit.labelX-returned.hit.autoLabelX-120)<1 && Math.abs(returned.hit.labelY-returned.hit.autoLabelY+65)<1,'切换下屏车站再返回保留本站车次窗位置');
    await canvas.click({position:{x:returned.hit.labelX,y:returned.hit.labelY}});await page.locator('#modal.on').waitFor({state:'visible'});
    check((await page.locator('#modalTitle').innerText()).includes('S008'),'拖动后单击新位置仍打开对应车次详情');await page.keyboard.press('Escape');
    await shot('preview_draggable_labels');
    await canvas.dblclick({position:{x:returned.hit.labelX,y:returned.hit.labelY}});await page.waitForTimeout(320);
    const restored=await labelSnapshot('detail');
    check(restored.hit.labelX===restored.hit.autoLabelX && restored.hit.labelY===restored.hit.autoLabelY && await page.locator('#modal.on').count()===0 && restored.views===returned.views,'双击车次窗只恢复该窗默认位置，不改变配线或打开详情');
    const rect=await canvas.boundingBox();
    await page.mouse.move(rect.x+restored.hit.labelX,rect.y+restored.hit.labelY);await page.mouse.down();
    await page.mouse.move(rect.x-150,rect.y-80,{steps:8});await page.mouse.up();await page.waitForTimeout(320);
    const edge=await labelSnapshot('detail'),edgeTop=await page.evaluate(()=>window.__app.yardHits.detailTop);
    check(edge.hit.labelX-edge.hit.labelW/2>=0 && edge.hit.labelY-edge.hit.labelH/2>edgeTop && await page.evaluate(()=>window.__app.drag===null),'拖到画布外松手仍结束拖动，车次窗限制在原屏幕内');
    const covered=await page.evaluate(()=>window.__app.yardHits.trains.find(h=>h.panel==='main' && h.id==='N070'));
    const movedMain=await labelSnapshot('main');await dragLabel('main',covered.labelX-movedMain.hit.labelX,covered.labelY-movedMain.hit.labelY);
    await canvas.click({position:{x:covered.labelX,y:covered.labelY}});await page.locator('#modal.on').waitFor({state:'visible'});
    check((await page.locator('#modalTitle').innerText()).includes(covered.svcId),'手动重叠的车次窗按可见绘制层选择，点击不落入底下窗体');await page.keyboard.press('Escape');
    await page.locator('#btnReset').click();await page.waitForTimeout(150);
    check(await page.evaluate(()=>Object.keys(window.__app.yardLabelOffsets).length===0),'复位清除所有手动车次窗位置');
    await page.goto(url + '&t=07:33&inj=S005:600:26400&tab=line&speed=300'); await page.waitForTimeout(400);
    check(await page.evaluate(() => window.__app.sim.injections.length === 0), '旧URL预设晚点入口已移除');
    check(await page.evaluate(() => window.__app.tab === 'yard' && window.__app.speed === 1), '已删除的视图/倍速参数安全回退');
    await page.goto(url + '&tab=graph'); await page.waitForTimeout(200);
    const graph = page.locator('#graphCanvas');
    const graphBox = await graph.boundingBox();
    await page.mouse.move(graphBox.x + 400, graphBox.y + 200); await page.mouse.down(); await page.mouse.move(graphBox.x + 460, graphBox.y + 200); await page.mouse.up();
    check(await page.evaluate(() => !window.__app.followMode), '运行图可以拖动查看历史');
    await graph.dblclick({ position: { x: 250, y: 150 } }); await page.keyboard.press('Escape');
    check(await page.evaluate(() => window.__app.followMode), '运行图双击恢复跟随时刻');
    await shot('preview_graph');
    await page.setViewportSize({ width: 1280, height: 800 }); await page.goto(url); await page.waitForTimeout(400);
    await shot('preview_1280');
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '1280宽度无水平溢出');
    const clipping=await page.evaluate(()=>{
      const canvas=document.querySelector('#yardCanvas'),bad=[];
      for(let t=5.5*3600;t<=23*3600;t+=300) {
        const hit=drawYard(canvas,window.__app.sim.buildState(t),{zoom:1,px:0,py:0},{station:0,mainView:{zoom:1,px:0,py:0}});
        for(const train of hit.trains.filter(p=>p.panel==='main')) if(train.labelY+train.labelH/2>=hit.detailTop || train.labelX-train.labelW/2<0 || train.labelX+train.labelW/2>canvas.clientWidth) bad.push({t,id:train.id});
      }
      return bad;
    });
    check(clipping.length===0,'1280宽全天上屏车次窗不裁切或挤入下屏: '+JSON.stringify(clipping.slice(0,5)));
    await page.setViewportSize({ width: 640, height: 900 }); await page.waitForTimeout(300);
    await shot('preview_640');
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '640宽度无水平溢出');
    await page.goto(url.replace('?play=0', '')); await page.waitForFunction(() => window.__app && window.__app.lastState);
    check(await page.evaluate(() => window.__app.sim.playing && window.__app.speed === 1), '默认以1倍速运行');
    const before = await page.evaluate(() => window.__app.sim.time);
    await page.waitForTimeout(1150);
    check(await page.evaluate(t => window.__app.sim.time > t + .7, before), '默认画面实时更新');
    check(errors.length === 0, '无页面脚本或渲染异常: ' + errors.join('; '));
    fs.writeFileSync(path.join(artifacts, 'ui-check-result.json'), JSON.stringify({ passed: count, errors }, null, 2));
    console.log(count + ' browser checks passed.');
  } finally { await browser.close(); }
}
main().catch(e => { console.error(e.stack); process.exitCode = 1; });
