"use strict";
// Regenerate in a disposable copy so a local benchmark never overwrites edits.
const fs=require("node:fs");
const path=require("node:path");
const os=require("node:os");
const {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"parasim-check-"));
const read=file=>fs.readFileSync(file,"utf8").replaceAll("\r\n","\n");
const jobs=[
  ["experiment.js","results.csv"],
  ["sweep.js","sweep.csv"],
  ["calibration/validate.js","validation.csv","profile.json","report.html"],
  ["calibration/repeat.js"],
  ["calibration/repeat.js --confirm"],
  ["risk/run.js","scores.csv"],
  ["risk/check.js","sensitivity.csv"],
  ["risk/location.js","location.csv","data.js"],
  ["adaptive/run.js","results.csv","choices.js"],
  ["scale/bench.js","results.csv","cases.js"],
  ["selection/run.js","results.csv","stress.csv","sensitivity.csv","online.csv","data.js"]
];
try {
  for(const folder of [".","calibration","risk","adaptive","scale","selection"]){
    fs.mkdirSync(path.join(dir,folder),{recursive:true});
    for(const entry of fs.readdirSync(path.join(root,folder),{withFileTypes:true})){
      if(entry.isFile() && /\.(js|json)$/.test(entry.name) &&
          !/^(data|cases|choices)\.js$|^profile\.json$/.test(entry.name)){
        const file=path.join(folder,entry.name);
        fs.copyFileSync(path.join(root,file),path.join(dir,file));
      }
    }
  }
  let checks=0;
  for(const [command,...files] of jobs){
    const [script,...args]=command.split(" ");
    const out=execFileSync(process.execPath,[script,...args],{cwd:dir,encoding:"utf8"});
    if(script==="experiment.js") fs.writeFileSync(path.join(dir,"results.csv"),out);
    for(const name of files){
      const file=path.join(path.dirname(script),name);
      if(read(path.join(dir,file))!==read(path.join(root,file)))
        throw Error("Reproduction mismatch in "+file);
      checks++;
    }
    console.log("OK",command);
  }
  console.log(checks+" generated files matched.");
} finally {
  fs.rmSync(dir,{recursive:true,force:true});
}
