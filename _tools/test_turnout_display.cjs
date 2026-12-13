'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const source=['data.js','engine.js','yard.js','yard_hmi.js'].map(f=>fs.readFileSync(path.join(__dirname,'../src',f),'utf8')).join('\n');
const {yardTurnoutStates,YGEO}=new Function(source+';return {yardTurnoutStates,YGEO};')();
const state=r=>({rail:{routes:[r]}});
let n=0;function check(ok,msg){assert.ok(ok,msg);n++;console.log('PASS',msg);}
for(const si of [2,4]) for(const dir of ['down','up']) for(const kind of ['entry','exit']) {
 const r={si,dir,kind,side:dir==='down'?1:2,locked:true,skipStops:[]};
 const stop=yardTurnoutStates(state(r),si);
 check(stop.some(p=>p.reverse&&p.locked),'停站侧线道岔转侧向 '+si+'/'+dir+'/'+kind);
 const pass=yardTurnoutStates(state({...r,skipStops:[si]}),si);
 check(!pass.some(p=>p.reverse),'越站正线保持直向 '+si+'/'+dir+'/'+kind);
 check(!yardTurnoutStates(state({...r,locked:false}),si).some(p=>p.reverse||p.locked),'预告不能改变尖轨显示 '+si+'/'+dir+'/'+kind);
 check(stop.every(p=>Math.abs(p.y)===9),'侧线折角不误画成道岔 '+si);
}
for(const si of [0,5]) {
 const cross=yardTurnoutStates(state({si,kind:'exit',dir:'down',side:2,locked:true,skipStops:[]}),si);
 check(cross.some(p=>p.reverse),'跨线锁闭显示侧向 '+si);
 const straight=yardTurnoutStates(state({si,kind:'exit',dir:'down',side:1,locked:true,skipStops:[]}),si);
 check(!straight.some(p=>p.reverse),'同股直行不误转岔 '+si);
}
check(yardTurnoutStates(null,1).length===0,'中春路不新增道岔');
check(yardTurnoutStates(null,6).every(p=>!p.reverse&&Math.abs(p.y)===9),'浦东外侧绕行线未选支路断开');
const expectedCounts=[26,0,6,4,6,4,4];
for(const [si,count] of expectedCounts.entries()) {
 const off=yardTurnoutStates(null,si);
 const on=yardTurnoutStates(state({si,kind:'exit',dir:'down',side:2,locked:true,skipStops:[]}),si);
 const prefix=String(si+1).padStart(2,'0');
 const ids=off.map(p=>p.id).sort();
 check(ids.length===count && ids.every((id,i)=>id===prefix+'-'+String(i+1).padStart(2,'0')),
  '道岔编号唯一且连续 '+si);
 assert.deepEqual(on.map(p=>[p.x,p.y,p.id]),off.map(p=>[p.x,p.y,p.id]));
}
console.log(n+' turnout display checks passed.');
