"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {defaults,simulate}=require("../sim");
const {compile,evaluate,select,uncertain}=require("../risk/planner");
const {safe,planAll}=require("./plan");
const train=[0.54,0.92,1,1.3,2.1,3.5];
test("interval check detects an interior slowdown even when endpoints pass",()=>{
  const graph={duration:(a,i,x)=>a[0]===1?Math.max(1,x):0.6+0.6*x};
  assert.equal(safe(graph,[1],[2]),false);
  assert.ok(safe(graph,[1],[1]));
  assert.throws(()=>safe(graph,[1],[2],0.5));
});
for (const mode of ["GPipe","1F1B"]) {
  test(mode+" reference methods and constraints",()=>{
    const c={...defaults,layers:10,batches:2,memory:1.3};
    const all=planAll(c,mode,train);
    const mixed=uncertain(c,mode,train);
    all.forEach(({base,mixed:m,budget,guarded},i)=>{
      assert.deepEqual(base.split,select(c,mode,i,train).mean.split);
      assert.deepEqual(m.split,mixed[i].split);
      assert.ok(budget.mean<=base.mean*1.01 && guarded.mean<=base.mean*1.01);
      assert.ok(m.tail<=budget.tail+1e-8 && budget.tail<=guarded.tail+1e-8);
      assert.ok(guarded.tail<=base.tail+1e-8);
      assert.ok(simulate(c,mode,guarded.split).fits);
      for(let j=0;j<4;j++) for(let n=0;n<=50;n++) {
        const t=split=>evaluate(c,mode,j,[0.5+n/20],split).mean;
        assert.ok(t(guarded.split)<=1.05*t(base.split)+1e-8);
      }
    });
    assert.throws(()=>planAll({...c,memory:0.01},mode,train));
  });
  test(mode+" nontrivial certified moves on the original event engine",()=>{
    const c={...defaults,batches:2,bandwidth:1};
    const [a,b]=mode==="GPipe"?[[15,1,7,1],[16,1,6,1]]:[[17,1,5,1],[18,1,4,1]];
    assert.ok(safe(compile(c,mode),a,b));
    for(let i=0;i<4;i++) for(let n=0;n<=100;n++) {
      const t=split=>evaluate(c,mode,i,[0.5+n/40],split).mean;
      assert.ok(t(b)<=1.05*t(a)+1e-8);
    }
  });
}
