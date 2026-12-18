"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {normalize,replay,rolling,scorer}=require("./policy");
const fs=require("node:fs");
const parse=(file,variable)=>JSON.parse(fs.readFileSync(__dirname+"/"+file,"utf8").trim().slice(("const "+variable+" = ").length,-1));
const cases=parse("../scale/cases.js","cases");
const {online,rows,stress}=parse("data.js","study");
const raw=require("../calibration/wide3.json").samples[512];
test("strict chronological split and stable anchor",()=>{
  const other=raw.map(([a,b],i)=>i<21?[a,b]:[a*2,b*2]);
  for (const entry of cases) {
    const a=replay(entry,raw),b=replay(entry,other);
    assert.equal(a.anchor,b.anchor);
    assert.equal(a.selected,b.selected);
    assert.equal(a.forecast,b.forecast);
    assert.ok(b.chosen>=a.chosen);
    assert.equal(rolling(entry,raw).choices[0],rolling(entry,other).choices[0]);
  }
  assert.throws(()=>normalize([[0,0]]));
  assert.throws(()=>replay(cases[0],raw.slice(1)));
});
test("rolling choices ignore current and future measurements",()=>{
  const changed=raw.map(([f,b],i)=>i<42?[f,b]:[3*f,3*b]);
  for (const entry of cases)
    for (const key of ["choices","aware"])
      assert.equal(rolling(entry,changed)[key].slice(0,3),rolling(entry,raw)[key].slice(0,3));
});
test("scoring matches reference event simulation",()=>{
  const {evaluate}=require("../risk/planner");
  const xs=[0.7,0.91,1,1.1,1.4,1.6];
  for(const entry of [cases[0],cases[9],cases[23]]) {
    const {c,mode,pred,control,path}=entry;
    const got=scorer(entry)(xs);
    [control,path.at(-1)].forEach(({split},k)=>{
      const score=c.speeds.reduce((s,_,i)=>s+evaluate(c,mode,i,xs,split).tail*
        (i===pred?0.75:0.25/(c.speeds.length-1)),0);
      assert.ok(Math.abs(score-got[k])<1e-8);
    });
  }
});
test("first decision and migration accounting across all scenarios",()=>{
  assert.equal(online.length,288);
  assert.equal(rows.length,72);
  assert.equal(stress.length,216);
  let changes=0;
  for(const a of online) {
    const b=(a.state==="original"?rows:stress).find(r=>(r.state||"original")===a.state &&
      ["run","mode","pred","batches","stages"].every(k=>r[k]===a[k]));
    assert.equal(a.fixed,b.chosen);
    assert.equal(a.aware[0],a.choices[0]);
    if (a.aware===a.choices) assert.equal(a.charged,a.awareTime);
    if (new Set(a.aware.split("-")).size===1) assert.equal(a.fixed,a.awareTime);
    assert.equal(a.choices[0],b.selected==="tail"?"1":"0");
    assert.ok(a.charged>=a.online-1e-8);
    if(!a.changes) assert.equal(a.charged,a.fixed);
    else {assert.ok(a.moved>0);changes++;}
  }
  assert.ok(changes>0);
});
