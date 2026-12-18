"use strict";
const el=id=>document.getElementById(id);
for (const key of ["actual","pred"]) {
  for (let i=0;i<4;i++) el(key).add(new Option("GPU "+i,i));
  el(key).value="2";
}
const labels=["均值基线","位置加权","均值约束","双重约束"];
const colors=["#657584","#bb6220","#4b61ba","#00826d"];
const percent=v=>(v>0?"+":"")+v.toFixed(2)+"%";
let cached;
function calculate() {
  const item=choices.find(r=>["mode","batches","bandwidth","pred"].every(k=>String(r[k])===el(k).value));
  const actual=+el("actual").value;
  if (cached?.item===item && cached.actual===actual) return cached;
  const {mode,batches,bandwidth,splits}=item;
  function measure(factor) {
    const speeds=ParaSim.defaults.speeds.map((v,i)=>i===actual?v/factor:v);
    const c={...ParaSim.defaults,batches,bandwidth,speeds};
    const ms=splits.map(s=>ParaSim.simulate(c,mode,s).ms);
    return {ms,pct:ms.map(v=>100*(v/ms[0]-1))};
  }
  const points=Array.from({length:251},(_,i)=>measure((50+i)/100));
  cached={item,actual,points};
  return cached;
}
function render() {
  const {item,points}=calculate();
  const v=+el("x").value;
  el("factor").textContent=(v/100).toFixed(2)+"×";
  const {ms,pct}=points[v-50];
  const values=points.flatMap(p=>p.pct);
  const lo=Math.floor(Math.min(-5,...values)/5)*5, hi=Math.ceil(Math.max(10,...values)/5)*5;
  const x=i=>62+i*850/250, y=n=>218-(n-lo)*196/(hi-lo);
  const parts=[];
  for (let i=0;i<=4;i++) {
    const t=lo+(hi-lo)*i/4;
    parts.push('<path d="M62 '+y(t)+'h850" stroke="#dce4ec"/><text x="54" y="'+(y(t)+4)+'" text-anchor="end">'+(+t.toFixed(1))+'%</text>');
  }
  for (let i=0;i<=250;i+=50)
    parts.push('<text x="'+x(i)+'" y="244" text-anchor="middle">'+((50+i)/100).toFixed(1)+'×</text>');
  parts.push('<path d="M62 '+y(5)+'h850" stroke="#ca4040" stroke-dasharray="5 4"/>');
  parts.push('<path d="M'+x(v-50)+' 16v205" stroke="#627385" stroke-dasharray="3 3"/>');
  colors.forEach((color,j)=>{
    const path=points.map((p,i)=>x(i)+","+y(p.pct[j])).join(" ");
    parts.push('<polyline stroke="'+color+'" stroke-width="2.5" fill="none" points="'+path+'"/>');
    parts.push('<circle r="4" fill="'+color+'" cx="'+x(v-50)+'" cy="'+y(pct[j])+'"/>');
  });
  document.querySelector("svg").innerHTML=parts.join("");
  el("rows").innerHTML=labels.map((name,i)=>'<tr><td><i style="background:'+colors[i]+'"></i>'+name+
    '</td><td>'+item.splits[i].join(" / ")+'</td><td>'+ms[i].toFixed(2)+'</td><td>'+percent(pct[i])+'</td></tr>').join("");
  const same=item.splits[0].join()===item.splits[3].join();
  el("verdict").textContent=same?"双重约束保留了基线划分。":
    "双重约束调整了层数，当前模拟耗时相对基线变化 "+percent(pct[3])+"。";
}
document.querySelectorAll("select,input").forEach(e=>e.oninput=render);
render();
