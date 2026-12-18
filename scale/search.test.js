"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {count,moves,search}=require("./search");
const {config,train}=require("./bench");
const {simulate}=require("../sim");
const {partitions}=require("../experiment");
const {compile,evaluate}=require("../risk/planner");
const {safe}=require("../adaptive/plan");
test("exact space sizes and legal distinct moves",()=>{
  assert.equal(count(128,16),11667877650157772175n);
  assert.equal(count(32,4),4495n);
  assert.equal(count(16,16),1n);
  const next=[...moves([1,2,3,4],2)];
  assert.equal(new Set(next.map(s=>s.join())).size,6);
  for(const a of next) assert.ok(a.every(n=>n>0) && a.reduce((s,n)=>s+n)===10);
});
test("invalid or infeasible searches fail before scoring",()=>{
  const c=config(4,2);
  for(const opts of [{exact:true},{rounds:0},{objective:"unknown"},{confidence:2}])
    assert.throws(()=>search(config(16,2),"1F1B",train,1,opts));
  assert.throws(()=>search({...c,memory:0.001},"GPipe",train,0));
  assert.throws(()=>search(c,"GPipe",[],0));
  assert.throws(()=>search(c,"GPipe",train,4));
});
for(const mode of ["GPipe","1F1B"]) {
  test(mode+" compare enumeration to independent unpruned scoring",()=>{
    const c={...config(4,2),layers:11},xs=[0.8,1,1.2,2,2.8,3.5];
    const {base,best}=search(c,mode,xs,2,{exact:true});
    const graph=compile(c,mode);
    let opt=Infinity;
    for(const split of partitions(11,4)) {
      if (!graph.fits(split) || !safe(graph,base.split,split)) continue;
      const scores=c.speeds.map((_,i)=>evaluate(c,mode,i,xs,split));
      const avg=k=>scores.reduce((s,v,i)=>s+v[k]*(i===2?0.75:1/12),0);
      if(avg("mean")<=1.01*base.mean) opt=Math.min(opt,avg("tail"));
    }
    assert.ok(Math.abs(best.tail-opt)<1e-7);
  });
  test(mode+" bounded search respects both constraints and work budget",()=>{
    const c=config(8,2);
    for (const objective of ["tail","nominal"]) {
      const {stats,path,base,best}=search(c,mode,train,2,{rounds:4,objective});
      assert.ok(stats.visited<=1+4*8*7 && stats.scored<=stats.visited);
      assert.ok(best[objective]<=base[objective]);
      for (const [idx,v] of path.entries()) {
        if(idx) assert.ok(path[idx-1][objective]>v[objective]);
        assert.ok(v.mean<=base.mean*1.01);
        assert.ok(simulate(c,mode,v.split).fits);
        assert.ok(safe(compile(c,mode),base.split,v.split));
      }
    }
  });
}
test("all 24 browser cases have consistent metrics and certified search paths",()=>{
  const js=require("node:fs").readFileSync(__dirname+"/cases.js","utf8");
  const rows=JSON.parse(js.slice("const cases = ".length).trim().slice(0,-1));
  assert.equal(rows.length,24);
  for(const {c,mode,stats,path,control,tests} of rows) {
    const graph=compile(c,mode);
    assert.equal(stats.space,count(c.layers,c.speeds.length).toString());
    assert.ok(stats.visited<=1+8*c.speeds.length*(c.speeds.length-1));
    for(const entry of [...path,control]) {
      assert.ok(entry.mean<=path[0].mean*1.01);
      assert.ok(safe(graph,path[0].split,entry.split));
      assert.ok(Math.abs(simulate(c,mode,entry.split).ms-entry.nominal)<1e-7);
    }
    assert.ok(tests.every(v=>v.tail>=v.mean));
  }
});
