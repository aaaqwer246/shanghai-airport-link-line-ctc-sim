/* 微信公众号：Guillaume的工作间 */
/* ============================================================
 * 市域机场线 OCC 调度仿真系统 · 仿真引擎
 *  - 确定性重放：给定仿真时刻 t 与指令集，状态可完整重算（支持任意跳转/回放）
 *  - 延误沿车底交路顺延；单线区段约束（度假区—浦东）触发待避
 * ============================================================ */
'use strict';

const MOTION_CACHE = new Map();
function turnoutKmRange(si,sign=1) {
  const km=STATIONS[si].km;
  // 虹桥只限制实际经过的南端中间渡线；按行进方向保留200.5m车尾出清距离。
  if(si===0) return [km+(MODEL.HQ_TURNOUT_START-(sign<0?MODEL.TRAIN_LENGTH:0))/1000,
    km+(MODEL.HQ_TURNOUT_END+(sign>0?MODEL.TRAIN_LENGTH:0))/1000];
  // 度假区只保护浦东侧跨线渡线，并保留车尾出岔距离；西侧直股不套用45。
  return si===5?[km+(MODEL.DJQ_TURNOUT_START-(sign<0?MODEL.TRAIN_LENGTH:0))/1000,km+(MODEL.DJQ_TURNOUT_END+(sign>0?MODEL.TRAIN_LENGTH:0))/1000]:[km-MODEL.TURNOUT_ZONE/1000,km+MODEL.TURNOUT_ZONE/1000];
}
function platformKmRange(si,sign) {
  const km=STATIONS[si].km,half=MODEL.PLATFORM_LENGTH/2000;
  // 贴站台80限制覆盖实际200m站台，直至车尾离开。
  return sign>0?[km-half,km+half+MODEL.TRAIN_LENGTH/1000]:[km-half-MODEL.TRAIN_LENGTH/1000,km+half];
}
function trackingClearBlocks() {
  return Math.ceil((MODEL.MAX_SPEED**2/(2*MODEL.BRAKE)+MODEL.TRAIN_LENGTH+MODEL.BLOCK_STOP_MARGIN)/MODEL.BLOCK_LENGTH)+1;
}
/* 以空间步长做牵引/制动包络，保持区间限速与加减速度。
 * 运行时分富余留到车站待点，不同比压低速度；不可行的配置显式标记。
 */
function motionProfile(fromSi,toSi,duration,speedLimits=160,route={turnouts:[],platforms:[0,1,3,5,6]},initial={distance:0,speed:0},stopAt=null) {
  const caps=Array.isArray(speedLimits)?speedLimits:Array(6).fill(speedLimits);
  const low=Math.min(fromSi,toSi),high=Math.max(fromSi,toSi),used=caps.slice(low,high);
  const turnouts=route.turnouts.filter(si=>si>=low && si<=high),platforms=route.platforms.filter(si=>si>=low && si<=high);
  const key=`${fromSi}/${toSi}/${used.join(',')}/T${turnouts.join(',')}/P${platforms.join(',')}/S${initial.distance}/${initial.speed}/E${stopAt}`;
  if(MOTION_CACHE.has(key)) {
    const p=MOTION_CACHE.get(key);return {...p,feasible:!p.closed && duration>=p.minimum-.001,scheduledDuration:duration};
  }
  const sign=toSi>fromSi?1:-1,distance=stopAt??Math.abs(STATIONS[toSi].km-STATIONS[fromSi].km)*1000;
  const turnoutRanges=turnouts.map(si=>turnoutKmRange(si,sign));
  const platformRanges=platforms.map(si=>platformKmRange(si,sign));
  const count=Math.ceil(distance/20),step=20,grid=new Set(Array.from({length:count+1},(_,i)=>Math.min(distance,i*step)));
  grid.add(initial.distance);
  for(let si=low;si<=high;si++) {
    const d=sign*(STATIONS[si].km-STATIONS[fromSi].km)*1000;
    const range=turnoutKmRange(si,sign).map(km=>sign*(km-STATIONS[fromSi].km)*1000);
    const platformRange=platformKmRange(si,sign).map(km=>sign*(km-STATIONS[fromSi].km)*1000);
    for(const x of [d,d-MODEL.ARRIVAL_LENGTH/2,d+MODEL.ARRIVAL_LENGTH/2,d-MODEL.STATION_ZONE,d+MODEL.STATION_ZONE,...range,...platformRange]) if(x>0 && x<distance) grid.add(x);
  }
  const positions=Array.from(grid).filter(x=>x>=initial.distance).sort((a,b)=>a-b).filter((x,i,all)=>i===0 || x-all[i-1]>1e-6);
  positions[positions.length-1]=distance;
  const startKm=STATIONS[fromSi].km+sign*initial.distance/1000;
  const endKm=STATIONS[fromSi].km+sign*distance/1000;
  const closed=used.some((cap,i)=>cap===0 && STATIONS[low+i+1].km>Math.min(startKm,endKm)+1e-9 && STATIONS[low+i].km<Math.max(startKm,endKm)-1e-9);
  if(closed) {
    const speed=initial.speed/3.6,stopDistance=Math.min(distance,initial.distance+speed**2/(2*MODEL.BRAKE));
    const p={distance,step,positions,v:positions.map(()=>0),times:[0,Infinity],initial,stopDistance,closed:true,feasible:false,minimum:Infinity,duration:Infinity,scheduledDuration:duration};
    MOTION_CACHE.set(key,p);return p;
  }
  const v=positions.map(d=>{
    const km=STATIONS[fromSi].km+sign*d/1000;
    let limit=160;
    for(let si=low;si<high;si++) if(km>=STATIONS[si].km-1e-9 && km<=STATIONS[si+1].km+1e-9) limit=Math.min(limit,caps[si]);
    const turnout=turnoutRanges.some(([a,b])=>km>=a-1e-10 && km<=b+1e-10);
    const platform=platformRanges.some(([a,b])=>km>=a-1e-10 && km<=b+1e-10);
    return Math.min(MODEL.MAX_SPEED,limit/3.6,turnout?MODEL.TURNOUT_SPEED:Infinity,platform?MODEL.PLATFORM_SPEED:Infinity);
  });
  if(initial.distance===0 && initial.speed===0) {
    v[0]=0;
    for(let i=1;i<v.length;i++) v[i]=Math.min(v[i],Math.sqrt(v[i-1]**2+2*MODEL.ACCEL*(positions[i]-positions[i-1])));
    v[v.length-1]=0;
    for(let i=v.length-2;i>=0;i--) v[i]=Math.min(v[i],Math.sqrt(v[i+1]**2+2*MODEL.BRAKE*(positions[i+1]-positions[i])));
  } else {
    // 先求剩余线路的制动目标，再从真实速度延续；降限速时减速，不瞬间改速度。
    v[v.length-1]=0;
    for(let i=v.length-2;i>=0;i--) v[i]=Math.min(v[i],Math.sqrt(v[i+1]**2+2*MODEL.BRAKE*(positions[i+1]-positions[i])));
    v[0]=initial.speed/3.6;
    for(let i=1;i<v.length;i++) {
      const dx=positions[i]-positions[i-1],minimum=Math.sqrt(Math.max(0,v[i-1]**2-2*MODEL.BRAKE*dx));
      v[i]=Math.max(minimum,Math.min(v[i],Math.sqrt(v[i-1]**2+2*MODEL.ACCEL*dx)));
    }
  }
  const times=[0];
  for(let i=1;i<v.length;i++) times.push(times[i-1]+2*(positions[i]-positions[i-1])/(v[i]+v[i-1]));
  const minimum=times[times.length-1];
  const p={distance,step,positions,v,times,feasible:duration>=minimum-.001,minimum,duration:minimum,scheduledDuration:duration};
  if(MOTION_CACHE.size>256) MOTION_CACHE.clear();MOTION_CACHE.set(key,p);return p;
}

function motionAt(profile,elapsed) {
  if(profile.pieces) {
    let piece=profile.pieces[0];
    for(const p of profile.pieces) if(p.at<=elapsed) piece=p;
    const motion=motionAt(piece.profile,elapsed-piece.at);
    if(elapsed>=piece.at+piece.profile.duration && piece!==profile.pieces[profile.pieces.length-1]) {motion.action='信号停车';motion.signalWait=piece.wait;}
    return motion;
  }
  if(profile.closed) {
    const initial=profile.initial||{distance:0,speed:0},v=initial.speed/3.6,brake=profile.brake||MODEL.BRAKE,dt=Math.max(0,Math.min(elapsed,v/brake));
    const speed=Math.max(0,v-brake*dt)*3.6;
    return {distance:Math.min(profile.stopDistance??initial.distance,initial.distance+v*dt-.5*brake*dt**2),speed,action:profile.emergency?(speed>.001?'紧急制动':'紧急停车'):(speed>.001?'限速制动':'限速停车'),feasible:false};
  }
  const {times,v,positions,distance}=profile;
  if(elapsed<=0) return {distance:positions[0],speed:v[0]*3.6,action:v[0]>0?'巡航':'起步',feasible:profile.feasible};
  if(elapsed>=profile.duration-1e-8) return {distance,speed:0,action:'停车',feasible:profile.feasible};
  let lo=0,hi=times.length-1;
  while(hi-lo>1) {const mid=(hi+lo)>>1;if(times[mid]<=elapsed) lo=mid;else hi=mid;}
  const dt=elapsed-times[lo],acc=(v[hi]-v[lo])/(times[hi]-times[lo]);
  return {distance:Math.min(distance,positions[lo]+v[lo]*dt+.5*acc*dt**2),speed:Math.max(0,v[lo]+acc*dt)*3.6,
    action:acc>.001?'加速':acc<-.001?'制动':v[lo]<=MODEL.TURNOUT_SPEED+.01?'限速':'巡航',feasible:profile.feasible};
}

