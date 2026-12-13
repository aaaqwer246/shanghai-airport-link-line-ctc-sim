/* 微信公众号：Guillaume的工作间 */
/* 平面联锁式HMI。颜色、编号、区段长度为仿真显示约定。 */
'use strict';
const HMI_DARK = Object.freeze({
  labelFill: '#a6ef88',
  bg: '#100f11',
  track: '#709bc8',
  reserved: '#414751',
  route: '#f0f0f0',
  occupied: '#ff2424',
  label: '#d34c24',
  name: '#f0f0ed',
  dim: '#a3a8ac',
  proceed: '#a6ef88',
  caution: '#ecea82',
  tick: '#b7c1c7',
  block: '#707a83',
  pole: '#b2b4b4',
  signalYellow: '#ffed38',
  lampOff: '#121212',
  signalRed: '#fb2424',
  signalGreen: '#36ed4c',
  lampBorder: '#979d9d',
  signalName: '#a0a6a6',
  leader: '#8c9090',
  parked: '#bdcfa8',
  arrow: '#f0f1ed',
  selected: '#fff',
  detail: '#e0e4d7',
  train: '#f3f2e8',
  divider: '#62696d',
  platformIdle: '#161616',
  platform: '#323535',
  platformIdleBorder: '#555',
  platformBorder: '#a2a5a5',
  platformText: '#c0c5c5',
  buffer: '#a1a7aa',
  orientation: '#879099',
  future: '#626972',
  code: '#b9bfbe',
  statusBorder: '#e0e4dc',
  frame: '#34383b',
  heading: '#e8e8e4',
  routeLamp: '#a1ef87',
  occupiedLamp: '#ff5850',
  statusOff: '#000',
  statusOffBorder: '#b1b7b9',
  statusText: '#d5d7d4'
});
const HMI_LIGHT = Object.freeze({
  ...HMI_DARK,
  bg: '#e4ecee',
  track: '#527f9d',
  reserved: '#afbec4',
  route: '#26785b',
  occupied: '#c52828',
  label: '#a23f23',
  name: '#253c45',
  dim: '#4f676f',
  proceed: '#357457',
  caution: '#a47a00',
  labelFill: '#b6e99b',
  tick: '#657e88',
  block: '#607780',
  pole: '#607780',
  signalYellow: '#a47a00',
  lampOff: '#e4ecee',
  signalRed: '#c52828',
  signalGreen: '#278345',
  lampBorder: '#687e83',
  signalName: '#526b75',
  leader: '#7b9298',
  parked: '#d2ddc9',
  arrow: '#506c76',
  selected: '#153f83',
  detail: '#314c56',
  train: '#294854',
  divider: '#9bb0b5',
  platformIdle: '#e0e7e9',
  platform: '#d0dddf',
  platformIdleBorder: '#a9b9bd',
  platformBorder: '#718a91',
  platformText: '#405e68',
  buffer: '#607981',
  orientation: '#607780',
  future: '#80949b',
  code: '#526b75',
  statusBorder: '#617980',
  frame: '#a3b9b8',
  heading: '#253c45',
  routeLamp: '#357457',
  occupiedLamp: '#c33333',
  statusOff: '#e4ecee',
  statusOffBorder: '#71878e',
  statusText: '#314c56'
});
let HMI = HMI_DARK;
function setYardTheme(theme) { HMI = theme === 'light' ? HMI_LIGHT : HMI_DARK; }


function yardPanels(w,h,station=0) {
  const topHeight=(h-29)/2;
  const cut=(YGEO.cx[3]+YGEO.cx[4])/2;
  const si=Number.isInteger(station) && station>=0 && station<YS.length?station:0;
  return {overview:{x0:0,x1:cut,top:0,height:topHeight},
    detail:{station:si,x0:YGEO.cx[si]-420,x1:YGEO.cx[si]+420,top:topHeight+1,height:h-1-topHeight}};
}

function yardPaneProjection(w,pane,view) {
  // 局部图按宽度确定横纵比例，避免股道被高度过度拉开。
  const boost=pane.station===0?1.25:1;
  const baseScale=Math.min(2.2,(w-80)/(pane.x1-pane.x0));
  const scale=baseScale;
  const X=x=>w/2+(x-(pane.x0+pane.x1)/2)*scale*view.zoom+view.px;
  const sy=Math.min(2.8,Math.max(1.6,baseScale*1.9),(pane.height-80)/130)*boost*view.zoom;
  const oy=pane.top+pane.height*.54+view.py;
  return {X,Y:y=>oy+y*sy,sy,oy};
}

