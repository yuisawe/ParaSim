"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {defaults,simulate}=require("../sim");
const {partitions}=require("../experiment");
const {metrics,compile,select,evaluate,factors}=require("./planner");
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+" != "+b);
test("fractional upper tail and normalized trace",()=>{
  close(metrics([1,2,3,4,5,6]).tail,(6+0.2*5)/1.2);
  close(metrics([7]).tail,7);
  assert.deepEqual(factors({samples:{512:[[1,2],[2,4],[3,6]]}},512),[0.5,1,1.5]);
  assert.throws(()=>metrics([]));
});
for (const mode of ["GPipe","1F1B"]) {
  test(mode+" packed replay matches full event simulation",()=>{
    for (const batches of [1,2,8]) for (const bandwidth of [1,25]) {
      const c={...defaults,batches,bandwidth,memory:1,layers:9};
      const graph=compile(c,mode);
      for (const split of partitions(c.layers,4)) for (const x of [0.5,1,3]) {
        const source=split[0]%4;
        const speeds=c.speeds.map((v,i)=>i===source?v/x:v);
        const full=simulate({...c,speeds},mode,split);
        close(graph.duration(split,source,x),full.ms);
        assert.equal(graph.fits(split),full.fits);
      }
    }
  });
  test(mode+" robust placement agrees with direct enumeration",()=>{
    const c={...defaults,layers:9,memory:1};
    const samples=[0.8,1,1.1,1.3,1.9,2.5];
    const selected=select(c,mode,1,samples);
    const valid=[...partitions(9,4)].filter(s=>simulate(c,mode,s).fits);
    for (const key of ["mean","tail"]) {
      const optimum=Math.min(...valid.map(s=>evaluate(c,mode,1,samples,s)[key]));
      close(selected[key].score,optimum);
    }
    const stable=select(c,mode,1,[1,1,1]);
    assert.deepEqual(stable.nominal.split,stable.tail.split);
    assert.throws(()=>select({...c,memory:0.01},mode,1,samples));
  });
}
test("location weighting recovers known-source and uniform special cases",()=>{
  const {uncertain}=require("./planner");
  const c={...defaults,layers:10};
  const train=[0.7,1,1.3,2];
  const known=uncertain(c,"1F1B",train,1);
  const uniform=uncertain(c,"1F1B",train,0.25);
  const mixed=uncertain(c,"1F1B",train);
  for(let i=0;i<4;i++) {
    assert.deepEqual(known[i].split,select(c,"1F1B",i,train).tail.split);
    assert.deepEqual(uniform[i].split,uniform[0].split);
    const score=split=>c.speeds.reduce((s,_,j)=>
      s+evaluate(c,"1F1B",j,train,split).tail*(i===j?0.75:1/12),0);
    close(mixed[i].score,Math.min(...[...partitions(10,4)].map(score)));
  }
  assert.throws(()=>uncertain(c,"1F1B",train,1.1));
});