function motionTimeAtDistance(profile,distance) {
  if(profile.pieces) {
    for(const piece of profile.pieces) if(distance<=piece.profile.distance+1e-7) return piece.at+motionTimeAtDistance(piece.profile,distance);
    return Infinity;
  }
  if(profile.closed) {
    const initial=profile.initial||{distance:0,speed:0},v=initial.speed/3.6,d=distance-initial.distance,brake=profile.brake||MODEL.BRAKE;
    if(d<0) return 0;
    if(distance>profile.stopDistance+1e-7 || v===0) return Infinity;
    return (v-Math.sqrt(Math.max(0,v*v-2*brake*d)))/brake;
  }
  const {positions,v,times}=profile;
  if(distance<=positions[0]) return 0;
  if(distance>=profile.distance) return profile.duration;
  let lo=0,hi=positions.length-1;
  while(hi-lo>1) {const mid=(lo+hi)>>1;if(positions[mid]<=distance) lo=mid;else hi=mid;}
  const dx=distance-positions[lo],acc=(v[hi]**2-v[lo]**2)/(2*(positions[hi]-positions[lo]));
  const target=Math.sqrt(Math.max(0,v[lo]**2+2*acc*dx));
  return times[lo]+(dx===0?0:2*dx/(v[lo]+target));
}

function motionWithSignalWait(from,to,duration,caps,route,initial,start,waits) {
  // 上游尚未放行时起步为 Infinity；不要用 Infinity-Infinity 拼接等待时间。
  if(!Number.isFinite(start)) return motionProfile(from,to,duration,caps,route,initial);
  let position=initial,offset=0;const pieces=[];
  for(const wait of waits) {
    if(wait.distance<position.distance-1e-6) continue;
    const p=motionProfile(from,to,duration,caps,route,position,wait.distance);
    pieces.push({at:offset,profile:p,wait});offset=Math.max(offset+p.duration,wait.until-start);
    position={distance:wait.distance,speed:0};
  }
  const last=motionProfile(from,to,duration,caps,route,position);
  pieces.push({at:offset,profile:last});
  return {pieces,distance:last.distance,duration:offset+last.duration,minimum:offset+last.duration,feasible:false};
}

// 同向180秒追踪、闭塞区段防护与站台股道预约；使用实际运行和车尾出清时刻。
function enforceOccupancy(states,services,dispatch,frontier) {
  const resources=new Map();let changed=false;
  dispatch.trackTimes={};dispatch.crossingTimes={};
  const clearBlocks=trackingClearBlocks(),arrivalHalf=MODEL.ARRIVAL_LENGTH/2;
  const add=task=>{if(!Number.isFinite(task.from)) return;(resources.get(task.key)||resources.set(task.key,[]).get(task.key)).push(task);};
  const update=(map,id,j,value,cause)=>{
    const row=map[id]||(map[id]={}),old=row[j]??-Infinity;
    if(value>old+.001) {row[j]=value;dispatch.causes[`${id}/${j}`]=cause;changed=true;}
  };
  const nextById={};const lastBySet={};
  for(const svc of services) {if(lastBySet[svc.set]) nextById[lastBySet[svc.set].id]=svc.id;lastBySet[svc.set]=svc;}
  const point=(st,j,d)=>{
    const leg=st.legs[j];return leg.start+motionTimeAtDistance(leg.profile,d);
  };
  for(const svc of services) {
    const st=states[svc.id],seed=st.planSeed,yards=[],trackTimes={},crossings=[];
    if(dispatch.rankTimes[svc.id]===undefined) {
      // 已获准越行的车次要在整个后续走廊保持先行顺序，避免下游又按侧线车的位置反排。
      const through=seed?.seg?.kind==='run' && seed.skipStops.some(si=>{
        const j=seed.events.findIndex(e=>e.si===si);
        return j>0 && seed.events[j].arr>=frontier && seed.yardTimes[j].lockFrom<=frontier;
      });
      dispatch.rankTimes[svc.id]=seed?.phase==='run'?(through?-2e9:-1e9)-(svc.dir==='down'?1:-1)*seed.seg.km:svc.depAbs;
    }
    const corridorRank=dispatch.rankTimes[svc.id];
    for(let j=0;j<6;j++) {
      const a=st.events[j],b=st.events[j+1],si=Math.min(a.si,b.si),lane=si===5?serviceLane(svc,6):svc.dir==='down'?1:2;
      const base={id:svc.id,owner:svc.set,j,dir:svc.dir,priority:svc.ev[j].dep,rank:corridorRank};
      add({...base,key:`B/${si}/${lane}`,kind:'opposing',from:a.dep,to:b.arr+MODEL.BLOCK_RELEASE});
      add({...base,key:`H/${si}/${lane}/${svc.dir}`,kind:'headway',from:a.dep,to:a.dep+MODEL.MIN_HEADWAY});
      const sign=svc.dir==='down'?1:-1,leg=st.legs[j];
      const track=RAIL_BLOCKS.filter(block=>block.si===si && block.lane===lane).sort((a,b)=>sign*(a.from-b.from));
      for(let k=0;k<track.length;k++) {
        const block=track[k],protectedStart=track[Math.max(0,k-clearBlocks+1)],entryKm=sign>0?protectedStart.from:protectedStart.to,exitKm=sign>0?block.to:block.from;
        const originKm=STATIONS[a.si].km-sign*leg.d0/1000;
        const throughStart=a.skipped && Number.isFinite(a.dep) && j>0 && a.signalHoldUntil===undefined?Math.max(point(st,j-1,Math.max(0,st.legs[j-1].d1-MODEL.ROUTE_APPROACH*1000)),dispatch.arrivals[svc.id]?.[j]??-Infinity):a.dep-MODEL.DOOR_CONFIRM;
        let from=k<clearBlocks?throughStart:point(st,j,sign*(entryKm-originKm)*1000);
        const prior=seed?.trackTimes?.[block.id];
        if(prior && prior.from<=frontier && prior.to>frontier) from=prior.from;
        // 解除扣车产生的申请即使恰好落在命令时刻，也不属于此前已取得的锁闭。
        else if(seed && from<=frontier && (!prior || prior.from>frontier)) from=frontier+.01;
        let to=point(st,j,sign*(exitKm-originKm)*1000+MODEL.TRAIN_LENGTH)+.05;
        if(prior && prior.to<=frontier) {from=prior.from;to=prior.to;}
        trackTimes[block.id]={from,to};
        add({...base,key:`R/${block.id}`,kind:'track',from,to,stopKm:entryKm-sign*MODEL.BLOCK_STOP_MARGIN/1000,blockId:block.id,departureGuard:k<clearBlocks});
      }
    }
    for(let j=0;j<7;j++) {
      const e=st.events[j],si=e.si,lane=serviceLane(svc,si),bypass=e.skipped && [2,4].includes(si);
      let from=j===0?st.originEntry:point(st,j-1,Math.max(0,st.legs[j-1].d1-arrivalHalf));
      let to;
      if(j<6) to=point(st,j,Math.min(st.legs[j].profile.distance,st.legs[j].d0+arrivalHalf+MODEL.TRAIN_LENGTH));
      else {
        const next=nextById[svc.id] && states[nextById[svc.id]];
        to=next?point(next,0,arrivalHalf+MODEL.TRAIN_LENGTH):si===0?e.arr+90:Infinity;
      }
      to+=.05; // 一个显示周期的车尾边界出清余量，避免在恰好触边时同时占用。
      const prior=seed && seed.yardTimes && seed.yardTimes[j];
      if(prior && prior.from<=frontier) from=prior.from;
      if(prior && prior.to<=frontier) to=prior.to;
      const approach=j>0?point(st,j-1,Math.max(0,st.legs[j-1].d1-MODEL.ROUTE_APPROACH*1000)):from;
      let lockFrom=j>0?Math.max(approach,dispatch.arrivals[svc.id]?.[j]??-Infinity):from;
      if(prior && prior.lockFrom<=frontier && prior.to>frontier) lockFrom=prior.lockFrom;
      yards[j]={from,to,lockFrom};
      // 后续接续车次的起点已包含在前序终点占用中。
      if(j===0 && svc.setSeq>0) continue;
      add({key:`${bypass?'M':'P'}/${si}/${lane}`,id:svc.id,owner:svc.set,j,kind:j===0?'origin':'yard',from:lockFrom,to,approach:lockFrom,priority:j===0?svc.depAbs-600:svc.ev[j].arr,rank:corridorRank});
    }
    // 虹桥南咽喉、度假区东咽喉：跨线同时锁两股，直行只锁本股。
    for(let j=0;j<7;j++) {
      const si=st.events[j].si;if(si!==0 && si!==5) continue;
      const entry=svc.dir==='up',legIndex=entry?j-1:j;
      if(legIndex<0 || legIndex>=6) continue;
      const crossing=motionRoute(svc,st.skipStops||[]).turnouts.includes(si);
      const lane=si===0?(svc.dir==='down'?1:2):serviceLane(svc,6),lo=si===0?MODEL.HQ_TURNOUT_START:MODEL.DJQ_TURNOUT_START,hi=si===0?MODEL.HQ_TURNOUT_END:MODEL.DJQ_TURNOUT_END;
      let from=entry || st.events[j].skipped && Number.isFinite(st.events[j].dep) && st.events[j].signalHoldUntil===undefined?yards[j].lockFrom:st.events[j].dep-MODEL.DOOR_CONFIRM;
      let to;
      if(entry) {
        const extra=MODEL.TRAIN_LENGTH-lo;
        to=extra>0 && j<6?point(st,j,st.legs[j].d0+extra):point(st,j-1,st.legs[j-1].d1+extra);
      } else to=point(st,j,st.legs[j].d0+hi+MODEL.TRAIN_LENGTH);
      to+=.05;
      const prior=seed?.crossingTimes?.find(r=>r.j===j);
      if(prior && prior.from<=frontier && prior.to>frontier) from=prior.from;
        // 解除扣车产生的申请即使恰好落在命令时刻，也不属于此前已取得的锁闭。
        else if(seed && from<=frontier && (!prior || prior.from>frontier)) from=frontier+.01;
      if(prior && prior.to<=frontier) {from=prior.from;to=prior.to;}
      const r={j,si,kind:entry?'entry':'exit',from,to,lanes:crossing?[1,2]:[lane]};crossings.push(r);
      for(const lane of r.lanes) add({key:`T/${si}/${lane}`,id:svc.id,owner:svc.set,j,kind:entry?'yard':'routeExit',from,to,approach:from,priority:svc.ev[entry?j-1:j].dep,rank:corridorRank});
    }
    dispatch.yardTimes[svc.id]=yards;dispatch.trackTimes[svc.id]=trackTimes;dispatch.crossingTimes[svc.id]=crossings;
  }
  for(const tasks of resources.values()) {
    tasks.sort((a,b)=>{
      const ac=a.from<=frontier,bc=b.from<=frontier;
      if(a.key.startsWith('T/') && ac===bc) return ac?a.from-b.from || a.priority-b.priority:a.priority-b.priority || a.id.localeCompare(b.id);
      // 已运行列车按实际位置排列；未运行列车沿图定顺序。越行后冻结新顺序。
      const actual=a.kind!=='opposing';
      return ac!==bc?ac?-1:1:ac?a.from-b.from || a.priority-b.priority:a.kind==='origin' || b.kind==='origin'?a.kind!==b.kind?a.kind==='origin'?-1:1:a.from-b.from:actual?a.rank-b.rank || a.priority-b.priority:a.priority-b.priority || a.id.localeCompare(b.id);
    });
    const booked=[];
    for(const task of tasks) {
      const conflicts=booked.filter(b=>b.owner!==task.owner && (task.kind!=='opposing' || b.dir!==task.dir) && (task.kind!=='track' || b.dir===task.dir) && (task.kind==='yard'?task.approach:task.from)<b.to-.001 && task.to>b.from+.001);
      if(conflicts.length && task.from>frontier) {
        const blocker=conflicts.reduce((a,b)=>a.to>b.to?a:b),st=states[task.id];
        if(task.kind==='origin') update(dispatch.origins,task.id,0,blocker.to,blocker.id);
        // 接车只锁至本站，出站冲突留在站内待避，不把站台另一端的占用变成进站条件。
        else if(task.kind==='opposing' || task.kind==='headway' || task.kind==='routeExit') update(dispatch.departures,task.id,task.j,blocker.to+(task.kind==='routeExit'?MODEL.DOOR_CONFIRM:0),blocker.id);
        else if(task.kind==='track') {
          const prev=st.events[task.j];
          if(task.departureGuard && prev.skipped && task.j>0 && prev.arr>frontier) update(dispatch.departures,task.id,task.j,blocker.to+MODEL.DOOR_CONFIRM,blocker.id);
          else if(task.departureGuard && prev.dep>frontier) update(dispatch.departures,task.id,task.j,blocker.to+MODEL.DOOR_CONFIRM,blocker.id);
          else {
            const row=dispatch.progress[task.id]||(dispatch.progress[task.id]={}),old=row[task.blockId];
            if(!old || blocker.to>old.until+.001) {row[task.blockId]={j:task.j,km:task.stopKm,until:blocker.to,cause:blocker.id,si:st.events[task.j+1].si,blockId:task.blockId};changed=true;}
          }
        }
        else {
          // 接车股道占用只防护进站口；站间空闲时可运行到前方站外信号前。
          // 同向闭塞占用和同股道对向进路由独立预约防护。
          update(dispatch.arrivals,task.id,task.j,blocker.to,blocker.id);
        }
      }
      booked.push(task);
    }
  }
  return changed;
}