/* 上屏按可视宽度容纳默认站序；保留全线底图供平移查看。 */
function yardOperatingProjection(w,pane,view) {
  const cut=(YGEO.cx[3]+YGEO.cx[4])/2;
  const scale=1.5*(w-60)/Math.max(cut,YGEO.total-cut);
  const sy=Math.max(1.1,Math.min(2.5,(pane.height-70)/135))*view.zoom;
  const oy=pane.top+pane.height*.54+view.py;
  return {X:x=>30+(x-pane.x0)*scale*view.zoom+view.px,Y:y=>oy+y*sy,sy,oy};
}

const YARD_TURNOUTS = YS.map((S, si) => {
  const cx = YGEO.cx[si];
  let segments = S.kind==='termH'?hongqiaoTrackSegments():S.kind==='termP'?pvg12TrackSegments():S.kind==='pass4'?[...passingTrackSegments('down'),...passingTrackSegments('up')]:S.kind==='sln4'?[-1,1].map(sign=>[ARRIVAL_HALF_WIDTH,sign*30,ARRIVAL_HALF_WIDTH+21*TURNOUT_RUN,sign*9]):[];
  if (si !== 0) segments = segments.concat(crossoverSegments(si));
  const points = [];
  for (const [a,b,c,d] of segments.filter(s=>s[1]!==s[3])) for (const [x,y,tx,ty] of [[a,b,c,d],[c,d,a,b]]) {
    // 侧线折角没有直向分支，排除端点。
    if ((['pass4','termP'].includes(S.kind)&&Math.abs(y)===22)||(S.kind==='termH'&&y===45)||(S.kind==='sln4'&&Math.abs(y)===30)) continue;
    points.push({si,x:cx+x,y,tx:cx+tx,ty});
  }
  // 虹桥先编号南端咽喉，便于查看模拟接发车道岔。其余按图上坐标编号。
  const prefix = String(si + 1).padStart(2, '0');
  [...points].sort((a,b)=>(si===0 ? Number(a.x<cx)-Number(b.x<cx) : 0) || a.x-b.x || a.y-b.y).forEach((p,i)=>{
    p.id = prefix + '-' + String(i + 1).padStart(2, '0');
  });
  return points;
});

function yardTurnoutStates(state,si) {
  const S = YS[si], cx = YGEO.cx[si];
  const routes = (state?.rail.routes || []).filter(r=>r.si===si && r.locked);
  return YARD_TURNOUTS[si].map(p=>{
    const probe = p.x + (p.tx-p.x)*.2, branch = p.y + (p.ty-p.y)*.2;
    const selected = routes.filter(r=>{
      const sign = r.dir==='down'?1:-1, entry = r.kind==='entry';
      const from = entry?yardEntrySignalX(si,r.dir):cx, to = entry?cx:cx+sign*(S.halfW+(si===5?45:12));
      return probe>=Math.min(from,to) && probe<=Math.max(from,to) &&
        Math.abs(pathYAt(p.x,r.dir,r.side,si,si,r.skipStops||[])-p.y)<.1;
    });
    const reverse = selected.some(r=>Math.abs(pathYAt(probe,r.dir,r.side,si,si,r.skipStops||[])-branch)<.1);
    return {...p,reverse,locked:selected.length>0};
  });
}
function drawTurnoutBlades(ctx,turnouts,X,Y) {
  for(const p of turnouts) {
    const x=X(p.x),y=Y(p.y),dx=X(p.tx)-x,dy=Y(p.ty)-y;
    const length=Math.hypot(dx,dy),reach=Math.min(12,length*.38);
    if(reach<3) continue;
    const stroke=(vx,vy,color,width,start,end)=>{
      ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();
      ctx.moveTo(x+vx*start,y+vy*start);ctx.lineTo(x+vx*end,y+vy*end);ctx.stroke();
    };
    // 未选支路断开；选中尖轨连续，锁闭时采用进路颜色。
    const straight=[Math.sign(dx),0],branch=[dx/length,dy/length];
    const off=p.reverse?straight:branch,on=p.reverse?branch:straight;
    stroke(...off,HMI.bg,7,2,reach);
    stroke(...on,p.locked?HMI.route:HMI.track,3,0,reach+1);
  }
}

