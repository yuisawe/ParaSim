"use strict";
const {costs}=require("../sim");
const {compile,metrics}=require("../risk/planner");

function times(samples) {
  return samples.map(([f,b])=>{
    if (![f,b].every(x=>Number.isFinite(x)&&x>0)) throw Error("Invalid timing");
    return f+b;
  });
}
function normalize(probe) {
  if (!probe.length || probe.length%2!==1) throw Error("Need an odd number of observations");
  const values=times(probe);
  const anchor=values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)];
  return {anchor,probe:values.map(x=>x/anchor)};
}

function scorer(entry) {
  const {c,mode,pred,control,path}=entry;
  const graph=compile(c,mode);
  const plans=[control.split,path.at(-1).split];
  return multipliers=>{
    if (!multipliers.length || !multipliers.every(x=>Number.isFinite(x)&&x>0))
      throw Error("Invalid multipliers");
    return plans.map(split=>c.speeds.reduce((v,_,i)=>{
      const w=i===pred?0.75:0.25/(c.speeds.length-1);
      const values=multipliers.map(x=>graph.duration(split,i,x));
      return v+w*metrics(values).tail;
    },0));
  };
}

// The decision receives no future samples or precomputed test scores.
function choose(score,probe) {
  const {anchor,probe:xs}=normalize(probe);
  const [nominal,tail]=score(xs);
  const forecast=100*(1-tail/nominal);
  return {anchor,forecast,selected:forecast>1?"tail":"nominal"};
}
function replay(entry,samples) {
  if (samples.length!==84) throw Error("Expected 21 probe + 63 future observations");
  const score=scorer(entry);
  const decision=choose(score,samples.slice(0,21));
  const future=times(samples.slice(21)).map(x=>x/decision.anchor);
  const [nominal,tail]=score(future);
  const chosen=decision.selected==="tail"?tail:nominal;
  return {...decision,nominal,tail,chosen,realized:100*(1-tail/nominal),
    gainNominal:100*(1-chosen/nominal),gainTail:100*(1-chosen/tail),
    regret:100*(chosen/Math.min(nominal,tail)-1)};
}
module.exports={normalize,scorer,choose,replay};

// Four windows of 21 iterations. For each of the last three windows,
// choose using only the preceding window. Keep the original time scale.
function rolling(entry,samples) {
  if (samples.length!==84) throw Error("Expected 84 timings");
  const score=scorer(entry);
  const {anchor}=normalize(samples.slice(0,21));
  const values=times(samples).map(x=>x/anchor);
  const choices=[];
  for(let i=21;i<84;i+=21) {
    const [a,b]=score(values.slice(i-21,i));
    choices.push(100*(1-b/a)>1?1:0);
  }
  const changes=choices.slice(1).filter((v,i)=>v!==choices[i]).length;
  const {c,mode,pred,control,path}=entry;
  const graph=compile(c,mode);
  const splits=[control.split,path.at(-1).split];
  // Serialized direct copies of the model state for layers with a new owner.
  const owners=splits.map(split=>split.flatMap((n,i)=>Array(n).fill(i)));
  const moved=owners[0].filter((v,i)=>v!==owners[1][i]).length;
  const pause=moved*(costs(c).state*2**30/(c.bandwidth*1e6)+c.latency/1000);
  // For subsequent windows, replay the preceding window with a one-time
  // copy cost and compare switching to staying on the current placement.
  const aware=[choices[0]];
  for(let k=1;k<3;k++) {
    const current=aware[k-1],window=values.slice(k*21,(k+1)*21);
    const stay=score(window)[current];
    let change=0;
    for(let i=0;i<c.speeds.length;i++) {
      const w=i===pred?0.75:0.25/(c.speeds.length-1);
      const v=window.map(x=>graph.duration(splits[1-current],i,x));
      v[0]+=pause;
      change+=w*metrics(v).tail;
    }
    aware.push(change<stay*0.99?1-current:current);
  }
  const scores=[0,0,0,0,0,0];
  for(let i=0;i<c.speeds.length;i++) {
    const w=i===pred?0.75:0.25/(c.speeds.length-1);
    const trace=splits.map(s=>values.slice(21).map(x=>graph.duration(s,i,x)));
    const dynamic=trace[0].map((_,j)=>trace[choices[Math.floor(j/21)]][j]);
    const charged=dynamic.map((ms,j)=>{
      const block=j/21;
      return j>0 && j%21===0 && choices[block]!==choices[block-1] ? ms+pause : ms;
    });
    const awareTimes=trace[0].map((_,j)=>{
      const block=Math.floor(j/21);
      const copying=j>0 && j%21===0 && aware[block]!==aware[block-1];
      return trace[aware[block]][j]+(copying?pause:0);
    });
    [trace[0],trace[1],trace[choices[0]],dynamic,charged,awareTimes].forEach((v,j)=>scores[j]+=w*metrics(v).tail);
  }
  const [nominal,tail,fixed,online,charged,awareTime]=scores;
  return {choices:choices.join("-"),changes,nominal,tail,fixed,online,charged,moved,pause,
    aware:aware.join("-"),awareTime,awareGain:100*(1-awareTime/fixed),
    netGain:100*(1-charged/fixed),
    gainFixed:100*(1-online/fixed),gainNominal:100*(1-online/nominal)};
}
module.exports.rolling=rolling;