function doorStatus(arr, dep, t) {
  const left = dep - t;
  return t - arr < 3 ? '开门' : left > 10 ? '乘降' : left > MODEL.DOOR_CONFIRM ? '关门' : '门闭确认';
}

function serviceLane(svc, si) {
  if (si === 0) return svc.dir === 'down' ? (downSeq(svc.id) % 2 === 0 ? 1 : 2) : (upSeq(svc.id) % 2 === 1 ? 1 : 2);
  if (si === 6) return svc.dir === 'down' ? sideOfDown(downSeq(svc.id)) : sideOfUp(upSeq(svc.id));
  return svc.dir === 'down' ? 1 : 2;
}

// 跟随实际股道径路取限速；道岔直股不套用侧向45，越行正线不套用站台80。
function motionRoute(svc,skipStops=[]) {
  const turnouts=[2,4].filter(si=>!skipStops.includes(si));
  if(serviceLane(svc,0)===(svc.dir==='down'?2:1)) turnouts.push(0);
  if(serviceLane(svc,6)===(svc.dir==='down'?2:1)) turnouts.push(5);
  const platforms=[0,1,3,5,6,...[2,4].filter(si=>!skipStops.includes(si))];
  return {turnouts,platforms};
}

const RAIL_BLOCKS = (() => {
  const result = [];
  for (let si = 0; si < STATIONS.length - 1; si++) {
    const from = STATIONS[si].km + MODEL.STATION_ZONE / 1000;
    const to = STATIONS[si + 1].km - MODEL.STATION_ZONE / 1000;
    const n = Math.max(1, Math.ceil((to - from) * 1000 / MODEL.BLOCK_LENGTH));
    for (let lane = 1; lane <= 2; lane++) for (let i = 0; i < n; i++) {
      result.push({ id: `${lane === 1 ? 'D' : 'U'}${si + 1}${String(i + 1).padStart(2, '0')}`, si, lane, index: i,
        from: from + MODEL.BLOCK_LENGTH*i/1000, to: Math.min(to,from+MODEL.BLOCK_LENGTH*(i+1)/1000) });
    }
  }
  return result;
})();

function markDisplayOccupancy(blocks,live) {
  for(const b of blocks) b.displayOccupied=b.occupied.slice();
  for(const st of live) {
    if(st.seg.kind!=='run') continue;
    const touched=blocks.filter(b=>b.occupied.includes(st.svc.id));
    if(!touched.length) continue;
    const head=touched.reduce((a,b)=>st.svc.dir==='down'?(b.from>a.from?b:a):(b.to<a.to?b:a));
    for(const b of blocks) if(b.si===head.si && b.lane===head.lane && Math.abs(b.index-head.index)<=1)
      if(!b.displayOccupied.includes(st.svc.id)) b.displayOccupied.push(st.svc.id);
  }
}

function indexBlockReservations(states) {
  const windows = [];
  for (const st of states) {
    let from = Infinity, to = -Infinity;
    const locks = Object.entries(st.trackTimes || {}).filter(([,lock])=>lock.from<lock.to);
    for (const [,lock] of locks) {
      from = Math.min(from,lock.from);
      to = Math.max(to,lock.to);
    }
    if (locks.length) windows.push({id:st.svc.id,from,to,locks});
  }
  return windows;
}

