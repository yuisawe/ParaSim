"use strict";
// Fixed design grid. Each scenario compares identical resources across methods.
const fs = require("node:fs");
const {defaults,plan,refine,equal,simulate} = require("./sim");
const {oracle} = require("./experiment");
function* permutations(xs) {
  if (!xs.length) yield [];
  for (const x of xs)
    for (const tail of permutations(xs.filter(v=>v!==x))) yield [x,...tail];
}
const header = "speeds,schedule,microbatches,GBps,budget_GiB,method,split,ms,gap_pct";
const lines = [header];
for (const speeds of permutations(defaults.speeds))
  for (const mode of ["GPipe","1F1B"])
    for (const batches of [2,8])
      for (const bandwidth of [1,25])
        for (const memory of [1,8]) {
          const c = {...defaults,layers:12,speeds,batches,bandwidth,memory};
          const best = oracle(c,mode);
          if (!best) throw Error("No feasible reference");
          for (const [name,split] of [["equal",equal(c)],["dp",plan(c,mode)],
                                      ["refine",refine(c,mode)],["oracle",best.split]]) {
            const r = simulate(c,mode,split);
            const gap = (r.ms/best.ms-1)*100;
            lines.push([speeds.join("-"),mode,batches,bandwidth,memory,name,split.join("-"),
              r.fits?r.ms.toFixed(6):"",r.fits?gap.toFixed(5):""].join(","));
          }
        }
fs.writeFileSync(__dirname+"/sweep.csv",lines.join("\n")+"\n");
for (const m of [2,8]) for (const name of ["equal","dp","refine"]) {
  const gaps = lines.slice(1).map(line=>line.split(","))
    .filter(row=>+row[2]===m && row[5]===name && row[8]!=="").map(row=>+row[8]);
  console.log(m,name,gaps.length,gaps.filter(x=>x===0).length,
    (gaps.reduce((a,b)=>a+b,0)/gaps.length).toFixed(3),Math.max(...gaps));
}
