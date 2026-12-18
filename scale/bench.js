"use strict";
const {defaults,simulate}=require("../sim");
const {factors,evaluate}=require("../risk/planner");
const {search}=require("./search");
const read=name=>factors(require("../calibration/"+name+".json"),512);
const train=["samples","repeat","confirm"].flatMap(read);
const held=["wide1","wide2"].flatMap(read);
function config(stages,batches) {
  return {...defaults,layers:8*stages,batches,hidden:2048,memory:24,
    speeds:Array.from({length:stages},(_,i)=>defaults.speeds[i%4])};
}
function heldout(c,mode,pred,split) {
  let tail=0,mean=0;
  for (let i=0;i<c.speeds.length;i++) {
    const w=i===pred ? 0.75 : 0.25/(c.speeds.length-1);
    const v=evaluate(c,mode,i,held,split);
    tail+=v.tail*w;
    mean+=v.mean*w;
  }
  return {tail,mean};
}
function benchmark() {
  const rows=[],scenarios=[];
  for (const stages of [4,8,16]) for (const mode of ["GPipe","1F1B"])
    for (const batches of [2,8]) for (const pred of [0,2]) {
      const c=config(stages,batches);
      const start=performance.now();
      const {base,best,stats,path}=search(c,mode,train,pred);
      const seconds=(performance.now()-start)/1000;
      const control=search(c,mode,train,pred,{objective:"nominal"}).best;
      const other=heldout(c,mode,pred,control.split);
      const ref=stages===4?search(c,mode,train,pred,{exact:true}).best:null;
      const gap=ref?100*(best.tail/ref.tail-1):null;
      if (gap!==null && gap< -1e-7) throw Error("Search beat enumeration");
      const a=heldout(c,mode,pred,base.split),b=heldout(c,mode,pred,best.split);
      const row={stages,layers:c.layers,mode,batches,pred,space:stats.space,visited:stats.visited,
        scored:stats.scored,rounds:stats.rounds,moves:path.length-1,base:base.split.join("-"),
        split:best.split.join("-"),trainGain:100*(1-best.tail/base.tail),gap,
        control:control.split.join("-"),controlMean:other.mean,controlTail:other.tail,
        vsControl:100*(1-b.tail/other.tail),baseMean:a.mean,mean:b.mean,baseTail:a.tail,tail:b.tail,testGain:100*(1-b.tail/a.tail),
        peakGiB:simulate(c,mode,best.split).peak};
      rows.push(row);
      scenarios.push({c,mode,pred,path,control,stats,tests:[a,other,b]});
      console.log(stages,mode,batches,pred,stats.visited,stats.scored,seconds.toFixed(3),row.testGain.toFixed(3),gap);
    }
  require("node:fs").writeFileSync(__dirname+"/cases.js","const cases = "+JSON.stringify(scenarios)+";\n");
  const csv=[Object.keys(rows[0]).join(","),...rows.map(r=>Object.values(r).map(x=>
    typeof x==="number"&&!Number.isInteger(x)?x.toFixed(6):x).join(","))];
  require("node:fs").writeFileSync(__dirname+"/results.csv",csv.join("\n")+"\n");
}
if (require.main===module) benchmark();
module.exports={config,train,heldout};