function railTelemetry(svcState, sets, t, limits=null, reservations=null) {
  const states = Object.values(svcState);
  const live = states.filter(st=>st.phase==='run');
  const departures = {down:[],up:[]};
  for (const st of states) {
    const candidates = departures[st.svc.dir];
    if (st.phase!=='run' && st.phase!=='pre') continue;
    const count=st.phase==='pre'?1:st.events.length-1;
    for (let j=0;j<count;j++) {
      const e=st.events[j];
      if (candidates[e.si] || !(e.dep-t<=MODEL.ROUTE_PREPARE)) continue;
      if (st.phase==='pre' || st.seg.si===e.si || e.skipped && st.seg.nextSi===e.si) candidates[e.si]={st,e,j};
    }
  }
  const blocks = RAIL_BLOCKS.map(b => ({ ...b, occupied: [], reservedBy: [] }));
  const tracks=new Map();
  for(const b of blocks) {const key=b.si+'/'+b.lane;if(!tracks.has(key))tracks.set(key,[]);tracks.get(key).push(b);}
  const platforms = Array.from({ length: STATIONS.length }, () => ({ 1: [], 2: [] }));
  const mainOccupancy=Array.from({length:STATIONS.length},()=>({1:[],2:[]}));
  const routes = [], signals = [];
  for (const st of live) {
    const svc = st.svc, seg = st.seg, sign = svc.dir === 'down' ? 1 : -1;
    const tail = seg.km - sign * MODEL.TRAIN_LENGTH / 1000;
    for (const b of blocks) {
      const lane = b.si === 5 ? serviceLane(svc, 6) : svc.dir === 'down' ? 1 : 2;
      if (b.lane === lane && Math.max(tail, seg.km) > b.from && Math.min(tail, seg.km) < b.to) b.occupied.push(svc.id);
    }
    for (let si = 0; si < STATIONS.length; si++) {
      const a = STATIONS[si].km - MODEL.ARRIVAL_LENGTH / 2000, b = STATIONS[si].km + MODEL.ARRIVAL_LENGTH / 2000;
      if (Math.max(tail, seg.km) >= a && Math.min(tail, seg.km) <= b)
        ((st.skipStops||[]).includes(si) && [2,4].includes(si)?mainOccupancy:platforms)[si][serviceLane(svc, si)].push(svc.id);
    }
  }
  for (const [id, set] of Object.entries(sets)) {
    if (set.state === 'turn') platforms[set.at][serviceLane(set.from, set.at)].push(set.from.id);
    if (set.state === 'idle' && set.next && svcState[set.next.id].originEntry<=t) {
      const si = set.next.ev[0].si; platforms[si][serviceLane(set.next, si)].push(set.next.id);
    }
    if (set.state === 'done' && set.last && (set.last.ev[6].si === 6 || t - set.since < 90)) {
      const si = set.last.ev[6].si; platforms[si][serviceLane(set.last, si)].push(set.last.id);
    }
  }
  const byBlock = new Map(blocks.map(b=>[b.id,b]));
  for (const {id,from,to,locks} of reservations ?? indexBlockReservations(states)) {
    if (!(from<=t && t<to)) continue;
    for (const [blockId,lock] of locks) if (lock.from<=t && t<lock.to) byBlock.get(blockId)?.reservedBy.push(id);
  }
  // 度假区—浦东为两股可双向使用的线路，显示方向取已建立的预约/实际运行方向。
  const bidirectional=new Map();
  for(const st of states) {
    const j=st.svc.dir==='down'?5:0,leg=st.events[j],next=st.events[j+1],lane=serviceLane(st.svc,6);
    const track=tracks.get('5/'+lane),first=track[st.svc.dir==='down'?0:track.length-1];
    const lock=st.trackTimes?.[first.id];
    if((lock?.from??leg.dep)<=t && t<next.arr+MODEL.BLOCK_RELEASE) bidirectional.set(lane,st.svc.dir);
  }
  for (const b of blocks) {
    b.direction=b.si===5?(bidirectional.get(b.lane)||null):(b.lane===1?'down':'up');
    b.aspects={};
    for(const dir of ['down','up']) {
      const next=tracks.get(b.si+'/'+b.lane)[b.index+(dir==='down'?1:-1)];
      b.aspects[dir]=b.occupied.length?'R':next?.occupied.length?'Y':'G';
    }
    b.aspect=b.aspects[b.direction||'down'];
  }
  for(const st of live) if(st.seg.signalWait?.blockId) {
    const sign=st.svc.dir==='down'?1:-1,boundary=st.seg.signalWait.km+sign*MODEL.BLOCK_STOP_MARGIN/1000;
    const protectedBlock=blocks.find(b=>b.lane===(b.si===5?serviceLane(st.svc,6):st.svc.dir==='down'?1:2) && Math.abs((sign>0?b.from:b.to)-boundary)<1e-7);
    if(protectedBlock) {protectedBlock.aspects[st.svc.dir]='R';if(protectedBlock.direction===st.svc.dir)protectedBlock.aspect='R';}
  }
  const freePlatform = (si, lane, own,bypass=false) => !(bypass?mainOccupancy:platforms)[si][lane].some(id => id !== own);
  for (let si = 0; si < STATIONS.length; si++) for (const dir of ['down', 'up']) {
    if (!(si === 0 && dir === 'down') && !(si === 6 && dir === 'up')) {
      const st = live.find(st => st.svc.dir === dir && st.seg.kind === 'run' && st.seg.nextSi === si && Math.abs(st.seg.km - STATIONS[si].km) <= MODEL.ROUTE_APPROACH);
      const lane = st ? serviceLane(st.svc, si) : dir === 'down' ? 1 : 2;
      const passed = st && Math.abs(st.seg.km - STATIONS[si].km) <= MODEL.STATION_ZONE / 1000;
      const bypass=st && [2,4].includes(si) && (st.skipStops||[]).includes(si);
      const incoming=dir==='down'?si-1:si;
      const routeOwned=st && (st.yardTimes?.[st.seg.j+1]?.lockFrom??-Infinity)<=t && (st.crossingTimes||[]).filter(r=>r.si===si&&r.kind==='entry').every(r=>r.from<=t && t<r.to);
      const open = st && routeOwned && !passed && (!limits || limits[dir][incoming]>0) && freePlatform(si, lane, st.svc.id,bypass);
      const aspect = open ? !bypass && [2, 4].includes(si) ? 'YY' : 'G' : 'R';
      const side = st ? serviceLane(st.svc, si === 5 ? 6 : si) : lane;
      signals.push({ si, dir, lane, side, kind: 'entry', aspect,bypass:!!bypass });
      if (st && routeOwned && freePlatform(si, lane, st.svc.id,bypass)) routes.push({ kind: 'entry', si, lane, svcId: st.svc.id, dir, side, ready: true,locked:true,skipStops:st.skipStops||[] });
    }
    if (!(si === 0 && dir === 'up') && !(si === 6 && dir === 'down')) {
      const depart = departures[dir][si];
      const lane = depart ? serviceLane(depart.st.svc, si) : dir === 'down' ? 1 : 2;
      const sec = dir === 'down' ? si : si - 1;
      const next = [...(tracks.get(sec+'/'+(sec === 5 && depart ? serviceLane(depart.st.svc, 6) : dir === 'down' ? 1 : 2))||[])];
      if (dir === 'up') next.reverse();
      const trackOwned=depart && next.slice(0,trackingClearBlocks()).every(b=>{
        const lock=depart.st.trackTimes?.[b.id];return lock && lock.from<=t && t<lock.to;
      });
      const crossingClear=depart && (depart.st.crossingTimes||[]).filter(r=>r.si===si&&r.kind==='exit').every(r=>r.from<=t && t<r.to);
      const clear = depart && !depart.e.blocked && !depart.e.controlHeld && (!limits || limits[dir][sec]>0) && !next.slice(0,trackingClearBlocks()).some(b => b.occupied.some(id => id !== depart.st.svc.id));
      const through=depart && !!depart.e.skipped;
      const bypass=through && [2,4].includes(si);
      const exitZone = MODEL.ARRIVAL_LENGTH / 2000;
      const passed = depart && depart.st.seg && depart.st.seg.kind === 'run' && (dir==='down'?1:-1)*(depart.st.seg.km - STATIONS[si].km) > exitZone;
      const ready = depart && trackOwned && crossingClear && (through || t >= depart.e.dep - MODEL.DOOR_CONFIRM) && (depart.e.signalHoldUntil===undefined || t>=depart.e.signalHoldUntil) && !passed && clear;
      signals.push({ si, dir, lane, kind: 'exit', aspect: ready ? 'G' : 'R',bypass:!!bypass });
      // 越行站正线和到发线各有独立信号；未选择的另一条径路始终显示红灯。
      if([2,4].includes(si)) signals.push({si,dir,lane,kind:'exit',aspect:'R',bypass:!bypass});

      if (depart && !passed && clear) routes.push({ kind: 'exit', si, lane, svcId: depart.st.svc.id, dir, side: serviceLane(depart.st.svc, si === 5 ? 6 : si), ready: !!ready,locked:!!(trackOwned&&crossingClear),skipStops:depart.st.skipStops||[] });
    }
  }
  // 已放行后即使扣车或车头越过信号，仍显示锁闭光带，直到车尾出清。
  for(const st of states) for(let j=0;j<6;j++) {
    const e=st.events[j],si=e.si,dir=st.svc.dir,sec=dir==='down'?si:si-1;
    const lane=sec===5?serviceLane(st.svc,6):dir==='down'?1:2;
    const track=tracks.get(sec+'/'+lane)||[],first=track[dir==='down'?0:track.length-1];
    const lock=first&&st.trackTimes?.[first.id],cross=st.crossingTimes?.find(r=>r.j===j&&r.kind==='exit');
    const until=Math.max(st.yardTimes?.[j]?.to??-Infinity,cross?.to??-Infinity);
    if(!lock || !(lock.from<=t&&t<lock.to&&t<until)) continue;
    if(cross && !(cross.from<=t&&t<cross.to)) continue;
    if(!routes.some(r=>r.kind==='exit'&&r.svcId===st.svc.id&&r.si===si)) routes.push({kind:'exit',si,lane:serviceLane(st.svc,si),svcId:st.svc.id,dir,side:serviceLane(st.svc,si===5?6:si),ready:false,locked:true,skipStops:st.skipStops||[]});
  }
  // 前后区段的红色显示范围与实际车身占用分开，信号推演仍使用实际占用。
  markDisplayOccupancy(blocks,live);
  return { blocks, platforms, mainOccupancy, routes, signals };
}

class Sim {
  constructor() {
    const { list, byId } = buildServices();
    this.services = list;          // 按始发时间排序
    this.byId = byId;
    this.down = list.filter(s => s.dir === 'down');
    this.time = CFG.DAY_START;
    this.speed = 60;
    this.playing = false;
    this.follow = true;
    this.injections = [];          // {id, simTime, setId, setSeq, fromOff, sec, svcId}
    this._nextInjId = 1;
    this._cache = null;
    this._cacheT = -1;
    this._cacheInj = -1;
    this.endedLogged = false;
    this.sectionLimits={up:[...DEFAULT_SECTION_LIMITS],down:[...DEFAULT_SECTION_LIMITS]};
    this.initialLimits={up:[...DEFAULT_SECTION_LIMITS],down:[...DEFAULT_SECTION_LIMITS]};
    this.limitHistory=[];
    this._dispatchCache=null;
    this.skipOrders={};
    this.initialSkipOrders={};
    this.initialTrainOrders={};
    this.initialControlEvents=[];
    this._nextCommandId=1;
  }

