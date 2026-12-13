/* 全线总览与单站配线：校验边界、统一比例、水平展开和缩放锚点。 */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..','src');
const source=['data.js','engine.js','yard.js','yard_hmi.js'].map(f=>fs.readFileSync(path.join(root,f),'utf8')).join('\n');
const {YS,YGEO,crossoverSegments,passingTrackSegments,hongqiaoTrackSegments,pvg12TrackSegments,yardPanels,yardPaneProjection}=new Function(source+';return {YS,YGEO,crossoverSegments,passingTrackSegments,hongqiaoTrackSegments,pvg12TrackSegments,yardPanels,yardPaneProjection};')();
let passed=0;
const near=(a,b)=>Math.abs(a-b)<1e-7;
const check=(ok,msg)=>{assert.ok(ok,msg);passed++;console.log('PASS',msg);};
const view={zoom:1,px:0,py:0};
for(const [w,h] of [[1210,860],[938,661],[628,570]]) {
  const panes=YS.map(s=>yardPanels(w,h,s.idx).detail),proj=panes.map(p=>yardPaneProjection(w,p,view));
  check(panes.every(p=>near(p.top,(h-29)/2+1) && near(p.top+p.height,h)),w+'宽：上屏保留原高度，下屏使用所选站独立区域');
  check(proj.every((p,i)=>near(p.X(YGEO.cx[i]),w/2)),w+'宽：所选站均居中横向展开');
  check(proj.every((p,i)=>p.X(YGEO.cx[i]-YS[i].halfW)>=40 && p.X(YGEO.cx[i]+YS[i].halfW)<=w-40),w+'宽：七站完整站场均在下屏内');
  check(proj.every((p,i)=>near(p.X(YGEO.cx[i]+50)-p.X(YGEO.cx[i]-50),(proj[1].X(YGEO.cx[1]+50)-proj[1].X(YGEO.cx[1]-50)))),w+'宽：各站横向比例保持100%');
  const samples=[];
  for(const si of [0,2,3,4,5]) for(const s of crossoverSegments(si)) samples.push({si,s});
  for(const si of [2,4]) for(const dir of ['down','up']) for(const s of passingTrackSegments(dir)) samples.push({si,s});
  for(const s of hongqiaoTrackSegments()) samples.push({si:0,s});
  for(const s of pvg12TrackSegments()) samples.push({si:6,s});
  const slopes=samples.filter(({s})=>s[1]!==s[3]).map(({si,s})=>Math.abs((proj[si].Y(s[3])-proj[si].Y(s[1]))/(proj[si].X(YGEO.cx[si]+s[2])-proj[si].X(YGEO.cx[si]+s[0]))));
  check(slopes.every((n,i)=>near(n/(samples.filter(({s})=>s[1]!==s[3])[i].si===0?1.25:1),slopes[0]/(samples.filter(({s})=>s[1]!==s[3])[0].si===0?1.25:1))),w+'宽：虹桥仅纵向放大25%，其余站道岔角度不变');
  check(proj[6].X(YGEO.cx[6]+244)<w-40,w+'宽：PVG12越行线、车挡与后通段完整显示');
  for(let i=0;i<YS.length;i++) {
    const z=yardPaneProjection(w,panes[i],{zoom:2,px:37,py:-25});
    const center=panes[i].top+panes[i].height*.54;
    for(const x of [panes[i].x0,YGEO.cx[i],panes[i].x1]) assert.ok(near(z.X(x),w/2+2*(proj[i].X(x)-w/2)+37));
    for(const y of [-45,0,45]) assert.ok(near(z.Y(y),center+2*(proj[i].Y(y)-center)-25));
  }
  check(true,w+'宽：局部缩放和平移保持站场形状');
}
check(yardPanels(1210,860,99).detail.station===0 && yardPanels(1210,860,-1).detail.station===0,'无效车站索引回退至虹桥');
console.log(passed+' layout checks passed.');
