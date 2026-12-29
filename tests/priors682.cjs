// Dated evidence can exist in one study even when an adjacent study is absent.
// Check the prior value feeding each transition against the previous dated series.
const fs=require("node:fs"),assert=require("node:assert/strict"),load=require("./archive682.cjs");
const t=require("../seed/time-machine.json"),g=require("../seed/context67.json");
const eq=(a,b)=>a===b||Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-8;
(async()=>{
 for(const build of ["before","after"]){
  const w=await load(build==="before"?process.env.E:process.cwd());
  const issues=[];
  let previous;
  for(const d of w.archive().dates){
   const {rows,item}=w.inspectDay(d,"base_me",previous);
   const i=t.dates.indexOf(d)-1;
   if(previous){
    const c=t.curve[i];
    for(const [k,ref] of [[9,c?c[0]/c[1]:null],[19,t.growth[i]?g.gold[i]:null]]){
     const r=rows[k],n=r.current;
     if(eq(r.then,ref))continue;
     const flip=k===9&&ref!=null&&n!=null&&(n>=1)!==(ref>=1);
     issues.push({date:d,name:r.name,priorStudy:ref,priorDisplay:r.then,current:n,flip,newStress:flip&&n>=1});
    }
   }
   previous=item;
  }
  w.close();
  fs.writeFileSync('.tmp/priors-'+build+'.json', JSON.stringify(issues,null,2));
  console.log(build,issues.length,"prior mismatches, curve",issues.filter(x=>x.name==="Volatility curve").length,"gold",issues.filter(x=>x.name==="Gold trend").length,"crossings",issues.filter(x=>x.flip).length,"up",issues.filter(x=>x.newStress).length);
  if(build==="after")assert.equal(issues.length,0);
 }
})()