  /* ---------- 控制 ---------- */
  reset() { const limits=this.limitAt(this.time);this.sectionLimits={up:[...limits.up],down:[...limits.down]};this.time = CFG.DAY_START; this.playing = false; this.injections = []; this.skipOrders={};this.initialSkipOrders={};this.initialTrainOrders={};this.initialControlEvents=[];this._nextCommandId=1;this.initialLimits={up:[...limits.up],down:[...limits.down]};this.limitHistory=[];this.invalidateDispatch(); }
  invalidateDispatch() {this._dispatchCache=null;this._cacheT=-1;}
  jump(t) { this.time = Math.max(CFG.DAY_START - 60, Math.min(CFG.DAY_END + 60, t)); this._cacheT = -1; }
  setSectionLimit(si,value,dir) {
    if(!['up','down'].includes(dir) || !Number.isInteger(si) || si<0 || si>=6 || !Number.isInteger(value) || value<0 || value>160 || value%10!==0) return false;
    const at=this.time,previous=this.limitAt(at);
    if(previous[dir][si]===value) return false;
    const before=this.buildState(at);
    const limits={up:[...previous.up],down:[...previous.down]};limits[dir][si]=value;
    // 开台前设置作为初始配置；运营中的指令保存状态，只向未来生效。
    this.limitHistory=this.limitHistory.filter(order=>order.at<=at);
    if(at<=CFG.DAY_START) {this.initialLimits=limits;this.limitHistory=[];}
    else this.limitHistory.push({at,limits,skipOrders:this.skipAt(at),trainOrders:this.trainAt(at),snapshot:before.svcState});
    this.sectionLimits={up:[...limits.up],down:[...limits.down]};this.invalidateDispatch();return true;
  }
  limitAt(t) {
    let limits=this.initialLimits;
    for(const order of this.limitHistory) {if(order.at>t) break;limits=order.limits;}
    return limits;
  }
  skipAt(t) {let orders=this.initialSkipOrders;for(const order of this.limitHistory) {if(order.at>t) break;orders=order.skipOrders||orders;}return orders;}
  trainAt(t) {let orders=this.initialTrainOrders;for(const order of this.limitHistory) {if(order.at>t) break;orders=order.trainOrders||orders;}return orders;}
  holdTarget(st,t=this.time) {
    if(!st || st.phase==='done') return null;
    if(st.phase==='pre') return st.events[0].si;
    if(st.seg.kind==='dwell' && st.seg.j<6) return st.seg.si;
    return st.events.find((e,j)=>j<6 && e.arr>t && !e.skipped)?.si??null;
  }
  setTrainControl(svcId,kind,enabled=true) {
    if(!this.byId[svcId] || !['hold','brake'].includes(kind) || typeof enabled!=='boolean') return false;
    const at=this.time,before=this.buildState(at),st=before.svcState[svcId],previous=this.trainAt(at),row=previous[svcId]||{};
    if(enabled && (kind==='hold'?this.holdTarget(st,at)===null:st.phase!=='run')) return false;
    if(!!row[kind]===enabled) return false;
    const orders=Object.fromEntries(Object.entries(previous).map(([id,order])=>[id,{...order}]));
    orders[svcId]={...row};
    if(enabled) orders[svcId][kind]={at,si:kind==='hold'?this.holdTarget(st,at):st.seg.si};else delete orders[svcId][kind];
    this.limitHistory=this.limitHistory.filter(order=>order.at<=at);
    const si=kind==='hold'?(enabled?orders[svcId].hold.si:row.hold.si):st.seg.si;
    const place=kind==='brake' && st.seg.kind==='run'?`${STATIONS[si].name}→${STATIONS[st.seg.nextSi].name}`:STATIONS[si].name;
    const command={t:at,seq:this._nextCommandId++,svc:svcId,si,kind:'control',action:enabled?kind:'release'+kind,text:`调度命令 · ${svcId} ${kind==='hold'?(enabled?'扣车于':'解除扣车于')+place:(enabled?'紧急制动':'解除紧急制动')+' · '+place}`};
    // 控制指令也冻结真实位置；运行中的扣车作用于下一处正常停站。
    if(at<=CFG.DAY_START) {this.initialTrainOrders=orders;this.initialControlEvents.push(command);this.limitHistory=[];}
    else this.limitHistory.push({at,limits:this.limitAt(at),skipOrders:this.skipAt(at),trainOrders:orders,snapshot:before.svcState,command});
    this.invalidateDispatch();return true;
  }
  skipStopStatus(svcId,si,t=this.time) {
    const denied=reason=>({allowed:false,reason});
    const svc=this.byId[svcId];
    if(!svc || !Number.isInteger(si) || si<=0 || si>=STATIONS.length-1) return denied('仅可调整中间站');
    const st=this.buildState(t).svcState[svcId],event=st.events.find(e=>e.si===si);
    if(this.trainAt(t)[svcId]?.hold?.si===si) return denied('本站已扣车');
    if(!event || event.arr<=t || st.phase==='done') return denied('已到达或通过');
    if(st.yardTimes?.[st.events.indexOf(event)]?.lockFrom<=t) return denied('进路已锁闭');
    if(st.phase==='pre' || !st.seg || (svc.dir==='down'?STATIONS[si].km-st.seg.km:st.seg.km-STATIONS[si].km)>MODEL.SKIP_APPROACH) return {allowed:true,reason:''};
    return denied('已进入接近区');
  }
  canSkipStop(svcId,si,t=this.time) { return this.skipStopStatus(svcId,si,t).allowed; }
  setSkipStop(svcId,si,enabled=true,t=this.time) {
    if(typeof enabled!=='boolean' || !this.canSkipStop(svcId,si,t)) return false;
    const before=this.buildState(t),previous=this.skipAt(t),orders=Object.fromEntries(Object.entries(previous).map(([id,stops])=>[id,stops.slice()]));
    const stops=new Set(orders[svcId]||[]);
    if(stops.has(si)===enabled) return false;
    if(enabled) stops.add(si);else stops.delete(si);
    orders[svcId]=Array.from(stops);this.limitHistory=this.limitHistory.filter(order=>order.at<=t);
    const passing=[2,4].includes(si),action=enabled?(passing?'越行通过':'越站通过'):(passing?'取消越行，恢复停站':'取消越站，恢复停站');
    const command={t,seq:this._nextCommandId++,svc:svcId,si,kind:'control',action:enabled?'skip':'cancelSkip',text:`调度命令 · ${svcId} ${STATIONS[si].name} ${action}`};
    if(t<=CFG.DAY_START) {this.initialSkipOrders=orders;this.initialControlEvents.push(command);this.limitHistory=[];}
    else this.limitHistory.push({at:t,limits:this.limitAt(t),skipOrders:orders,trainOrders:this.trainAt(t),snapshot:before.svcState,command});
    this.skipOrders=orders;this.invalidateDispatch();return true;
  }

  /* ---------- 调度指令 ---------- */
  injectDelay(svcId, sec, reason) {
    const svc = this.byId[svcId];
    if (!svc || svc.set === 0) return null;
    const t = this.time;
    // 目标车底、当前车次在编组内的序号
    let setSeq = svc.setSeq, fromOff = 0;
    if (t > svc.depAbs) {
      const dur = svc.pat[6][1];
      fromOff = Math.max(0, Math.min(dur, t - (svc.depAbs + this._setAddBefore(svc))));
      if (t >= svc.endAbs + this._setAddBefore(svc) + sec) return null; // 已终到
    }
    const inj = {
      id: this._nextInjId++, simTime: t, setId: svc.set, setSeq, fromOff,
      sec, svcId, reason: reason || '调度指令',
    };
    this.injections.push(inj);
    this.invalidateDispatch();
    return inj;
  }
  clearSetDelay(setId) {
    this.injections = this.injections.filter(i => i.setId !== setId);
    this.invalidateDispatch();
  }
  clearAllDelays() { this.injections = []; this.invalidateDispatch(); }

  /* ---------- 重放核心 ---------- */
  _setAddBefore(svc) { // 该车次出发前已累计的延误（仅用于实时注入时估算 fromOff）
    let sum = 0;
    for (const a of this.injections) {
      if (a.setId === svc.set && (a.setSeq < svc.setSeq || a.simTime <= svc.depAbs)) sum += a.sec;
    }
    return sum;
  }

