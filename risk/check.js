"use strict";
// Exploratory checks after the primary run. Do not alter the primary scores.
const fs=require("node:fs");
const {defaults}=require("../sim");
const {factors,select,evaluate}=require("./planner");
const trace=name=>factors(require("../calibration/"+name+".json"),defaults.tokens);
const train=["samples","repeat","confirm"].flatMap(trace);
const held=["test1","test2"].flatMap(trace);
const trimmed=train.slice();
trimmed.splice(trimmed.indexOf(Math.max(...train)),1);
const lines=["mode,batches,GBps,predicted,actual,scenario,mean_gain_pct,tail_gain_pct"];
const summary={};
for (const mode of ["GPipe","1F1B"]) for (const batches of [2,8])
  for (const bandwidth of [1,25]) for (let source=0;source<4;source++) {
    const c={...defaults,batches,bandwidth};
    for (const [name,data] of [["full",train],["drop_max",trimmed]]) {
      const {mean,tail}=select(c,mode,source,data);
      for (let actual=0;actual<4;actual++) {
        if (name==="drop_max" && actual!==source) continue;
        const scenario=actual===source?name:"wrong_stage";
        const a=evaluate(c,mode,actual,held,mean.split);
        const b=evaluate(c,mode,actual,held,tail.split);
        const gains=["mean","tail"].map(k=>100*(1-b[k]/a[k]));
        lines.push([mode,batches,bandwidth,source,actual,scenario,...gains.map(x=>x.toFixed(6))].join(","));
        (summary[scenario]??=[]).push(gains);
      }
    }
  }
for (const [name,rows] of Object.entries(summary)) {
  console.log(name,rows.length,[0,1].map(i=>rows.reduce((s,r)=>s+r[i],0)/rows.length),
    rows.filter(r=>r[1]<-1e-7).length,Math.min(...rows.map(r=>r[1])));
}
fs.writeFileSync(__dirname+"/sensitivity.csv",lines.join("\n")+"\n");
