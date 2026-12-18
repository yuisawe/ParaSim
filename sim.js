"use strict";

// Times in ms. Each stage owns one compute stream and two independent
// outgoing links. A transfer reserves its direction in microbatch order.
const ParaSim = (() => {
  const defaults = {
    speeds: [40, 20, 30, 10], layers: 24, batches: 8, tokens: 512,
    hidden: 1024, bandwidth: 25, latency: 5, memory: 8
  };

  function validate(c) {
    if (!Array.isArray(c.speeds) || !c.speeds.length || c.speeds.length > 16 ||
        !c.speeds.every(x => Number.isFinite(x) && x > 0 && x <= 1e5))
      throw Error("请填写 1–16 个正数算力值");
    for (const k of ["layers", "batches", "tokens", "hidden", "bandwidth", "memory", "latency"])
      if (!Number.isFinite(c[k]) || c[k] < 0 || c[k] > 1e6 ||
          (k !== "latency" && c[k] === 0)) throw Error("参数超出范围 " + k);
    for (const k of ["layers", "batches", "tokens", "hidden"])
      if (!Number.isInteger(c[k])) throw Error(k + " 必须是整数");
    if (c.layers < c.speeds.length || c.layers > 256 || c.batches > 256)
      throw Error("层数须介于 GPU 数和 256 之间，微批数最多 256");
  }

  function order(mode, p, rank, m) {
    const warmup = mode === "GPipe" ? m : Math.min(m, p - rank - 1);
    const ops = [];
    for (let i = 0; i < warmup; i++) ops.push(["F", i]);
    for (let i = warmup; i < m; i++) ops.push(["F", i], ["B", i - warmup]);
    for (let i = m - warmup; i < m; i++) ops.push(["B", i]);
    return ops;
  }

  function costs(c) {
    const h = c.hidden, s = c.tokens;
    return {
      forward: c.speeds.map(t => (24*s*h*h + 4*s*s*h) / (t*1e9)),
      transfer: c.latency/1000 + 2*s*h/(c.bandwidth*1e6),
      state: 12*h*h*16 / 2**30,
      saved: 16*s*h / 2**30
    };
  }

  function simulate(c, mode, split) {
    validate(c);
    const p = c.speeds.length, m = c.batches;
    if (!["GPipe","1F1B"].includes(mode) || !Array.isArray(split) ||
        split.length !== p || !split.every(n => Number.isInteger(n) && n > 0) ||
        split.reduce((a,b) => a+b, 0) !== c.layers) throw Error("调度方式或层划分无效");
    const k = costs(c);
    const events = [], ready = [];
    function task(rank, kind, batch, duration, ...deps) {
      const e = {id:events.length, rank, kind, batch, duration, start:0,
                 deps:deps.filter(Boolean).map(x => x.id), next:[]};
      events.push(e);
      return e;
    }
    const stages = split.map((n, r) => {
      let prev, live = 0, peak = 0;
      const ops = {F:[], B:[]};
      for (const [kind, b] of order(mode,p,r,m)) {
        const forward = kind === "F";
        live += forward ? 1 : -1;
        peak = Math.max(peak, live);
        prev = task(r,kind,b,k.forward[r]*n*(forward ? 1 : 2),prev,
                    forward ? null : ops.F[b]);
        ops[kind][b] = prev;
      }
      return {ops, peak, gib:n*(k.state + peak*k.saved), busy:3*m*n*k.forward[r]};
    });
    for (let r = 0; r < p; r++) {
      for (const kind of ["F","B"]) {
        const dest = r + (kind === "F" ? 1 : -1);
        if (!stages[dest]) continue;
        let link;
        for (let b = 0; b < m; b++) {
          link = task(r,"send"+kind,b,k.transfer,stages[r].ops[kind][b],link);
          stages[dest].ops[kind][b].deps.push(link.id);
        }
      }
    }
    // Longest path in the resource-ordered event DAG.
    for (const e of events) {
      e.pending = e.deps.length;
      for (const i of e.deps) events[i].next.push(e);
      if (!e.pending) ready.push(e);
    }
    let ms = 0;
    for (const e of ready) {
      e.end = e.start + e.duration;
      ms = Math.max(ms,e.end);
      for (const child of e.next) {
        child.start = Math.max(child.start,e.end);
        if (!--child.pending) ready.push(child);
      }
      delete e.next;
      delete e.pending;
    }
    if (ready.length !== events.length) throw Error("Cyclic schedule");
    const peak = Math.max(...stages.map(s => s.gib));
    return {mode,split,events,ms,peak,fits:peak <= c.memory,
            utilization:stages.reduce((v,s)=>v+s.busy,0)/(ms*p),
            stages:stages.map(({peak,gib,busy}) => ({peak,gib,busy}))};
  }

  // Minimize the slowest stage's compute time, subject to memory limits.
  function plan(c, mode) {
    if (!["GPipe","1F1B"].includes(mode)) throw Error("Invalid schedule");
    validate(c);
    const k = costs(c), p = c.speeds.length;
    let dp = [{score:0,split:[]}];
    for (let r = 0; r < p; r++) {
      const live = mode === "GPipe" ? c.batches : Math.min(c.batches,p-r);
      const next = [];
      dp.forEach(({score,split},used) => {
        for (let n = 1; n <= c.layers-used-(p-r-1); n++) {
          if (n*(k.state+live*k.saved) > c.memory) break;
          const value = Math.max(score,n*k.forward[r]);
          if (!next[used+n] || value < next[used+n].score)
            next[used+n] = {score:value, split:[...split,n]};
        }
      });
      dp = next;
    }
    return dp[c.layers]?.split ?? null;
  }

  function equal(c) {
    validate(c);
    const p = c.speeds.length;
    return c.speeds.map((_,r) => Math.floor(c.layers/p) + Number(r<c.layers%p));
  }
  // A move shifts one layer from one stage to another, preserving contiguity
  // by re-numbering all affected boundaries. Evaluate actual DAG makespan.
  function refine(c,mode) {
    const seed = plan(c,mode);
    if (!seed) return null;
    let best = simulate(c,mode,seed);
    const p = seed.length;
    for (let step=0; step<8; step++) {
      const base = best;
      for (let i=0; i<p; i++) for (let j=0; j<p; j++) {
        if (i===j || base.split[i]===1) continue;
        const a = base.split.slice();
        a[i]--;
        a[j]++;
        const candidate = simulate(c,mode,a);
        if (candidate.fits && candidate.ms < best.ms-1e-9) best = candidate;
      }
      if (best===base) break;
    }
    return best.split;
  }
  return {defaults,simulate,plan,refine,equal,costs};
})();
if (typeof module !== "undefined") module.exports = ParaSim;