  solveDispatch(t, limitOrder, injs) {
    const limits = limitOrder ? limitOrder.limits : this.initialLimits;
    const frontier = limitOrder ? limitOrder.at : -Infinity;
    const trainOrders = this.trainAt(t);
    const dispatch = {departures:{},origins:{},arrivals:{},progress:{},causes:{},yardTimes:{},rankTimes:{}};

    // ---- 1. 车底延误指令集（按车底聚合） ----
    const adds = {};                                    // setId -> [{setSeq, fromOff, sec, kind, cause}]
    for (const inj of injs) {
      (adds[inj.setId] = adds[inj.setId] || []).push({
        setSeq: inj.setSeq, fromOff: inj.fromOff, sec: inj.sec,
        kind: 'cmd', svcId: inj.svcId, simTime: inj.simTime,
      });
    }

    const timeAt = (svc, off) => {
      let s = svc.depAbs + off;
      const arr = adds[svc.set] || [];
      for (const a of arr) {
        if (a.setSeq < svc.setSeq || (a.setSeq === svc.setSeq && off >= a.fromOff)) s += a.sec;
      }
      return s;
    };

    // ---- 2. 度假区—浦东区段 约束（前向扫描，产生待避） ----
    // 口径（2026-10-08 用户核定）：浦东折返 6′、虹桥折返 20′、7 组车底、图定间隔 15′ 均匀、基线零待避。
    // 约束 = 「同方向前车出清」+ 终端到发股道占用（延误时触发待避，正常图定富余 ≥8 min）：
    //   ① 下行 S_i 进入区段须待 S(i−1) 抵达浦东（前车出清）；
    //   ② 上行 N_k 进入区段须待 N(k−1) 抵达度假区（前车自浦东端出清）；
    //   ③ 浦东接车面（侧别）须待同侧前车出发（S(i−2) 的返程 N(i+66) 发车）；
    //   ④ 虹桥接车面须待同侧前车出发（N(k−2) 的下行 S(k−63) 发车）。
    const holds = [];
    const holdCand = {};                                 // svcId -> {required, cause, atOff, atName}
    const holdAt = (svc, atOff, required, cause, atName) => {
      const c = holdCand[svc.id];
      if (!c || required > c.required) holdCand[svc.id] = { required, cause, atOff, atName };
    };
    const entryD = DOWN_PAT[5][1];                        // 下行度假区发车偏移（进入区段）
    for (let i = 1; i <= 66; i++) {
      const svc = this.byId[`S${String(i).padStart(3, '0')}`];
      // ① 前车出清区段（抵达浦东）
      if (i >= 2) {
        const lead = this.byId[`S${String(i - 1).padStart(3, '0')}`];
        holdAt(svc, entryD, timeAt(lead, DOWN_PAT[6][0]) + 30, lead.id, '度假区');
      }
      // ③ 浦东接车面（同侧前车 S(i−2) 的返程出发）
      if (i >= 3 && i + 66 <= 132) {
        const facePrev = this.byId[`N${String(i + 66).padStart(3, '0')}`];   // S(i−2) 的返程（链 N(68+i)）
        if (facePrev) holdAt(svc, entryD, timeAt(facePrev, 0) - (DOWN_PAT[6][0] - DOWN_PAT[5][1]) + 60, facePrev.id, '度假区');
      }
    }
    for (let k = 68; k <= 132; k++) {
      const svc = this.byId[`N${String(k).padStart(3, '0')}`];
      // ② 前车自浦东端出清（抵达度假区）
      const lead = this.byId[`N${String(k - 1).padStart(3, '0')}`];
      holdAt(svc, 0, timeAt(lead, UP_PAT[1][0]) + 30, lead.id, '浦东');
      // ④ 虹桥接车面（同侧前车 N(k−2) 的下行出发）
      if (k >= 69 && k - 2 >= 67) {
        const itsDown = downOfUpSeq(k - 2);
        if (itsDown) {
          const dSvc = this.byId[itsDown];
          // N_k 抵虹桥 ≈ 发车 + 40′；要求 ≥ N(k−2) 的下行发车 + 60 s
          holdAt(svc, 0, timeAt(dSvc, 0) - 40 * 60 + 60, dSvc.id, '浦东');
        }
      }
    }
    // 应用待避（每车取最紧约束；按名义进入时刻排序，保证前车约束先行生效）
    const holdOrder = Object.keys(holdCand).sort((a, b) =>
      (this.byId[a].depAbs + holdCand[a].atOff) - (this.byId[b].depAbs + holdCand[b].atOff));
    for (const hid of holdOrder) {
      const c = holdCand[hid];
      const svc = this.byId[hid];
      const tEntry = timeAt(svc, c.atOff);
      if (tEntry < c.required - 0.5) {
        const w = c.required - tEntry;
        (adds[svc.set] = adds[svc.set] || []).push({
          setSeq: svc.setSeq, fromOff: c.atOff, sec: w, kind: 'hold', cause: c.cause, svcId: svc.id,
        });
        holds.push({
          svc: svc.id, set: svc.set,
          side: svc.dir === 'down' ? sideOfDown(downSeq(svc.id)) : sideOfUp(upSeq(svc.id)),
          w, at: timeAt(svc, c.atOff), cause: c.cause, atName: c.atName,
        });
      }
    }

    let plans;
    for (let iteration = 0; ; iteration++) {
      plans = this.planServices(limitOrder, limits, frontier, trainOrders, dispatch, timeAt);
      if (!enforceOccupancy(plans,this.services,dispatch,frontier)) break;
      if (iteration >= this.services.length*8) throw new Error('区间占用计划未收敛');
    }
    for (const st of Object.values(plans)) {
      // 帧之间共享到发和径路资料，命令快照也可安全保留这些记录。
      st.events.forEach(Object.freeze);
      Object.freeze(st.events);
      Object.freeze(st.skipStops);
      Object.defineProperties(st,{
        trackTimes:{value:dispatch.trackTimes[st.svc.id]||{}},
        crossingTimes:{value:dispatch.crossingTimes[st.svc.id]||[]},
        yardTimes:{value:dispatch.yardTimes[st.svc.id]||[]},
      });
      for (const e of st.events) if (e.signalHoldUntil!==undefined) holds.push({
        svc:st.svc.id,set:st.svc.set,w:e.dep-e.signalHoldFrom,at:e.dep,
        begin:Math.max(e.arr,e.signalHoldFrom),cause:e.holdCause,atName:STATIONS[e.si].name,
      });
      // 站外等待在停稳时记入日志，与到站分开。
      const seen = new Set();
      for (const leg of st.legs) if (leg.profile.pieces && !seen.has(leg.profile)) {
        seen.add(leg.profile);
        const pieces=leg.profile.pieces;
        for (let i=0;i<pieces.length-1;i++) {
          const begin=leg.start+pieces[i].at+pieces[i].profile.duration,at=leg.start+pieces[i+1].at;
          if (!(begin<at) || !Number.isFinite(begin)) continue;
          const wait=pieces[i].wait;
          if (!wait) continue;
          holds.push({svc:st.svc.id,set:st.svc.set,w:at-begin,at,begin,cause:wait.cause,atName:wait.blockId?wait.blockId+'区段前':STATIONS[wait.si].name+'进站信号前'});
        }
      }
    }
    return {limits,plans,holds,reservations:indexBlockReservations(Object.values(plans))};
  }