function drawTurnoutNumbers(ctx,turnouts,X,Y) {
  if (Y(9)-Y(-9)<34) return;
  ctx.font = '10px Consolas, monospace';
  ctx.textAlign = 'center';
  const labels = [];
  for (const p of turnouts) {
    const x = X(p.x), sign = p.y < 0 ? -1 : 1;
    const base = Y(p.y) + (sign < 0 ? -16 : 23);
    const y = [base,base+sign*11].find(line=>
      labels.every(label=>Math.abs(label.x-x)>=32 || Math.abs(label.y-line)>=11));
    if (y === undefined) continue;
    labels.push({x,y});
    ctx.fillStyle = p.locked ? HMI.route : HMI.dim;
    ctx.fillText(p.id,x,y);
  }
}

function yardSignalHeads(signal) {
  const {si, dir, kind, lane, side, bypass, aspect} = signal;
  const entry = kind === 'entry', sign = dir === 'down' ? 1 : -1;
  const x = entry ? yardEntrySignalX(si, dir) : YGEO.cx[si] + sign * (ARRIVAL_HALF_WIDTH - 3);
  const twoTracks = si === 0 && !entry || si === 5 && entry && dir === 'up' || si === 6;
  const selected = si === 5 && entry ? side : lane;
  const sides = twoTracks ? [1, 2] : [lane];
  return sides.map(track => ({
    x,
    y: laneYAt(si, dir, x, track, bypass ? [si] : []),
    name: (dir === 'down' ? 'X' : 'S') + (!entry || twoTracks ? String(track) : ''),
    aspect: twoTracks && track !== selected ? 'R' : aspect,
  }));
}

function yardStationOccupied(rail, si) {
  return [1, 2].some(lane => rail.platforms[si][lane].length || rail.mainOccupancy?.[si][lane].length);
}

