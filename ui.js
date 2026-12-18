"use strict";
const el = id => document.getElementById(id);
const fmt = x => x.toFixed(2);
const pct = x => (100*x).toFixed(1)+"%";
let snapshot;

function render(c,r,method) {
  snapshot = JSON.stringify({config:c,method,result:r},null,2);
  el("title").textContent = r.mode+" · "+method+" / "+c.layers+" 层";
  el("stats").innerHTML = [
    ["模拟耗时",fmt(r.ms)+" ms"],["计算占比",pct(r.utilization)],
    ["单卡峰值",fmt(r.peak)+" GiB"],["吞吐量 · token/s",Math.round(c.tokens*c.batches*1000/r.ms).toLocaleString()]
  ].map(([label,value])=>'<div>'+label+'<b>'+value+'</b></div>').join("");
  el("chart").innerHTML = r.stages.map((s,i)=>{
    const bars = r.events.filter(e=>e.rank===i).map(e=>{
      const width = 100*e.duration/r.ms;
      const info = e.kind+" #"+(e.batch+1)+" · "+e.start.toFixed(4)+" – "+e.end.toFixed(4)+" ms";
      return '<span class="event '+e.kind+'" title="'+info+'" style="left:'+100*e.start/r.ms+'%;width:'+width+'%">'+
        (width>2.5 && e.kind.length===1 ? e.batch+1 : "")+'</span>';
    }).join("");
    return '<div class="row"><div>GPU '+i+'<small>'+r.split[i]+' 层 · '+pct(s.busy/r.ms)+'</small></div><div class="track">'+bars+'</div></div>';
  }).join("")+'<div class="row"><span>ms</span><div class="axis">'+
    Array.from({length:6},(_,i)=>'<span>'+fmt(i*r.ms/5)+'</span>').join("")+'</div></div>';
}

function run() {
  el("error").textContent = "";
  el("out").hidden = true;
  try {
    const {mode,method,...data} = Object.fromEntries(new FormData(el("controls")));
    const c = {...ParaSim.defaults};
    for (const [k,v] of Object.entries(data))
      c[k] = k==="speeds" ? v.trim().split(/[,，\s]+/).map(Number) : Number(v);
    if (c.speeds.length>8) throw Error("网页最多支持 8 个阶段");
    let selected;
    const rows = [];
    for (const schedule of ["1F1B","GPipe"]) {
      for (const [name,fn] of [["均分",ParaSim.equal],["动态规划",ParaSim.plan],["局部搜索",ParaSim.refine]]) {
        const a = fn(c,schedule);
        const r = a && ParaSim.simulate(c,schedule,a);
        const active = schedule===mode && name===method;
        if (active) selected=r;
        const cells = r ? [a.join(" / "),r.fits?fmt(r.ms):"超预算",pct(r.utilization),fmt(r.peak)] :
          ["无可行划分","—","—","—"];
        rows.push('<tr class="'+(active?"active":"")+'"><td>'+schedule+' · '+name+'</td><td>'+cells.join("</td><td>")+'</td></tr>');
      }
    }
    if (!selected) throw Error("该调度在显存预算内无可行划分，请尝试 1F1B 或增加显存。");
    if (!selected.fits) el("error").textContent="当前划分超出显存预算，仅展示理论时间轴。";
    el("rows").innerHTML = rows.join("");
    render(c,selected,method);
    el("out").hidden = false;
  } catch(e) { el("error").textContent=e.message; }
}
el("controls").onsubmit = e => { e.preventDefault(); run(); };
el("download").onclick = () => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([snapshot],{type:"application/json"}));
  link.download = "parasim.json";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
};
function chooseExperiment() {
  const scale=el("view").value==="scale";
  el("controls").hidden=scale;
  el("scale").hidden=!scale;
  document.querySelector(".layout").classList.toggle("expanded",scale);
  if (!scale) return run();
  const entry=cases.find(({c,mode,pred})=>c.speeds.length===+el("size").value &&
    c.batches===+el("micro").value && mode===el("schedule").value && pred===+el("source").value);
  const {c,mode,stats,tests,path,control}=entry;
  const names=["动态规划","无波动优化","尾部优化"];
  const picked=+el("trace").value;
  const simulations=[path[0],control,path.at(-1)].map(t=>ParaSim.simulate(c,mode,t.split));
  const row=(i,fields)=>'<tr class="'+(i===picked?"active":"")+'"><td>'+fields.join("</td><td>")+'</td></tr>';
  el("held").innerHTML=tests.map(({mean,tail},i)=>row(i,[names[i],fmt(mean),fmt(tail),
    i?pct(1-tail/tests[0].tail):"—"])).join("");
  el("summary").textContent="尾部优化访问了 "+stats.visited.toLocaleString()+" 个划分，完成 "+
    stats.scored.toLocaleString()+" 次完整评分。显存过滤前共有 "+BigInt(stats.space).toLocaleString()+
    " 种划分。隐藏维度 2048，每卡 24 GiB，单向带宽 25 GB/s。";
  el("rows").innerHTML=simulations.map((r,i)=>row(i,[names[i],r.split.join(" / "),fmt(r.ms),pct(r.utilization),fmt(r.peak)])).join("");
  render(c,simulations[picked],names[picked]);
  snapshot=JSON.stringify({...JSON.parse(snapshot),experiment:entry},null,2);
  el("out").hidden=false;
}
for(const select of document.querySelectorAll("#view,#scale select")) select.onchange=chooseExperiment;
if (location.hash==="#scale") el("view").value="scale";
chooseExperiment();
