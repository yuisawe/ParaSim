"use strict";
const {defaults, simulate, equal, plan, refine} = require("./sim");

// Exhaustive reference for small instances only.
function* partitions(n, p) {
  if (p === 1) { yield [n]; return; }
  for (let i = 1; i <= n-p+1; i++)
    for (const tail of partitions(n-i,p-1)) yield [i,...tail];
}
function oracle(c,mode) {
  let best = null;
  for (const split of partitions(c.layers,c.speeds.length)) {
    const result = simulate(c,mode,split);
    if (result.fits && (!best || result.ms < best.ms)) best = result;
  }
  return best;
}
if (require.main === module) {
  console.log("schedule,layers,microbatches,GBps,method,split,ms,peak_GiB,compute_pct,gap_pct");
  for (const layers of [12,24])
    for (const batches of [2,8])
      for (const bandwidth of [1,25])
        for (const mode of ["GPipe","1F1B"]) {
          const c = {...defaults,layers,batches,bandwidth};
          const best = oracle(c,mode);
          for (const [name,a] of [["equal",equal(c)],["dp",plan(c,mode)],["refine",refine(c,mode)],["oracle",best.split]]) {
            const r = simulate(c,mode,a);
            console.log([mode,layers,batches,bandwidth,name,a.join("-"),
              ...[r.ms,r.peak,100*r.utilization,100*(r.ms/best.ms-1)].map(v => v.toFixed(4))].join(","));
          }
        }
}
module.exports = {oracle,partitions};
