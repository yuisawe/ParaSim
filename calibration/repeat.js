"use strict";
// Reuse the first run's profile. An optional single anchor at length 512
// measures how much a session-specific multiplicative correction can explain.
const {simulate,defaults} = require("../sim");
const profile = require("./profile.json");
const data = process.argv.includes("--confirm") ? require("./confirm.json") : require("./repeat.json");
const assert = require("node:assert/strict");
assert.equal(data.gpu,profile.gpu);
assert.equal(data.hidden,profile.hidden);
assert.ok(!data.holdout.includes(512));
function actual(tokens) {
  const v = data.samples[tokens].map(([f,b])=>data.depth*(f+b)).sort((a,b)=>a-b);
  return v[Math.floor(v.length/2)];
}
function estimate(tokens) {
  const c = {...defaults,profile,hidden:data.hidden,tokens,speeds:[1],layers:data.depth,batches:1};
  return simulate(c,"1F1B",[data.depth]).ms;
}
const factor = actual(512)/estimate(512);
let frozen = 0, scaled = 0;
for (const s of data.holdout) {
  const obs = actual(s), pred = estimate(s);
  const error = x => 100*Math.abs(x/obs-1);
  frozen += error(pred);
  scaled += error(pred*factor);
  console.log(s,obs,pred,pred*factor);
}
console.log("scale, frozen MAPE, scaled MAPE",factor,frozen/data.holdout.length,scaled/data.holdout.length);
