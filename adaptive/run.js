"use strict";
const fs=require("node:fs");
const {simulate,defaults}=require("../sim");
const {factors,metrics}=require("../risk/planner");
const {planAll}=require("./plan");
const read=name=>factors(require("../calibration/"+name+".json"),512);
const train=["samples","repeat","confirm"].flatMap(read);
const choices=[];
for (const mode of ["GPipe","1F1B"]) for (const batches of [2,8])
  for (const bandwidth of [1,25]) {
    const c={...defaults,batches,bandwidth};
    planAll(c,mode,train).forEach((policies,pred)=>choices.push({c,mode,pred,policies}));
  }
const test=["guard1","guard2"].flatMap(read);
const inside=x=>x>=0.5 && x<=3;
console.log("test range",Math.min(...test),Math.max(...test),"outside",test.filter(x=>!inside(x)).length);
const rows=[];
for (const {c,mode,pred,policies} of choices) {
  const {batches,bandwidth}=c;
  const ref=[];
  for (const [method,choice] of Object.entries(policies)) {
    const {split}=choice;
    for (let actual=0;actual<4;actual++) {
      const times=test.map(x=>{
        const speeds=c.speeds.map((v,i)=>i===actual?v/x:v);
        return simulate({...c,speeds},mode,split).ms;
      });
      if (method==="base") ref.push(times);
      const worst=condition=>{
        const ratios=times.map((t,j)=>100*(t/ref[actual][j]-1)).filter((_,j)=>condition(test[j]));
        return ratios.length?Math.max(...ratios):null;
      };
      const inPct=worst(inside);
      if (method==="guarded" && inPct>5+1e-7) throw Error("Bound violation");
      rows.push({mode,batches,bandwidth,pred,actual,method,split:split.join("-"),
        trainMean:choice.mean,trainTail:choice.tail,...metrics(times),inPct,outPct:worst(x=>!inside(x))});
    }
  }
}
const lines=[Object.keys(rows[0]).join(","),...rows.map(r=>Object.values(r).map(v=>
  typeof v==="number" && !Number.isInteger(v)?v.toFixed(6):v).join(","))];
fs.writeFileSync(__dirname+"/results.csv",lines.join("\n")+"\n");
for (const method of Object.keys(choices[0].policies)) {
  const subset=rows.filter(r=>r.method===method);
  const avg=k=>subset.reduce((s,r)=>s+r[k]*(r.pred===r.actual?0.75:1/12),0)/choices.length;
  const changed=choices.filter(({policies:p})=>p[method].split.join()!==p.base.split.join()).length;
  console.log(method,changed,["trainMean","trainTail","mean","tail"].map(avg),Math.max(...subset.map(r=>r.inPct)));
}
const exported=choices.map(({mode,c:{batches,bandwidth},pred,policies})=>({
  mode,batches,bandwidth,pred,splits:Object.values(policies).map(r=>r.split)
}));
fs.writeFileSync(__dirname+"/choices.js","const choices = "+JSON.stringify(exported)+";\n");
