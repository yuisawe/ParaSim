"use strict";
const fs=require("node:fs");
const {defaults}=require("../sim");
const {factors,select,evaluate}=require("./planner");
const trace=name=>factors(require("../calibration/"+name+".json"),defaults.tokens);
const train=["samples","repeat","confirm"].flatMap(trace);
const test=["test1","test2"].flatMap(trace);
const rows=[];
for (const mode of ["GPipe","1F1B"]) for (const batches of [2,8])
  for (const bandwidth of [1,25]) for (let source=0;source<4;source++) {
    const c={...defaults,batches,bandwidth};
    const chosen=select(c,mode,source,train);
    const scores={};
    for (const [method,{split}] of Object.entries(chosen)) {
      const {mean,tail}=evaluate(c,mode,source,test,split);
      scores[method]={split:split.join("-"),mean,tail};
    }
    rows.push({mode,batches,bandwidth,source,scores});
  }
const lines=["mode,batches,GBps,source,method,split,test_mean_ms,test_tail20_ms"];
for (const {mode,batches,bandwidth,source,scores} of rows)
  for (const [method,{split,mean,tail}] of Object.entries(scores))
    lines.push([mode,batches,bandwidth,source,method,split,mean.toFixed(6),tail.toFixed(6)].join(","));
fs.writeFileSync(__dirname+"/scores.csv",lines.join("\n")+"\n");
for (const base of ["nominal","mean"]) for (const key of ["mean","tail"]) {
  const gains=rows.map(({scores:s})=>100*(1-s.tail[key]/s[base][key]));
  const wins=gains.filter(x=>x>1e-7).length,losses=gains.filter(x=>x< -1e-7).length;
  console.log(base,key,{wins,losses,average:gains.reduce((a,b)=>a+b)/rows.length,
    worst:Math.min(...gains),best:Math.max(...gains)});
  if (key==="tail") for (const x of [Math.min(...gains),Math.max(...gains)])
    console.log(rows[gains.indexOf(x)]);
}
