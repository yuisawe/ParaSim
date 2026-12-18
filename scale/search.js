"use strict";
const {plan}=require("../sim");
const {compile,metrics}=require("../risk/planner");
const {safe}=require("../adaptive/plan");
const {partitions}=require("../experiment");

// Number of contiguous, non-empty assignments before memory filtering.
function count(layers,stages) {
  if (!Number.isInteger(layers)||!Number.isInteger(stages)||stages<1||layers<stages)
    throw Error("Invalid dimensions");
  let result=1n;
  for (let i=1;i<stages;i++) result=result*BigInt(layers-i)/BigInt(i);
  return result;
}

function* moves(split,step) {
  for (let i=0;i<split.length;i++) if (split[i]>step)
    for (let j=0;j<split.length;j++) if (i!==j) {
      const next=split.slice();
      next[i]-=step;
      next[j]+=step;
      yield next;
    }
}

// All comparisons use the same deterministic, memory-feasible DP baseline.
// For an accepted plan, certify the whole [0.5,3] interval for every source.
function search(c,mode,train,pred,{confidence=0.75,rounds=8,exact=false,objective="tail"}={}) {
  const seed=plan(c,mode);
  if (!seed) throw Error("No feasible placement");
  const p=seed.length;
  if (!["nominal","tail"].includes(objective) || p<2 || !Number.isInteger(pred) || pred<0 || pred>=p ||
      !Number.isFinite(confidence) || confidence<0 || confidence>1 ||
      !Array.isArray(train) || !train.length || !train.every(x=>Number.isFinite(x)&&x>0) ||
      !Number.isInteger(rounds) || rounds<1 || rounds>100) throw Error("Invalid search inputs");
  const total=count(c.layers,p);
  if (exact && total>100000n) throw Error("Use bounded search for large spaces");
  const graph=compile(c,mode);
  const stats={space:total.toString(),visited:0,scored:0,checks:0,rounds:0};
  function score(split) {
    stats.scored++;
    let mean=0,tail=0;
    for (let i=0;i<p;i++) {
      const w=i===pred?confidence:(1-confidence)/(p-1);
      const v=metrics(train.map(x=>graph.duration(split,i,x)));
      mean+=w*v.mean;
      tail+=w*v.tail;
    }
    return {split,mean,tail,nominal:graph.duration(split,0,1)};
  }
  const base=score(seed);
  const seen=new Set([seed.join()]);
  const path=[base];
  let best=base;
  function consider(split) {
    const key=split.join();
    if (seen.has(key)) return;
    seen.add(key);
    if (!graph.fits(split)) return;
    // A single violation at either endpoint invalidates the whole split.
    for(let i=0;i<p;i++) for(const x of [3,0.5])
      if(graph.duration(split,i,x)>1.05*graph.duration(seed,i,x)) return;
    const candidate=score(split);
    if (candidate.mean>1.01*base.mean || candidate[objective]>=best[objective]-1e-9) return;
    stats.checks++;
    if (safe(graph,seed,split)) best=candidate;
  }
  if (exact) {
    for (const s of partitions(c.layers,p)) consider(s);
    if (best!==base) path.push(best);
  } else {
    // Coarse-to-fine: cap the number of complete neighborhoods, not
    // individual candidates. Always reserve a round for unit moves.
    let step=2**Math.max(0,Math.min(rounds-1,Math.floor(Math.log2(c.layers/p))-1));
    for (let r=0;r<rounds;r++) {
      stats.rounds++;
      if (r===rounds-1) step=1;
      const prior=best;
      for (const s of moves(prior.split,step)) consider(s);
      if (best!==prior) path.push(best);
      else if (step===1) break;
      else step/=2;
    }
  }
  stats.visited=seen.size;
  return {base,best,path,stats};
}
module.exports={count,moves,search};
