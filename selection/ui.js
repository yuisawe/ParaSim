"use strict";
const el=id=>document.getElementById(id);
const fmt=v=>v.toFixed(2);
const pct=v=>fmt(v)+"%";
function render() {
  const subset=study.online.filter(r=>r.state===el("state").value);
  const r=subset.find(row=>["run","stages","mode","batches","pred"].every(k=>String(row[k])===el(k).value));
  const values=study.traces.find(t=>t.run===r.run).xs.map((x,i)=>{
    const active=r.state!=="original" && (i<21 ? r.state!=="late" : r.state!=="recovered");
    return active && (i+1)%4===0?2*x:x;
  });
  const anchor=values.slice(0,21).sort((a,b)=>a-b)[10];
  const xs=values.map(x=>x/anchor);
  const top=Math.max(1.25,...xs)*1.02,low=Math.min(0.85,...xs)*0.98;
  const y=v=>153-110*(v-low)/(top-low);
  const labels=["探测窗口",...r.choices.split("-").map(c=>c==="0"?"无波动优化":"尾部优化")];
  const parts=[];
  for(const v of [low,1,top]) parts.push('<text x="47" y="'+(y(v)+4)+'" text-anchor="end">'+fmt(v)+'×</text>');
  labels.forEach((label,i)=>{
    const start=56+i*220,color=i===0?"#667d8b":label==="尾部优化"?"#b85b10":"#137f73";
    parts.push('<rect x="'+start+'" width="216" y="5" height="157" rx="4" fill="'+color+'" opacity=".07"/>');
    parts.push('<text x="'+(start+108)+'" text-anchor="middle" fill="'+color+'" y="25">'+label+'</text>');
    parts.push('<path d="M'+start+' '+y(1)+'h216" stroke="#849199" stroke-dasharray="4 3"/>');
    const points=xs.slice(i*21,i*21+21).map((v,j)=>(start+8+10*j)+","+y(v));
    parts.push('<polyline points="'+points.join(" ")+'" stroke="'+color+'" stroke-width="2" fill="none"/>');
    parts.push('<text x="'+(start+108)+'" y="185" text-anchor="middle">'+(i*21+1)+' – '+(i*21+21)+'</text>');
  });
  document.querySelector("svg").innerHTML=parts.join("");
  el("notice").textContent=r.state==="original"?"直接使用 RTX 4060 Laptop 的相对计时波动。":"合成压力场景，在所选时段将每第 4 轮的计算耗时加倍。";
  el("rows").innerHTML=[["始终使用无波动优化",r.nominal],["始终使用尾部优化",r.tail],
    ["一次决策",r.fixed],["滚动决策 · 忽略迁移",r.online],["滚动决策 · 计入迁移",r.charged],["迁移前先估算收益 · 计入迁移",r.awareTime]]
    .map(([label,t])=>"<tr><td>"+label+"</td><td>"+fmt(t)+"</td><td>"+pct(100*(1-t/r.fixed))+"</td></tr>").join("");
  el("impact").textContent=r.changes?"本例切换 "+r.changes+" 次，每次迁移 "+r.moved+" 层，预计停顿 "+fmt(r.pause)+" ms。":"本例没有切换，滚动决策与一次决策相同。";
  const avg=k=>subset.reduce((v,x)=>v+x[k],0)/subset.length;
  el("impact").textContent+=" 先估算收益时，三个窗口依次为 "+r.aware.split("-").map(x=>x==="0"?"无波动优化":"尾部优化").join(" → ")+"。";
  el("overall").textContent="当前情景全部 72 条回放中，滚动策略相对一次决策的平均降幅为 "+pct(avg("gainFixed"))+"，计入迁移后为 "+pct(avg("netGain"))+"，切换前先估算收益则为 "+pct(avg("awareGain"))+"。负值表示耗时增加。";
}
document.querySelectorAll("select").forEach(e=>e.onchange=render);
render();
