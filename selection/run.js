"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {normalize,scorer,replay,rolling}=require("./policy");
const cases=JSON.parse(fs.readFileSync(path.join(__dirname,"../scale/cases.js"),"utf8")
  .replace(/^const cases = /,"").trim().slice(0,-1));
function summarize(rows) {
  const avg=k=>rows.reduce((v,r)=>v+r[k],0)/rows.length;
  const switches=rows.filter(r=>r.selected==="tail");
  return {n:rows.length,switches:switches.length,correct:switches.filter(r=>r.realized>0).length,
    opportunities:rows.filter(r=>r.realized>1).length,vsNominal:avg("gainNominal"),
    vsTail:avg("gainTail"),regret:avg("regret"),worst:Math.max(...rows.map(r=>r.regret))};
}
function write(name,rows) {
  const lines=[Object.keys(rows[0]).join(","),...rows.map(r=>Object.values(r)
    .map(x=>typeof x==="number"&&!Number.isInteger(x)?x.toFixed(6):x).join(","))];
  fs.writeFileSync(path.join(__dirname,name+".csv"),lines.join("\n")+"\n");
}
const rows=[],traces=[];
for(const run of ["wide3","wide4","wide5"]) {
  const data=require("../calibration/"+run+".json");
  if(data.hidden!==2048||data.probe_count!==21) throw Error("Mismatched calibration");
  const samples=data.samples[512];
  const {anchor}=normalize(samples.slice(0,21));
  const xs=samples.map(([f,b])=>(f+b)/anchor);
  traces.push({run,xs});
  for(const {mode,c,pred,path,control} of cases)
    rows.push({run,stages:c.speeds.length,mode,batches:c.batches,pred,...replay({mode,c,pred,path,control},samples)});
  console.log(run,Math.min(...xs),Math.max(...xs),summarize(rows.slice(-24)));
}
console.log("aggregate",summarize(rows));
write("results",rows);
// Diagnostic only: a deterministic single-source multiplier. Never used for selection.
const sweep=cases.map(({c,mode,pred,control,path})=>{
  const score=scorer({c,mode,pred,control,path});
  const gains=Array.from({length:51},(_,i)=>{
    const [a,b]=score([(50+5*i)/100]);
    return +(100*(1-b/a)).toFixed(6);
  });
  return {stages:c.speeds.length,mode,batches:c.batches,pred,gains};
});
const grid=Array.from({length:51},(_,i)=>{
  const v=sweep.map(s=>s.gains[i]);
  return {multiplier:(50+i*5)/100,average:v.reduce((a,b)=>a+b)/v.length,
    wins:v.filter(g=>g>0).length,ties:v.filter(g=>g===0).length,losses:v.filter(g=>g<0).length};
});
write("sensitivity",grid);
console.table(grid.filter((_,i)=>i%5===0));


// Post-hoc replay: deterministic slowdown every fourth step. Preserve raw samples.
const stress=[],online=[];
for (const {run} of traces) {
  const raw=require("../calibration/"+run+".json").samples[512];
  for(const state of ["original","persistent","recovered","late"]) {
    const synthetic=raw.map(([f,b],i)=>{
      const active=state!=="original" && (i<21 ? state!=="late" : state!=="recovered");
      return active && (i+1)%4===0 ? [2*f,2*b] : [f,b];
    });
    for (const {mode,c,pred,path,control} of cases) {
      online.push({state,run,stages:c.speeds.length,mode,batches:c.batches,pred,
        ...rolling({mode,c,pred,path,control},synthetic)});
      if(state!=="original") stress.push({state,run,stages:c.speeds.length,mode,batches:c.batches,pred,
        ...replay({mode,c,pred,path,control},synthetic)});
    }
  }
}
for (const state of ["persistent","recovered","late"])
  console.log(state,summarize(stress.filter(r=>r.state===state)));
write("stress",stress);
write("online",online);
for(const state of ["original","persistent","recovered","late"]) {
  const v=online.filter(r=>r.state===state);
  console.log(state,...["changes","gainFixed","gainNominal","netGain","awareGain"].map(k=>v.reduce((s,r)=>s+r[k],0)/v.length));
}

fs.writeFileSync(path.join(__dirname,"data.js"),"const study = "+JSON.stringify({rows,traces,sweep,stress,online})+";\n");
