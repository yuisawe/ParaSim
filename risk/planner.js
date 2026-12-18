"use strict";
const {simulate,equal,costs} = require("../sim");
const {partitions} = require("../experiment");

function factors(run, tokens) {
  const times = run.samples[tokens].map(([f,b])=>f+b);
  if (!times.length || !times.every(x=>Number.isFinite(x) && x>0)) throw Error("Bad trace");
  const sorted = times.slice().sort((a,b)=>a-b);
  const median = (sorted[Math.floor((times.length-1)/2)]+sorted[Math.floor(times.length/2)])/2;
  return times.map(t=>t/median);
}

// Empirical expected shortfall, including fractional mass at the cutoff.
function metrics(values) {
  if (!values.length) throw Error("Empty observations");
  const desc = values.slice().sort((a,b)=>b-a);
  const mass = desc.length/5;
  let tail = 0;
  for (let i=0; i<mass; i++) tail += desc[i]*Math.min(1,mass-i);
  return {mean:values.reduce((a,b)=>a+b,0)/values.length, tail:tail/mass};
}

// For a fixed schedule, dependencies do not change with the partition.
// Replay in topological order using packed arrays to avoid rebuilding each DAG.
function compile(c,mode) {
  if (c.profile) throw Error("Synthetic cluster only");
  const {events,stages} = simulate(c,mode,equal(c));
  const k = costs(c);
  const pending = events.map(e=>e.deps.length);
  const children = events.map(()=>[]);
  for (const e of events) for (const dep of e.deps) children[dep].push(e.id);
  const ids = events.filter(e=>!e.deps.length).map(e=>e.id);
  for (const id of ids) for (const child of children[id]) if (!--pending[child]) ids.push(child);
  if (ids.length!==events.length) throw Error("Bad graph");
  const n = ids.length;
  const rank = new Int32Array(n), time = new Float64Array(n);
  const offsets = new Int32Array(n+1), predecessors = [];
  const index = new Int32Array(n);
  ids.forEach((id,i)=>{
    index[id]=i;
    const e = events[id];
    rank[i] = e.kind.length===1 ? e.rank : -1;
    time[i] = e.kind==="F" ? k.forward[e.rank] : e.kind==="B" ? k.backward[e.rank] : k.transfer;
    for (const dep of e.deps) predecessors.push(index[dep]);
    offsets[i+1]=predecessors.length;
  });
  const ends = new Float64Array(n);
  function duration(split,source,factor) {
    let ms = 0;
    for (let i=0;i<n;i++) {
      let start=0;
      for (let j=offsets[i];j<offsets[i+1];j++) start=Math.max(start,ends[predecessors[j]]);
      const r=rank[i];
      const d=r<0 ? time[i] : time[i]*split[r]*(r===source ? factor : 1);
      ends[i]=start+d;
      ms=Math.max(ms,ends[i]);
    }
    return ms;
  }
  const fits = split=>split.every((layers,i)=>layers*(k.state+stages[i].peak*k.saved)<=c.memory);
  return {duration,fits};
}

function select(c,mode,source,train) {
  if (!Number.isInteger(source) || source<0 || source>=c.speeds.length ||
      !train.length || !train.every(x=>Number.isFinite(x) && x>0)) throw Error("Bad scenarios");
  const graph=compile(c,mode);
  const best={};
  for (const split of partitions(c.layers,c.speeds.length)) {
    if (!graph.fits(split)) continue;
    const nominal=graph.duration(split,source,1);
    const {mean,tail}=metrics(train.map(x=>graph.duration(split,source,x)));
    for (const [method,score] of Object.entries({nominal,mean,tail})) {
      const prev=best[method];
      if (!prev || score<prev.score-1e-9 ||
          (Math.abs(score-prev.score)<=1e-9 && mean<prev.mean-1e-9))
        best[method]={split,score,mean};
    }
  }
  if (!best.nominal) throw Error("No feasible placement");
  return best;
}

// Independent scoring through the original simulator.
function evaluate(c,mode,source,test,split) {
  return metrics(test.map(factor=>{
    const speeds=c.speeds.map((v,i)=>i===source?v/factor:v);
    const result=simulate({...c,speeds},mode,split);
    if (!result.fits) throw Error("Out of budget");
    return result.ms;
  }));
}
module.exports={factors,metrics,compile,select,evaluate};

// Expected conditional tail cost under an uncertain source prediction.
// Evaluate each possible actual source once per split for all predictions.
function uncertain(c,mode,train,confidence=0.75) {
  const p=c.speeds.length;
  if (p<2 || !Number.isFinite(confidence) || confidence<0 || confidence>1 ||
      !train.length || !train.every(x=>Number.isFinite(x) && x>0))
    throw Error("Invalid scenario weights or trace");
  const graph=compile(c,mode);
  const best=Array(p).fill(null);
  for (const split of partitions(c.layers,p)) {
    if (!graph.fits(split)) continue;
    const costs=c.speeds.map((_,i)=>metrics(train.map(x=>graph.duration(split,i,x))));
    for (let i=0;i<p;i++) {
      const weighted=k=>costs.reduce((v,d,j)=>v+d[k]*(i===j?confidence:(1-confidence)/(p-1)),0);
      const score=weighted("tail"),mean=weighted("mean"),prev=best[i];
      if (!prev || score<prev.score-1e-9 ||
          (Math.abs(score-prev.score)<=1e-9 && mean<prev.mean-1e-9))
        best[i]={split,score,mean};
    }
  }
  if (!best[0]) throw Error("No feasible placement");
  return best;
}
module.exports.uncertain=uncertain;
