"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {defaults, simulate, equal, plan, refine, costs} = require("./sim");
const {partitions,oracle} = require("./experiment");
const close = (a,b) => assert.ok(Math.abs(a-b)<1e-8, a+" != "+b);

for (const mode of ["GPipe","1F1B"]) {
  test(mode+" closed form, homogeneous stages and negligible transfers", () => {
    for (const p of [1,2,4,6]) for (const batches of [1,2,8]) {
      const c = {...defaults,speeds:Array(p).fill(40),batches,latency:0,bandwidth:1e6,tokens:1,hidden:1024};
      const r = simulate(c,mode,equal(c));
      const f = costs(c).forward[0]*c.layers/p;
      const ideal = 3*(p+batches-1)*f;
      assert.ok(r.ms>=ideal-1e-10 && r.ms<=ideal+2*p*batches*costs(c).transfer+1e-10);
    }
  });
  test(mode+" exact single microbatch latency", () => {
    const c = {...defaults,batches:1}, k = costs(c);
    close(simulate(c,mode,equal(c)).ms,18*k.forward.reduce((a,b)=>a+b)+6*k.transfer);
  });
  test(mode+" communication, resource exclusion and activation lifetime", () => {
    for (const batches of [1,3,9]) {
      const c = {...defaults,batches};
      const r = simulate(c,mode,plan(c,mode));
      const streams = new Map();
      assert.equal(r.events.length,14*batches);
      for (const e of r.events) {
        for (const i of e.deps) assert.ok(r.events[i].end<=e.start);
        const key = e.rank+":"+(e.kind.length===1?"compute":e.kind);
        assert.ok((streams.get(key)||0)<=e.start);
        streams.set(key,e.end);
        const find = (rank,kind) => r.events.find(x => x.rank===rank && x.kind===kind && x.batch===e.batch);
        if (e.kind==="B") assert.ok(find(e.rank,"F").end<=e.start);
        if (e.kind==="F" && e.rank) assert.ok(find(e.rank-1,"sendF").end<=e.start);
        if (e.kind==="B" && e.rank<3) assert.ok(find(e.rank+1,"sendB").end<=e.start);
        if (e.kind.startsWith("send")) assert.ok(find(e.rank,e.kind.at(-1)).end<=e.start);
      }
      r.stages.forEach((s,i) => assert.equal(s.peak,mode==="GPipe"?batches:Math.min(4-i,batches)));
    }
  });
  test(mode+" minimax DP agrees with exhaustive enumeration", () => {
    for (const memory of [0.1,0.75,1,8]) {
      const c = {...defaults,layers:12,memory};
      const score = a => Math.max(...a.map((n,i)=>n/c.speeds[i]));
      const feasible = [...partitions(12,4)].filter(a=>simulate(c,mode,a).fits);
      const a = plan(c,mode);
      if (!feasible.length) assert.equal(a,null);
      else {
        assert.ok(simulate(c,mode,a).fits);
        close(score(a),Math.min(...feasible.map(score)));
        const improved = simulate(c,mode,refine(c,mode));
        assert.ok(improved.fits && improved.ms<=simulate(c,mode,a).ms);
        assert.ok(oracle(c,mode).ms<=improved.ms);
      }
    }
  });
}
test("invalid inputs",()=>{
  assert.throws(()=>equal({...defaults,bandwidth:0}));
  assert.throws(()=>simulate(defaults,"GPipe",[24]));
  assert.throws(()=>simulate(defaults,"unknown",[6,6,6,6]));
});
test("local profile interpolates times separately and rejects extrapolation",()=>{
  const c = {...defaults, speeds:[1],batches:1,layers:4,tokens:256,
    profile:{hidden:1024,points:[[128,1,3,1000],[384,3,4,3000]]}};
  close(simulate(c,"1F1B",[4]).ms,22);
  close(costs(c).saved*2**30,2000);
  assert.throws(()=>costs({...c,tokens:512}));
  assert.throws(()=>costs({...c,hidden:2048}));
  assert.throws(()=>costs({...c,speeds:[1,2]}));
});
