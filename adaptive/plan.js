"use strict";
const {compile,metrics}=require("../risk/planner");
const {partitions}=require("../experiment");

// Positive durations and fixed edges imply monotone makespan in one
// stage's multiplier. Bound the entire interval, not just grid points.
function safe(graph,base,split,limit=1.05) {
  if (!Number.isFinite(limit) || limit<1) throw Error("Bad slowdown limit");
  if (base.every((n,i)=>n===split[i])) return true;
  for (let i=0;i<base.length;i++) {
    const at=x=>[graph.duration(base,i,x),graph.duration(split,i,x)];
    function bound(lo,hi,left,right,depth) {
      if (left[1]>limit*left[0] || right[1]>limit*right[0]) return false;
      if (right[1]<=limit*left[0]*(1-1e-12)) return true;
      if (!depth) return false; // inconclusive
      const x=(lo+hi)/2, mid=at(x);
      return bound(lo,x,left,mid,depth-1) && bound(x,hi,mid,right,depth-1);
    }
    if (!bound(0.5,3,at(0.5),at(3),12)) return false;
  }
  return true;
}

function planAll(c,mode,train,confidence=0.75) {
  const p=c.speeds.length;
  if (p<2 || !Number.isFinite(confidence) || confidence<0 || confidence>1 ||
      !train.length || !train.every(x=>Number.isFinite(x)&&x>0)) throw Error("Bad inputs");
  const graph=compile(c,mode);
  const candidates=[];
  for (const split of partitions(c.layers,p)) {
    if (!graph.fits(split)) continue;
    const byStage=c.speeds.map((_,i)=>metrics(train.map(x=>graph.duration(split,i,x))));
    candidates.push({split,byStage});
  }
  if (!candidates.length) throw Error("No feasible placement");
  return c.speeds.map((_,pred)=>{
    const ranked=candidates.map(({split,byStage})=>{
      const average=k=>byStage.reduce((s,v,i)=>s+v[k]*(i===pred?confidence:(1-confidence)/(p-1)),0);
      return {split,local:byStage[pred].mean,mean:average("mean"),tail:average("tail")};
    });
    const base=ranked.reduce((a,b)=>b.local<a.local-1e-9?b:a);
    ranked.sort((a,b)=>Math.abs(a.tail-b.tail)>1e-9?a.tail-b.tail:
      Math.abs(a.mean-b.mean)>1e-9?a.mean-b.mean:0);
    const feasible=ranked.filter(v=>v.mean<=1.01*base.mean);
    const guarded=feasible.find(v=>safe(graph,base.split,v.split));
    return {base,mixed:ranked[0],budget:feasible[0],guarded};
  });
}
module.exports={safe,planAll};