  planServices(limitOrder, limits, frontier, trainOrders, dispatch, timeAt) {
    const plans = {};
    const previousSet={};
    for (const svc of this.services) {
      const seed=limitOrder && limitOrder.snapshot[svc.id];
      const control=trainOrders[svc.id]||{};
      const events = svc.ev.map(e => ({
        si: e.si, arrPlan: timeAt(svc, e.arr - svc.depAbs), depPlan: timeAt(svc, e.dep - svc.depAbs),
        arr: timeAt(svc, e.arr - svc.depAbs), dep: timeAt(svc, e.dep - svc.depAbs),
      }));
      const skipStops=((limitOrder && limitOrder.skipOrders || this.initialSkipOrders)[svc.id]||[]).slice(),legs=Array(6);
      const previous=previousSet[svc.set],normalTurn=svc.ev[0].si===6?CFG.TURN_PV:CFG.TURN_HQ;
      const turn=previous && svc.ev[0].si===0 && previous.endAct>previous.svc.endAbs+.5?MODEL.RECOVERY_TURN_HQ:normalTurn;
      const originWait=dispatch.origins[svc.id]?.[0]??-Infinity;
      const readyAt=seed && seed.readyAt<=frontier?seed.readyAt:Math.max(events[0].depPlan,previous?previous.endAct+turn:originWait);
      const originEntry=seed && seed.originEntry<=frontier?seed.originEntry:previous?previous.endAct:Math.max(svc.overnight?CFG.DAY_START:events[0].depPlan-600,originWait);
      const signalWaits=dispatch.departures[svc.id]||{};
      events[0].arr=events[0].dep=readyAt;
      const sign=svc.dir==='down'?1:-1;
      for(let j=0;j<6;) {
        let end=j+1;
        while(end<6 && skipStops.includes(events[end].si) && signalWaits[end]===undefined) {
          const section=Math.min(events[end].si,events[end+1].si);
          const prior=seed?.events[end];
          // 越站车可运行至封锁入口。解除时保留已发生的停车，从本站续行。
          if(prior?.arr<=frontier && prior.dep>prior.arr) break;
          if(limits[svc.dir][section]===0) {
            const gap=seed?.seg?.kind==='run'?sign*(STATIONS[events[end].si].km-seed.seg.km)*1000:Infinity;
            // 近距离临时封锁时仍按当前速度制动，允许前端在制动过程中越过站中心。
            if(!(gap>=0 && gap<(seed?.seg?.speed/3.6)**2/(2*MODEL.BRAKE))) break;
          }
          end++;
        }
        const a=events[j],b=events[end];
        const oldA=seed && seed.events[j],oldB=seed && seed.events[end];
        if(oldA && oldA.arr<=frontier) a.arr=oldA.arr;
        if(oldA && oldA.dep<=frontier) a.dep=oldA.dep;
        else if(oldA && oldA.arr<=frontier) a.dep=oldA.blocked || oldA.controlHeld || oldA.signalHoldUntil!==undefined?Math.max(a.skipped?a.arr:a.depPlan,a.arr+(a.minDwell||0),frontier+(a.skipped?0:MODEL.DOOR_CONFIRM)):oldA.dep;
        // 已经过完的区间和到发记录原样保留，不用新限速回算历史。
        if(oldB && oldB.arr<=frontier) {
          for(let k=j;k<end;k++) {
            legs[k]=seed.legs[k];Object.assign(events[k+1],seed.events[k+1]);
          }
          j=end;continue;
        }
        const continuing=!!(seed && seed.seg && seed.seg.kind==='run' && seed.seg.j>=j && seed.seg.j<end && oldA.dep<=frontier);
        if(!oldA || oldA.dep>frontier) {
          a.controlHeld=false;a.emergency=false;
          delete a.signalHoldUntil;delete a.signalHoldFrom;delete a.holdCause;
          if(control.hold && control.hold.si===a.si) {a.dep=Infinity;a.controlHeld=true;}
          const unheld=a.dep;a.dep=Math.max(a.dep,signalWaits[j]??-Infinity);
          if(a.dep>unheld+.001) {a.signalHoldUntil=signalWaits[j];a.signalHoldFrom=unheld;a.holdCause=dispatch.causes[`${svc.id}/${j}`];}
        }
        const initial=continuing?{distance:Math.abs(seed.seg.km-STATIONS[a.si].km)*1000,speed:seed.seg.speed}:{distance:0,speed:0};
        let start=continuing?frontier:a.dep;
        const arrivalWaits=Object.entries(dispatch.arrivals[svc.id]||{}).filter(([k])=>Number(k)>j && Number(k)<=end).map(([k,until])=>({distance:Math.abs(STATIONS[events[Number(k)].si].km-STATIONS[a.si].km)*1000-MODEL.SIGNAL_STOP_OFFSET,until,si:events[Number(k)].si,cause:dispatch.causes[`${svc.id}/${k}`]}));
        for(const wait of Object.values(dispatch.progress[svc.id]||{})) if(wait.j>=j && wait.j<end) arrivalWaits.push({...wait,distance:sign*(wait.km-STATIONS[a.si].km)*1000});
        arrivalWaits.sort((a,b)=>a.distance-b.distance);
        let profile=arrivalWaits.length?motionWithSignalWait(a.si,b.si,b.arrPlan-start,limits[svc.dir],motionRoute(svc,skipStops),initial,start,arrivalWaits):motionProfile(a.si,b.si,b.arrPlan-start,limits[svc.dir],motionRoute(svc,skipStops),initial);
        if(control.brake) {
          const distance=Math.abs(STATIONS[b.si].km-STATIONS[a.si].km)*1000;
          profile={distance,initial,stopDistance:Math.min(distance,initial.distance+(initial.speed/3.6)**2/(2*MODEL.EMERGENCY_BRAKE)),brake:MODEL.EMERGENCY_BRAKE,closed:true,emergency:true,duration:Infinity,minimum:Infinity,feasible:false};
          a.emergency=true;
        }
        a.blocked=profile.closed;
        if(profile.closed && !continuing) {a.dep=Infinity;start=Infinity;}
        const recovering=a.dep>svc.ev[j].dep+.5 || continuing && seed.delay>.5;
        for(let k=j;k<end;k++) {
          const e=events[k+1],d0=Math.abs(STATIONS[events[k].si].km-STATIONS[a.si].km)*1000,d1=Math.abs(STATIONS[e.si].km-STATIONS[a.si].km)*1000;
          e.arr=start+(k+1===end?profile.duration:motionTimeAtDistance(profile,d1));
          e.skipped=skipStops.includes(e.si) && k+1<6;
          if(e.skipped) e.dep=e.arr;
          if(seed && seed.events[k+1].arr<=frontier) Object.assign(e,seed.events[k+1]);
          legs[k]={profile,start,d0,d1,recovering};
        }
        const dwell=end===6 || b.skipped?0:svc.ev[end].dep-svc.ev[end].arr;
        const late=b.arr>svc.ev[end].arr+.5;
        b.minDwell=late?Math.min(dwell,MODEL.RECOVERY_DWELL):dwell;
        b.dep=end===6?b.arr:Math.max(b.skipped?b.arr:b.depPlan,b.arr+b.minDwell);
        b.recoverySaved=end===6 || !Number.isFinite(b.dep)?0:Math.max(0,Math.max(b.depPlan,b.arr+dwell)-b.dep);
        j=end;
      }
      const depAct = events[0].dep, endAct = events[6].arr;
      const st = { svc, depAct, endAct, readyAt, events, skipStops,originEntry,control,turnMinimum:turn,turnRecoverySaved:previous && Number.isFinite(depAct)?Math.max(0,Math.max(events[0].depPlan,previous.endAct+normalTurn)-depAct):0 };
      Object.defineProperty(st,'legs',{value:legs}); // 内部连续运行计划，避免序列化时重复输出大数组。
      Object.defineProperty(st,'planSeed',{value:seed});
      previousSet[svc.set]=st;
      plans[svc.id]=st;
    }
    return plans;
  }