function drawOperatingState(ctx,w,pane,state,view,projection,hits,opts) {
  const {X,Y}=projection,cx=YGEO.cx,rail=state.rail;
  const local=Number.isInteger(pane.station);
  const line=(a,b,c,d,color,width=3)=>{ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(X(a),Y(b));ctx.lineTo(X(c),Y(d));ctx.stroke();};
  const trace=(a,b,dir,side,from,to,color,width=4,skipStops=[])=>{
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();
    const low=Math.min(a,b),high=Math.max(a,b);
    for(let x=low,first=true;x<high;x++) {const y=pathYAt(x,dir,side,from,to,skipStops);if(first){ctx.moveTo(X(x),Y(y));first=false;}else ctx.lineTo(X(x),Y(y));}
    ctx.lineTo(X(high),Y(pathYAt(high,dir,side,from,to,skipStops)));ctx.stroke();
  };
  for(const r of rail.routes) {
    if(local && r.si!==pane.station) continue;
    const S=YS[r.si],sign=r.dir==='down'?1:-1,entry=r.kind==='entry';
    trace(entry?yardEntrySignalX(r.si,r.dir):cx[r.si],entry?cx[r.si]:cx[r.si]+sign*(S.halfW+(r.si===5?45:12)),r.dir,r.side,r.si,r.si,r.locked?HMI.route:HMI.reserved,r.locked?4:2,r.skipStops||[]);
  }
  for(const b of rail.blocks) {
    const y=b.lane===1?-9:9,a=kmToX(b.from),z=kmToX(b.to),occupied=(b.displayOccupied||b.occupied).length>0;
    if(local && (b.si!==pane.station && b.si!==pane.station-1 || z<pane.x0 || a>pane.x1)) continue;
    // 展开的区间用清晰亮灰刻线分格；短末格按实际屏幕宽度收窄间隙。
    const left=X(a),right=X(z),cellWidth=right-left;
    const gap=Math.min(2.2,Math.max(1.4,cellWidth*.22),cellWidth*.5);
    if((occupied || b.reservedBy?.length) && cellWidth>0) {
      ctx.strokeStyle=occupied?HMI.occupied:HMI.route;ctx.lineWidth=occupied?5:3;ctx.beginPath();
      ctx.moveTo(left+gap/2,Y(y));ctx.lineTo(right-gap/2,Y(y));ctx.stroke();
    }
    ctx.fillStyle=HMI.bg;ctx.fillRect(right-gap/2,Y(y)-4.5,gap,9);
    ctx.strokeStyle=HMI.tick;ctx.lineWidth=1.4;ctx.beginPath();
    ctx.moveTo(right,Y(y)-4);ctx.lineTo(right,Y(y)+4);ctx.stroke();
    if(X(z)-X(a)>41 && X(z)>0 && X(a)<w) {ctx.font='10px Consolas,monospace';ctx.textAlign='center';ctx.fillStyle=HMI.block;ctx.fillText(b.id,X((a+z)/2),Y(y+(y<0?-8:11)));}
    // 三角仅表示该闭塞的既有信号状态；拥挤时不画，保留真实分格和占用。
    if(b.direction && cellWidth>11 && right>0 && left<w) {
      const sign=b.direction==='down'?1:-1,mx=(left+right)/2,my=Y(y),r=Math.min(8,cellWidth*.28);
      ctx.fillStyle=occupied||b.aspect==='R'?HMI.occupied:b.aspect==='Y'?HMI.caution:HMI.proceed;
      ctx.beginPath();ctx.moveTo(mx+sign*r,my);ctx.lineTo(mx-sign*r,my-7);ctx.lineTo(mx-sign*r,my+7);ctx.closePath();ctx.fill();
    }
  }
  for(let i=0;i<YS.length;i++) for(const lane of [1,2]) if((!local || i===pane.station) && rail.platforms[i][lane].length)
    trace(cx[i]-ARRIVAL_HALF_WIDTH,cx[i]+ARRIVAL_HALF_WIDTH,lane===1?'down':'up',lane,i,i,HMI.occupied,5);
  for(let i=0;i<YS.length;i++) for(const lane of [1,2]) if((!local || i===pane.station) && rail.mainOccupancy && rail.mainOccupancy[i][lane].length)
    trace(cx[i]-ARRIVAL_HALF_WIDTH,cx[i]+ARRIVAL_HALF_WIDTH,lane===1?'down':'up',lane,i,i,HMI.occupied,5,[i]);
  for(const s of rail.signals) {
    if(local && s.si!==pane.station) continue;
    const sign = s.dir === 'down' ? 1 : -1;
    for (const {x, y, name, aspect} of yardSignalHeads(s)) {
      if (X(x) < -20 || X(x) > w + 20) continue;
      const px=X(x),py=Y(y);
      ctx.strokeStyle=HMI.pole;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(px-sign*9,py-4);ctx.lineTo(px-sign*9,py+4);ctx.moveTo(px-sign*9,py);ctx.lineTo(px-sign*5,py);ctx.stroke();
      for(let j=0;j<2;j++) {ctx.beginPath();ctx.arc(px+sign*j*9,py,4,0,Math.PI*2);ctx.fillStyle=aspect==='YY'?HMI.signalYellow:j===1?HMI.lampOff:aspect==='R'?HMI.signalRed:aspect==='Y'?HMI.signalYellow:HMI.signalGreen;ctx.fill();ctx.strokeStyle=HMI.lampBorder;ctx.stroke();}
      if(aspect!=='YY') {const ux=px+sign*9;ctx.strokeStyle=HMI.track;ctx.lineWidth=1;ctx.beginPath();ctx.arc(ux,py,4,0,Math.PI*2);ctx.moveTo(ux-2.8,py-2.8);ctx.lineTo(ux+2.8,py+2.8);ctx.moveTo(ux-2.8,py+2.8);ctx.lineTo(ux+2.8,py-2.8);ctx.stroke();}
      ctx.fillStyle=HMI.signalName;ctx.font='10px Consolas,monospace';ctx.textAlign='center';ctx.fillText(name,px,py+(y<0?-11:18));
    }
  }
  const labelLayer=[];
  const boxes=[];let hqWindows=0;
  const labelW=local?144:136,labelH=40,half=labelW/2,margin=half+3;
  const clampX=x=>Math.max(margin,Math.min(w-margin,x));
  const clampY=y=>Math.max(pane.top+68,Math.min(pane.top+pane.height-labelH/2-8,y));
  for(const p of yardPlacements(state,state.t)) {
    if(local && (p.x<pane.x0 || p.x>pane.x1 || p.fromSi!==pane.station && p.toSi!==pane.station)) continue;
    if(X(p.x)<0 || X(p.x)>w) continue;
    const st=state.svcState[p.id];
    const b=!local && p.kind==='run' && zoneOf(p.x)<0?rail.blocks.find(b=>b.lane===(b.si===5?p.side:p.dir==='down'?1:2) && p.km>=b.from && p.km<b.to):null;
    let lx=clampX(b?X(kmToX((b.from+b.to)/2)):X(p.x)),ly=Y(p.y)+(p.y<0?-54:55);
    const passing=(p.skipStops||[]).includes(local?pane.station:zoneOf(p.x));
    if(passing) ly=Y((p.y<0?-1:1)*(local?48:53));
    if(zoneOf(p.x)===0) {lx=clampX(X(cx[0])+(hqWindows++%2===0?-(half+6):half+6));ly=Y(76);}
    if(zoneOf(p.x)===6) {lx=clampX(X(cx[6]+YS[6].halfW)+half+8);ly=Y(p.y<0?-24:24);}
    for(const q of boxes) if(Math.abs(q.x-lx)<labelW+8 && Math.abs(q.y-ly)<labelH+8) ly+=p.y<0?-(labelH+10):labelH+10;
    ly=clampY(ly);boxes.push({x:lx,y:ly});
    // 单独保存手动偏移，不改变自动排布、列车位置或配线视图。
    const labelKey=local?`detail:${pane.station}:${p.id}`:`main:${p.id}`,autoLabelX=lx,autoLabelY=ly;
    const offset=opts.labelOffsets && opts.labelOffsets[labelKey],drag=opts.labelDrag;
    const dragging=drag && drag.labelKey===labelKey && drag.moved;
    if(dragging || offset) {
      lx=clampX(dragging?drag.labelX:autoLabelX+offset.x);
      ly=clampY(dragging?drag.labelY:autoLabelY+offset.y);
    }
    const above=dragging || offset?ly<Y(p.y):p.y<0;
    ctx.strokeStyle=HMI.leader;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(X(p.x),Y(p.y));ctx.lineTo(lx,ly+(above?labelH/2:-labelH/2));ctx.stroke();
    // 车次牌延后到所有道岔、列车定位和引线之后绘制。
    labelLayer.push(()=>{
    // 整块绿底牌体 + 向外突出的白色箭头；命中范围包含完整箭头。
    const left=lx-half,top=ly-labelH/2,direction=p.dir==='down'?1:-1,tip=lx+direction*half;
    const arrowW=11,bodyLeft=left+(direction<0?arrowW:0),bodyW=labelW-arrowW;
    ctx.fillStyle=p.kind==='pre'||p.kind==='parked'?HMI.parked:HMI.labelFill;
    ctx.fillRect(bodyLeft,top,bodyW,26);
    ctx.fillStyle=HMI.arrow;ctx.beginPath();ctx.moveTo(tip,top+13);ctx.lineTo(tip-direction*arrowW,top);ctx.lineTo(tip-direction*arrowW,top+26);ctx.closePath();ctx.fill();
    ctx.fillStyle=HMI.label;ctx.font='18px "Times New Roman",SimSun,serif';ctx.textAlign='center';
    // 显示仿真编号，车底已编码在前三位，不再重复附加(Cn)。
    ctx.fillText(displayServiceCode(p.svc),bodyLeft+bodyW/2,top+19,bodyW-8);
    if(opts.selSvc===p.id) {
      ctx.strokeStyle=HMI.selected;ctx.lineWidth=2;ctx.beginPath();
      ctx.moveTo(tip-direction*arrowW,top);ctx.lineTo(tip,top+13);ctx.lineTo(tip-direction*arrowW,top+26);
      ctx.lineTo(lx-direction*half,top+26);ctx.lineTo(lx-direction*half,top);ctx.closePath();ctx.stroke();
    }
    const detail=p.kind==='turn'?`${displayServiceCode(state.svcState[p.turn.to]?.svc)} ${fmtOff(Math.max(0,p.until-state.t))}`:p.kind==='pre'?`待发 ${fmtHM(p.until)}`:p.kind==='parked'?'留驻':p.kind==='dwell'?`${st.seg.waitingForTime && st.seg.action==='乘降'?'待点':st.seg.action} ${fmtOff(st.events[st.seg.j].dep-state.t)}`:st.seg.action.includes('信号停车')?st.seg.signalWait?.blockId?'区段信号前待避':'进站信号前待避':st.seg.action.includes('紧急停车')?'紧急停车':st.seg.action.includes('紧急制动')?`紧急制动 ${Math.round(st.seg.speed)}`:`${Math.round(st.seg.speed).toString().padStart(3,'0')} km/h · ${passing?'越站':'C'+p.svc.set}`;
    ctx.font='11px Consolas,"Microsoft YaHei",monospace';ctx.fillStyle=HMI.detail;ctx.fillText(detail,lx,ly+18,labelW-4);
    });
    // 轨道上的列车定位使用白色矩形和橙色前端，不再复用闭塞三角。
    const sign=p.dir==='down'?1:-1,head=X(p.x),bodyX=sign>0?head-17:head;
    ctx.fillStyle=HMI.train;ctx.fillRect(bodyX,Y(p.y)-3.5,17,7);
    ctx.fillStyle=HMI.label;ctx.fillRect(sign>0?head-3:head,Y(p.y)-3.5,3,7);
    hits.trains.push({id:p.id,kind:p.kind,panel:local?'detail':'main',svcId:p.kind==='turn'?p.turn.to:p.svc.id,x:X(p.x),y:Y(p.y),labelX:lx,labelY:ly,labelW,labelH,labelKey,autoLabelX,autoLabelY});
  }
  return ()=>{ for(const paint of labelLayer) paint(); };
}


