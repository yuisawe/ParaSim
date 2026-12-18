"use strict";
const fs=require("node:fs");
const {defaults}=require("../sim");
const {factors,select,uncertain,evaluate}=require("./planner");
const trace=name=>factors(require("../calibration/"+name+".json"),defaults.tokens);
const train=["samples","repeat","confirm"].flatMap(trace);
const held=["location1","location2"].flatMap(trace);
const rows=[];
for (const mode of ["GPipe","1F1B"]) for (const batches of [2,8])
  for (const bandwidth of [1,25]) {
    const c={...defaults,batches,bandwidth};
    const mixed=uncertain(c,mode,train);
    for (let predicted=0;predicted<4;predicted++) {
      const {mean,tail}=select(c,mode,predicted,train);
      for (const [method,{split}] of Object.entries({mean,tail,mixed:mixed[predicted]}))
        for (let actual=0;actual<4;actual++) {
          const result=evaluate(c,mode,actual,held,split);
          rows.push({mode,batches,bandwidth,predicted,actual,method,split:split.join("-"),
            mean:+result.mean.toFixed(6),tail:+result.tail.toFixed(6)});
        }
    }
  }
const lines=[Object.keys(rows[0]).join(","),...rows.map(row=>Object.values(row).join(","))];
fs.writeFileSync(__dirname+"/location.csv",lines.join("\n")+"\n");
fs.writeFileSync(__dirname+"/data.js","const observations = "+JSON.stringify(rows)+";\n");
for (const name of ["mean","tail","mixed"]) {
  const subset=rows.filter(r=>r.method===name);
  const average=(hit,k)=>{
    const v=subset.filter(r=>(r.predicted===r.actual)===hit);
    return v.reduce((s,r)=>s+r[k],0)/v.length;
  };
  for (const k of ["mean","tail"]) {
    const a=average(true,k),b=average(false,k);
    console.log(name,k,a,b,0.75*a+0.25*b);
  }
}