  buildState(t) {
    if (this._cache && this._cacheT === t && this._cacheInj === this.injections.length) return this._cache;
    let limitOrder=null;
    for (const order of this.limitHistory) {
      if (order.at>t) break;
      limitOrder=order;
    }
    const injs=this.injections.filter(i=>i.simTime<=t).sort((a,b)=>a.simTime-b.simTime);
    const key=`${this.limitHistory.indexOf(limitOrder)}/${injs.map(i=>i.id).join(',')}`;
    if (this._dispatchCache?.key!==key) this._dispatchCache={key,...this.solveDispatch(t,limitOrder,injs)};
    const {limits,plans,holds:plannedHolds,reservations}=this._dispatchCache;
    const holds=plannedHolds.map(hold=>({...hold}));
    const svcState={};
    let online=0, turningCnt=0, completed=0, punctual=0, maxDelay=0;
    for (const plan of Object.values(plans)) {
      const {svc,depAct,endAct,readyAt,skipStops,legs}=plan;
      const st={...plan};
      Object.defineProperties(st,{
        legs:{value:legs},
        trackTimes:{value:plan.trackTimes,configurable:true},
        crossingTimes:{value:plan.crossingTimes,configurable:true},
        yardTimes:{value:plan.yardTimes,configurable:true},
      });
      if (t < readyAt) st.phase = 'pre';
      else if (t >= endAct) {
        st.phase = 'done';
        completed++;
        if (endAct - svc.endAbs < 60) punctual++;
        st.delay = Math.max(0, endAct - svc.endAbs);
      } else {
        st.phase = 'run';
        online++;
        // 当前区间
        let seg = null;
        for (let j = 0; j < 6; j++) {
          const e1 = st.events[j], e2 = st.events[j + 1];
          if (t >= e1.arr && t < e1.dep) { seg = { kind: 'dwell', j, km: STATIONS[svc.ev[j].si].km, si: svc.ev[j].si, speed: 0, action:e1.emergency?'紧急停车':e1.controlHeld?'调度扣车':e1.blocked?'限速停车':t<e1.signalHoldUntil?'区间待避':e1.skipped?'信号停车':(e1.recoverySaved>0?'压缩停站·':'')+doorStatus(e1.arr, e1.dep, t), recovering:e1.recoverySaved>0, waitingForTime: !e1.blocked && !e1.controlHeld && (e1.signalHoldUntil===undefined || t>=e1.signalHoldUntil) && e1.arr < e1.arrPlan - .001 && t < e1.dep - 10, doorsClosed: e1.emergency || e1.skipped || t >= e1.dep - MODEL.DOOR_CONFIRM }; break; }
          if (t >= e1.dep && t < e2.arr) {
            const leg=legs[j],profile=leg.profile;
            const motion=motionAt(profile,t-leg.start);
            const frac=Math.max(0,Math.min(1,(motion.distance-leg.d0)/(leg.d1-leg.d0)));
            seg = {
              kind: 'run', j, frac,
              km: STATIONS[svc.ev[j].si].km + (STATIONS[svc.ev[j + 1].si].km - STATIONS[svc.ev[j].si].km) * frac,
              si: svc.ev[j].si, nextSi: svc.ev[j + 1].si,
              speed: motion.speed, action: leg.recovering?'追点·'+motion.action:motion.action, recovering:leg.recovering, feasible: motion.feasible, doorsClosed: true,signalWait:motion.signalWait,
            };
            break;
          }
        }
        if (!seg) { // 末站终到前一刻
          seg = { kind: 'dwell', j: 6, km: STATIONS[svc.ev[6].si].km, si: svc.ev[6].si };
        }
        st.seg = seg;
        if(seg.kind==='run' && skipStops.some(si=>Math.abs(seg.km-STATIONS[si].km)<=MODEL.STATION_ZONE/1000)) seg.action='越站·'+seg.action;
        // 当前晚点取最近已发生的到发事件；追点后不保留历史最大晚点。
        st.delay = 0;
        st.events.forEach((e, idx) => {
          if (e.arr <= t) st.delay = Math.max(0,e.arr - svc.ev[idx].arr);
          if (e.dep <= t) st.delay = Math.max(0,e.dep - svc.ev[idx].dep);
        });
        if(seg.kind==='run') st.delay=Math.max(st.delay,t-svc.ev[seg.j+1].arr,0);
        else if(seg.kind==='dwell') st.delay=Math.max(st.delay,t-svc.ev[seg.j].dep,0);
      }
      if (st.delay === undefined) st.delay = 0;
      if (t >= depAct) maxDelay = Math.max(maxDelay, st.delay);
      svcState[svc.id] = st;
    }

    // ---- 4. 车底（交路）状态 ----
    const sets = {};
    for (let s = 1; s <= CFG.N_SETS; s++) {
      const arr = this.services.filter(x => x.set === s).sort((a, b) => a.depAbs - b.depAbs);
      let cur = null, next = null, prev = null;
      for (let k = 0; k < arr.length; k++) {
        const a = arr[k], aDep = svcState[a.id].readyAt, aEnd = svcState[a.id].endAct;
        if (t < aDep) { next = a; prev = k > 0 ? arr[k - 1] : null; break; }
        if (t < aEnd) { cur = a; prev = k > 0 ? arr[k - 1] : null; next = arr[k + 1] || null; break; }
        if (k === arr.length - 1) { prev = a; }
      }
      let st2;
      if (cur) st2 = { state: 'run', cur, next };
      else if (next) {
        const pe = prev ? svcState[prev.id].endAct : null;
        if (pe !== null && t >= pe) {
          turningCnt++;
          st2 = { state: 'turn', at: prev.ev[6].si, from: prev, to: next, until: svcState[next.id].depAct, since: pe };
        } else if (pe !== null) {
          st2 = { state: 'run', cur: prev, next };   // 保护：前序仍未终到
        } else {
          st2 = { state: 'idle', next };             // 首车之前
        }
      } else {
        st2 = prev ? { state: 'done', last: prev, since: svcState[prev.id].endAct } : { state: 'idle' };
      }
      sets[s] = st2;
    }
    // 前夜停放浦东（C6/C7 首班：N067/N068）。⛔ N069 不是前夜停放车——它就是 S001 的返程（同 C1）
    const spares = ['N067', 'N068'].map(id => {
      const svc = this.byId[id];
      const { depAct, endAct } = svcState[svc.id];
      return { id, depAct, endAct, phase: t < depAct ? 'pre' : (t < endAct ? 'run' : 'done') };
    });

    // ---- 5. 度假区—浦东区段 两侧股道占用 ----
    // 侧1 = 下侧线、侧2 = 上侧线。浦东端无渡线 ⇒ **往返同线**：
    // 下行 S_i 去程用 sideOfDown(i)，其返程 N(68+i) 仍用同一条线（浦东端原地换端，不换线）。
    const sideInfo = { 1: null, 2: null };
    const allOcc = [];
    // 前夜停放两班（N067/N068，浦东始发、去往度假区方向）
    ['N067', 'N068'].forEach(id => {
      const k = upSeq(id);
      allOcc.push({
        side: sideOfUp(k), from: svcState[id].depAct, to: svcState[id].events[1].arr,
        svc: id, retSvc: null, dir: '→度假区', phase: 'return', mid: null, depPv: svcState[id].events[0].depPlan,
      });
    });
    for (let i = 1; i <= 66; i++) {
      const svc = this.byId[`S${String(i).padStart(3, '0')}`];
      const L1 = sideOfDown(i);
      const e0 = svcState[svc.id].events[5].dep;       // 进入（度假区发）
      const a1 = svcState[svc.id].endAct;              // 实际抵浦东
      allOcc.push({ side: L1, from: e0, to: a1, svc: svc.id, retSvc: upOfDownSeq(i), dir: '→浦东', phase: 'out', i, mid: a1, depPv: a1 });
      const ret = upOfDownSeq(i);
      if (ret) {
        const k = upSeq(ret);
        const depPv = svcState[ret].depAct;             // 返程发车（浦东端原地换端，仍在同一条线）
        const e1 = svcState[ret].events[1].arr;          // 实际返抵度假区
        allOcc.push({ side: sideOfUp(k), from: depPv, to: e1, svc: svc.id, retSvc: ret, dir: '→虹桥', phase: 'ret', i, mid: depPv, depPv });
      }
    }
    for (const o of allOcc) {
      if (t >= o.from && t < o.to) sideInfo[o.side] = o;
    }
    // 下一进入
    let nextEntry = null;
    for (let i = 1; i <= 66; i++) {
      const svc = this.byId[`S${String(i).padStart(3, '0')}`];
      const e0 = svcState[svc.id].events[5].dep;
      if (e0 > t) { nextEntry = { svc: svc.id, side: sideOfDown(i), at: e0 }; break; }
    }

    // ---- 6. 事件日志 ----
    const evts = [];
    evts.push({ t: CFG.DAY_START, kind: 'sys', text: '系统启动 · 全线开台，跟踪 132 趟列车' });
    const activeHolds = [];
    for (const svc of this.services) {
      const st = svcState[svc.id];
      const setLab = svc.overnight ? '前夜停放' : `车底 C${svc.set}`;
      const startText = svc.dir === 'down'
        ? (svc.setSeq > 0 ? `${setLab} 折返完成 · ${svc.id} ${STATIONS[0].name}始发` : `${setLab} 出库 · ${svc.id} ${STATIONS[0].name}始发`)
        : (svc.overnight ? `${svc.id} ${STATIONS[6].name}始发（前夜停放）` : `${setLab} 折返完成 · ${svc.id} ${STATIONS[6].name}始发`);
      evts.push({ t: st.depAct, kind: 'start', svc: svc.id, text: startText });
      // 交路链 S_i → N(68+i) 仅对 i ≤ 64 成立 ⇒ 只有 S065/S066 无返程、终到浦东后留驻过夜
      const isTailDown = svc.dir === 'down' && downSeq(svc.id) >= 65;   // S065–066 无返程交路
      const isTailUp = svc.dir === 'up' && upSeq(svc.id) >= 128;
      const endText = svc.dir === 'down'
        ? (isTailDown ? `${svc.id} 终到${STATIONS[6].name} · 留驻过夜（次日早班备用）` : `${svc.id} 终到${STATIONS[6].name} · 换端待图定发车`)
        : (isTailUp ? `${svc.id} 终到${STATIONS[0].name} · 末班收车` : `${svc.id} 终到${STATIONS[0].name}`);
      evts.push({ t: st.endAct, kind: 'end', svc: svc.id, text: endText });
      for (let j = 1; j < 6; j++) {
        const e = st.events[j], name = STATIONS[e.si].short;
        const eventTime=e.skipped?e.dep:e.arr;
        if (eventTime <= t) evts.push({t:eventTime,kind:e.skipped?'pass':'arrival',svc:svc.id,text:e.skipped?`${svc.id} ${name} 越站通过 · ${[2,4].includes(e.si)?'正线越行':'正线贴站台通过'}`:`${svc.id} ${name} 到达${e.arr < e.arrPlan-.001?' · 提前到站待点':''}`});
        if (!e.skipped && e.dep <= t) evts.push({ t: e.dep, kind: 'depart', svc: svc.id, text: `${svc.id} ${name} 发车` });
      }
      if (svc.dir === 'down') {
        const i = downSeq(svc.id);
        const e0 = st.events[5].dep;
        evts.push({ t: e0, kind: 'single', svc: svc.id, text: `${svc.id} 进入${STATIONS[5].name}—${STATIONS[6].name}区段（侧${sideOfDown(i)}）` });
      } else {
        const k = upSeq(svc.id);
        const e1 = st.events[1].arr;
        evts.push({ t: e1, kind: 'single', svc: svc.id, text: `${svc.id} 返抵${STATIONS[5].name} · 侧${sideOfUp(k)} 释放` });
      }
    }
    for (const h of holds) {
      if (t >= (h.begin??h.at-h.w) && t < h.at) activeHolds.push(h);
      const atName=h.atName==='浦东'?STATIONS[6].name:h.atName==='虹桥'?STATIONS[0].name:h.atName==='度假区'?STATIONS[5].name:h.atName;
      evts.push({ t: h.begin??h.at-h.w, kind: 'hold', svc: h.svc, text: `区段约束 · ${h.svc} 于${atName}待避 ${fmtOff(h.w)}（等待 ${h.cause} 出清）` });
    }
    for (const inj of injs) {
      const svc = this.byId[inj.svcId];
      evts.push({ t: inj.simTime, kind: 'delay', svc: inj.svcId, text: `调度指令 · ${inj.svcId} 追加 +${Math.round(inj.sec / 60)}′ 晚点，车底 C${svc.set} 后续接续顺延` });
    }
    for(const order of this.limitHistory) if(order.command && order.at<=t) evts.push(order.command);
    for(const command of this.initialControlEvents) if(command.t<=t) evts.push(command);
    const unfinished=Object.values(svcState).filter(st=>st.endAct>CFG.DAY_END).length;
    evts.push({ t: CFG.DAY_END, kind: 'sys', text: unfinished?`图定运营结束 · 限速推演下 ${unfinished} 趟尚未终到`:'运营结束 · 全日 132 趟开行完毕，末班车回场' });
    evts.sort((a, b) => b.t - a.t || (b.seq||0)-(a.seq||0));

    // ---- 7. KPI ----
    const gaps = [];
    let lastDep = null;
    for (const d of this.down) {
      const depAct = svcState[d.id].depAct;
      if (depAct <= t && lastDep !== null) gaps.push(depAct - lastDep);
      if (depAct <= t) lastDep = depAct;
    }
    const kpi = {
      online, turning: turningCnt, completed, punctual,
      punctuality: completed ? punctual / completed : null,
      maxDelay, holds: activeHolds.length, holdsTotal: holds.length,
      headway: gaps.length ? gaps[gaps.length - 1] : CFG.HEADWAY,
      headwayMax: gaps.length ? Math.max(...gaps) : CFG.HEADWAY,
      delayCount: this.services.filter(x => svcState[x.id].delay > 30 && (svcState[x.id].phase === 'run')).length,
      completedTotal: 132,
      activeHolds,
    };

    const state = {
      t, svcState, svcById: svcState, sets, spares, sideInfo, nextEntry,
      events: evts, kpi, holds, timeAt: null,sectionLimits:limits,
      rail: railTelemetry(svcState, sets, t,limits,reservations),
    };
    this._cache = state; this._cacheT = t; this._cacheInj = this.injections.length;
    return state;
  }

  /* 供 UI 查询某车次在 t 时刻的到达/发车实际时刻 */
  actualTimes(svcId, t) {
    const st = this.buildState(t).svcState[svcId];
    return st ? st.events : null;
  }
}