function drawYard(canvas, state, view, opts = {}) {
  const { ctx, w, h } = fitCanvas(canvas);
  ctx.fillStyle = HMI.bg; ctx.fillRect(0, 0, w, h);
  const panels=yardPanels(w,h,opts.station);
  const hits=drawStationWiring(canvas,opts.mainView||{zoom:1,px:0,py:0},panels.overview,state,opts);
  const detail=drawStationWiring(canvas,view,panels.detail,state,opts);
  hits.detail=detail.stations[0]||null;hits.detailTop=panels.detail.top;
  hits.detailTurnouts=detail.turnouts;
  hits.detailTrains=detail.trains;hits.trains.push(...detail.trains);
  ctx.strokeStyle=HMI.divider;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(0,panels.detail.top-.5);ctx.lineTo(w,panels.detail.top-.5);ctx.stroke();
  return hits;
}

function drawStationWiring(canvas,view,pane,state=null,opts={}) {
  const { ctx, w } = fitCanvas(canvas);
  const local=Number.isInteger(pane.station);
  const {X,Y,sy,oy}=local?yardPaneProjection(w,pane,view):yardOperatingProjection(w,pane,view);
  const hits = { trains: [], stations: [] }, cx = YGEO.cx;
  ctx.save();ctx.beginPath();ctx.rect(0,pane.top,w,pane.height);ctx.clip();
  ctx.fillStyle=HMI.bg;ctx.fillRect(0,pane.top,w,pane.height);
  ctx.lineJoin = 'miter'; ctx.lineCap = 'butt'; ctx.shadowBlur = 0;
  const line = (a, b, c, d, color = HMI.track, width = 2) => {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(X(a), Y(b)); ctx.lineTo(X(c), Y(d)); ctx.stroke();
  };
  const text = (str, x, y, color = HMI.dim, size = 11, align = 'center') => {
    ctx.font = `${size>=16?"bold ":""}${size}px SimSun, "Microsoft YaHei", serif`; ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(str, X(x), Y(y));
  };
  const platform = (x, y, width, label, reserved = false, edges = [-Math.sign(y)]) => {
    const top = Y(y - 2.4), bottom = Y(y + 2.4), left = X(x - width / 2), right = X(x + width / 2);
    ctx.fillStyle = reserved ? HMI.platformIdle : HMI.platform; ctx.fillRect(left, top, right - left, bottom - top);
    ctx.strokeStyle = reserved ? HMI.platformIdleBorder : HMI.platformBorder; ctx.lineWidth = 1; ctx.strokeRect(left, top, right - left, bottom - top);
    text(label, x, y + 2, HMI.platformText, 10);
    // 用户指定的常亮站台边缘标识，与列车、车门和进路状态无关。
    for(const side of edges) line(x-width/2,y+side*4,x+width/2,y+side*4,HMI.signalGreen,3);
  };
  const islandPlatform=(x,y,width,first,second,reserved=false)=>{
    const left=X(x-width/2),right=X(x+width/2);
    ctx.fillStyle=reserved?HMI.platformIdle:HMI.platform;
    ctx.fillRect(left,Y(y-5.9),right-left,Y(y+5.9)-Y(y-5.9));
    ctx.strokeStyle=reserved?HMI.platformIdleBorder:HMI.platformBorder;ctx.lineWidth=1;
    ctx.strokeRect(left,Y(y-5.9),right-left,Y(y+5.9)-Y(y-5.9));
    line(x-width/2,y,x+width/2,y,ctx.strokeStyle,1);
    text(first+' 站台',x,y-1.5,HMI.platformText,10);
    text(second+' 站台',x,y+5.5,HMI.platformText,10);
    for(const edge of [-7.5,7.5]) line(x-width/2,y+edge,x+width/2,y+edge,HMI.signalGreen,3);
  };
  const buffer = (x, y) => { line(x, y - 4, x, y + 4, HMI.buffer, 3); line(x - 4, y - 4, x, y - 4, HMI.buffer, 2); line(x - 4, y + 4, x, y + 4, HMI.buffer, 2); };

  if(!local) {
    for(let i=0;i<YS.length-1;i++) for(const y of [-9,9])
      line(cx[i]+YS[i].halfW,y,cx[i+1]-YS[i+1].halfW,y);
  } else {
    const selected=YS[pane.station];
    for(const y of selected.kind==='termH'?HQ_FIELD.throughTracks:[-9,9]) {
      line(pane.x0,y,cx[pane.station]-selected.halfW,y,selected.kind==='termH'?HMI.reserved:HMI.track);
      if(selected.kind!=='termP') line(cx[pane.station]+selected.halfW,y,pane.x1,y,selected.kind==='termH' && Math.abs(y)>9?HMI.reserved:HMI.track);
    }
  }
  for (let i = 0; i < YS.length; i++) {
    const S = YS[i], x = cx[i], hw = S.halfW;
    if(local ? i!==pane.station : X(x)<0 || X(x)>w) continue;
    if (S.kind === 'termH') {
      for (const [a,b,c,d] of hongqiaoTrackSegments()) {
        const through = a === -hw && c === hw;
        const active = Math.abs(b) === 9 && Math.abs(d) === 9 && (through || a > 0);
        if (through && active) {
          // 北端贯通关系照图保留，现有运行图不模拟北端列车。
          line(x+a,b,x-ARRIVAL_HALF_WIDTH,d,HMI.reserved,2); line(x-ARRIVAL_HALF_WIDTH,b,x+c,d);
        } else line(x+a,b,x+c,d,active ? HMI.track : HMI.reserved,active ? 3 : 2);
      }
      // 五座实体站台按东到西标注九个站台侧，保持既有股道几何。
      platform(x,-36,PLATFORM_WIDTH,'1 站台',true);
      [-18,0,18,36].forEach((y,j)=>islandPlatform(x,y,PLATFORM_WIDTH,2+j*2,3+j*2,y===36));
      const compassY=local?(pane.top+130-oy)/sy:-54;
      text('← 北端',x-274,compassY,HMI.orientation,11);
      text('南端 →',x+274,compassY,HMI.orientation,11);
      text('东侧 ↑',local?x-160:x,compassY,HMI.orientation,10);
      text('西侧 ↓',local?x+160:x,52,HMI.orientation,10);
    } else if (S.kind === 'termP') {
      for(const [a,b,c,d] of pvg12TrackSegments()) line(x+a,b,x+c,d);
      for(const y of PVG12_FIELD.mainTracks) buffer(x+PVG12_FIELD.bufferX,y);
      // 岛式站台两侧分别标号，不改变两条到发线及原地折返径路。
      // 一座连续岛台，1/2为同一实体的两个站台侧；中间不留背景缝隙。
      islandPlatform(x,0,PLATFORM_WIDTH,1,2);
      text('越行线',x,-29,HMI.orientation,10);text('越行线',x,30,HMI.orientation,10);
      ctx.setLineDash([5, 4]); line(x + 159, -9, x + 244, -9, HMI.reserved, 2); line(x + 159, 9, x + 244, 9, HMI.reserved, 2); ctx.setLineDash([]);
      text('后通段',x+204,48,HMI.future,11);
    } else {
      line(x - hw, -9, x + hw, -9); line(x - hw, 9, x + hw, 9);
      if (S.kind === 'pass4') {
        for (const sign of [-1, 1]) {
          for (const [a, b, c, d] of passingTrackSegments(sign < 0 ? 'down' : 'up')) line(x + a, b, x + c, d);
          platform(x,sign*YG.sideY4,PASSING_TRACK.platformWidth,sign<0?'1 站台':'2 站台');
        }
      } else if (S.kind === 'sln4') {
        for (const sign of [-1, 1]) {
          line(x - ARRIVAL_HALF_WIDTH, sign * 30, x + ARRIVAL_HALF_WIDTH, sign * 30, HMI.reserved, 2);
          line(x + ARRIVAL_HALF_WIDTH, sign * 30, x + ARRIVAL_HALF_WIDTH + (30 - 9) * TURNOUT_RUN, sign * 9, HMI.reserved, 2);
          platform(x, sign * 19.5, PLATFORM_WIDTH, sign < 0 ? '1 站台' : '2 站台',false,[-1,1]);
        }
        text('上海南站支线预留', x - 103, -44, HMI.future, 11);
      } else {
        platform(x, -17, PLATFORM_WIDTH, '1 站台'); platform(x, 17, PLATFORM_WIDTH, '2 站台');
      }
    }
    if (i !== 0) for (const [a, b, c, d] of crossoverSegments(i)) line(x + a, b, x + c, d);
    const labelTop=local && i===0
      ? Math.max(pane.top+43,Math.min(pane.top+59,Y(-38.4)-60))
      : pane.top+59;
    const titleY = Math.max(-130, (labelTop - oy) / sy);
    text(!local && w<900 && i!==0?S.short:S.name,x,titleY,HMI.name,local?24:22);
    text(S.code,x,titleY+16/sy,HMI.code,11);
    if(S.transfers.length) text(S.transfers.join(' / '),x,titleY-23/sy,HMI.dim,11);
    if(state) {
      const lamps=[['进路',state.rail.routes.some(r=>r.si===i),HMI.proceed],['占用',yardStationOccupied(state.rail,i),HMI.occupied]];
      lamps.forEach(([name,on,color],j)=>{const px=X(x)+(j-.5)*57,py=Y(titleY)+38;
        ctx.beginPath();ctx.arc(px,py,4.5,0,Math.PI*2);ctx.fillStyle=on?color:HMI.bg;ctx.fill();ctx.strokeStyle=HMI.statusBorder;ctx.lineWidth=1.5;ctx.stroke();
        ctx.font='bold 11px SimSun,serif';ctx.fillStyle=HMI.name;ctx.textAlign='center';ctx.fillText(name,px,py+18);
      });
    }
    if(X(x)>=0 && X(x)<=w) hits.stations.push({idx:i,x0:Math.max(0,X(x-hw)),x1:Math.min(w,X(x+hw)),y0:Math.max(pane.top+28,Y(titleY)-20),y1:Math.min(pane.top+pane.height,Y(65))});
  }

  const paintLabels=state?drawOperatingState(ctx,w,pane,state,view,{X,Y,sy,oy},hits,opts):null;
  if (local) {
    hits.turnouts = yardTurnoutStates(state,pane.station);
    drawTurnoutBlades(ctx,hits.turnouts,X,Y);
    drawTurnoutNumbers(ctx,hits.turnouts,X,Y);
  } else {
    for (let si=0;si<YS.length;si++) drawTurnoutBlades(ctx,yardTurnoutStates(state,si),X,Y);
  }
  if(!local) {
    ctx.strokeStyle=HMI.frame;ctx.lineWidth=1;ctx.strokeRect(.5,pane.top+.5,w-1,pane.height-1);
  }
  // 指示灯使用当前仿真数据，不模仿没有模型支持的现场设备。
  ctx.font='11px "Microsoft YaHei",sans-serif';ctx.textAlign='left';ctx.fillStyle=HMI.heading;
  ctx.fillText(local?YS[pane.station].name+' · 站场放大':'机场联络线 · 站场监视',14,pane.top+19);
  const indicators=state?[
    ['进路',state.rail.routes.some(r=>!local||r.si===pane.station),HMI.routeLamp],
    ['占用',YS.some((_,i)=>(!local||i===pane.station)&&yardStationOccupied(state.rail,i)),HMI.occupiedLamp]
  ]:[];
  indicators.forEach(([label,on,color],j)=>{const px=w-133+j*66;ctx.beginPath();ctx.arc(px,pane.top+15,4,0,Math.PI*2);ctx.fillStyle=on?color:HMI.statusOff;ctx.fill();ctx.strokeStyle=on?color:HMI.statusOffBorder;ctx.stroke();ctx.fillStyle=HMI.statusText;ctx.fillText(label,px+9,pane.top+19);});
  if(paintLabels) paintLabels();
  ctx.restore();
  return hits;
}

function yardHit(hits, mx, my) {
  // 与绘制顺序一致，重叠时先选择最上面的窗体；窗体优先于轨道上的车头。
  for (const h of hits.trains.slice().reverse()) {
    if (Math.abs(mx - h.labelX) <= h.labelW / 2 + 3 && Math.abs(my - h.labelY) <= h.labelH / 2 + 3) return { type: 'train', item: h };
  }
  for (const h of hits.trains.slice().reverse()) {
    if (Math.hypot(mx - h.x, my - h.y) < 12) return { type: 'train', item: h };
  }
  for (const st of hits.stations) if (mx >= st.x0 && mx <= st.x1 && my >= st.y0 && my <= st.y1) return { type: 'station', item: st };
  return null;
}
