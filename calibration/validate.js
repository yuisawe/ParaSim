"use strict";
const fs = require("node:fs");
const path = require("node:path");
const {simulate,defaults,costs} = require("../sim");
const raw = require("./samples.json");
const median = xs => xs.slice().sort((a,b)=>a-b)[Math.floor(xs.length/2)];
function observed(s) {
  return raw.columns.map((_,i)=>median(raw.samples[s].map(row=>row[i])));
}
const profile = {
  gpu:raw.gpu, hidden:raw.hidden,
  points:raw.train.map(s=>[s,...observed(s)])
};
const lines=["tokens,metric,observed,predicted,absolute_pct_error"];
const constant = median(raw.train.map(s=>median(raw.samples[s].map(([x,y])=>(x+y)*raw.depth))));
const baseline = [];
const errors = [[],[],[],[]];
for (const tokens of raw.holdout) {
  if (raw.train.includes(tokens)) throw Error("Train/test overlap");
  const c = {...defaults,profile,hidden:raw.hidden,tokens,speeds:[1],layers:raw.depth,batches:1};
  const result = simulate(c,"1F1B",[raw.depth]);
  const [f,b,bytes] = observed(tokens);
  const actual = [f,b,bytes,median(raw.samples[tokens].map(([x,y])=>(x+y)*raw.depth))];
  baseline.push(100*Math.abs(constant-actual[3])/actual[3]);
  const estimates = [result.events[0].duration/raw.depth,result.events[1].duration/raw.depth,
    costs(c).saved*2**30,result.ms];
  [...raw.columns,"stack_sum_ms"].forEach((name,i)=>{
    const error = 100*Math.abs(actual[i]-estimates[i])/actual[i];
    errors[i].push(error);
    lines.push([tokens,name,actual[i].toFixed(6),estimates[i].toFixed(6),error.toFixed(3)].join(","));
  });
}
console.log("Constant stack median, MAPE (%)",constant,baseline.reduce((x,y)=>x+y,0)/baseline.length);
console.log(lines.join("\n"));
console.log("MAPE (%)",errors.map(a=>(a.reduce((x,y)=>x+y,0)/a.length).toFixed(2)));
fs.writeFileSync(path.join(__dirname,"validation.csv"),lines.join("\n")+"\n");
fs.writeFileSync(path.join(__dirname,"profile.json"),JSON.stringify(profile,null,2)+"\n");



const series = [...raw.train,...raw.holdout].sort((a,b)=>a-b).map(tokens=>{
  const values = raw.samples[tokens].map(([f,b])=>raw.depth*(f+b)).sort((a,b)=>a-b);
  const c = {...defaults,profile,hidden:raw.hidden,tokens,speeds:[1],layers:raw.depth,batches:1};
  const pred = simulate(c,"1F1B",[raw.depth]).ms;
  return {tokens,values,pred};
});
const max = Math.ceil(Math.max(...series.flatMap(d=>[...d.values,d.pred]))/5)*5;
const pc = x => (100*x/max).toFixed(3)+"%";
const rows = series.map(({tokens,values,pred})=>{
  const actual = median(values);
  const held = raw.holdout.includes(tokens);
  return `<tr><td>${tokens} <small>${held?"验证":"拟合"}</small></td>
    <td><div class="track">${values.map((v,i)=>`<i style="left:${pc(v)};top:${4+(i%5)*7}px" title="${v.toFixed(3)} ms"></i>`).join("")}
    <b style="left:${pc(actual)}"></b><em style="left:${pc(pred)}"></em></div></td>
    <td>${actual.toFixed(2)}</td><td>${pred.toFixed(2)}</td>
    <td>${held?(100*Math.abs(pred/actual-1)).toFixed(2)+"%":"—"}</td></tr>`;
}).join("");
fs.writeFileSync(path.join(__dirname,"report.html"),`<!doctype html><html lang="zh-CN">
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ParaSim · 单卡校准</title>
<style>
body{background:#eff2f4;color:#142c40;font:15px/1.7 "Microsoft YaHei UI",sans-serif;margin:5% auto;padding:0 4%;max-width:1040px}
a{color:#126759}h1{font-size:26px}section{overflow:auto;background:white;border:1px solid #dae1e6;border-radius:12px;padding:20px}
table{border-collapse:collapse;min-width:710px;width:100%}td,th{text-align:right;padding:12px 8px;border-bottom:1px solid #dae1e6;font:15px Consolas,monospace}
th,small{font:13px sans-serif;color:#567}td:first-child,th:first-child{text-align:left}
.track{position:relative;height:40px;background:#f2f6f9}td:nth-child(2){width:49%}
i,b,em{position:absolute;display:block}i{width:6px;height:6px;background:#5678;border-radius:50%}
b,em{top:0;height:100%;width:3px;background:#137f73}em{background:#cc7125;height:60%;top:20%}
</style>
<a href="../index.html">← ParaSim 流水线实验台</a>
<h1>RTX 4060 Laptop · 单卡校准</h1>
<p>四层因果 Transformer，FP16，隐藏维度 1024。每行展示 ${raw.samples[raw.train[0]].length} 次前向与反向总耗时。悬停灰点可查看单次采样。</p>
<section>
<table><thead><tr><th>序列长度</th><th>0 – ${max} ms　<span style="color:#137f73">实测中位数</span> / <span style="color:#b85b10">预测</span></th><th>实测 ms</th><th>预测 ms</th><th>绝对误差率</th></tr></thead>
<tbody>${rows}</tbody></table>
<p>留出验证的平均绝对百分比误差为 <strong>${(errors[3].reduce((a,b)=>a+b,0)/errors[3].length).toFixed(2)}%</strong>。对照方法始终预测拟合组总耗时中位数，误差为 ${(baseline.reduce((a,b)=>a+b,0)/baseline.length).toFixed(2)}%。</p>
</section>
<p>按序列长度分别线性插值前向和反向中位数，再求和。因此拟合点的预测也可能偏离逐次总耗时中位数。单卡测试不含优化器更新或多卡通信。</p>
<a href="samples.json">原始样本</a>　<a href="validation.csv">分项误差</a></html>\n`);
