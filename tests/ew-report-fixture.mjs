// Isolated packet and rendered-page fixtures. All dates and writes are local.
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {sessions,setup} from './helpers.mjs';
import worker from '../dist/server/index.js';
const read=p=>readFileSync(p,'utf8');
const src=read('dist/server/index.js').split('export default {')[0].replace('return {trained,dispatch,report','return {seed,registered,studyCoverage,trained,dispatch,report');
export const {w,ports}=Function(src+';return {w:earlyWarning,ports:ewPorts}')();
export const first=sessions.findIndex(s=>s[0]==='2026-12-31'),bench='ew_bench_lights_sma200_vix';
export const day=i=>sessions[i][0],at=i=>sessions[i][2]+21400,stamp=n=>new Date(n*1000).toISOString();
const view=Function('esc','lastBoard',read('app/parts.js')+'\n'+read('app/early-warning.js')+';return earlyWarningView;')(String,null);
export const render=x=>JSDOM.fragment(view.render(x));
export function harness(t){
  const h=setup(),db=h.db;
  for(const schema of ['0027_severe','0028_sd2','0037_early_warning'])db.exec(read('drizzle/'+schema+'.sql'));
  h.env.HQ_SD_JOB='only-tests';h.env.HQ_SD2_JOB='only-sd2-tests';h.i=first;
  h.clock=()=>at(h.i);
  db.function('strftime',(fmt,now)=>stamp(h.clock()));
  t.mock.method(Date,'now',()=>h.clock()*1000);
  t.after(()=>db.close());
  h.get=async()=>worker.fetch(h.req('/api/research/early-warning'),h.env,h.ctx);
  h.read=async()=>await (await h.get()).json();
  return h;
}
export function facts(i,trigger=false){
  const date=day(i),spy=trigger?95:100;
  const bars=sessions.slice(i-252,i+1).map(([d],j)=>[d,j===252?spy:100]);
  const d={day:date,spy,spot_vix:20,vix:{value:20,obs_date:date,cboe:20,yahoo:20},
    macro:{stale:false,dgs10:{value:4,obs_date:date},threefytp10:{value:.5,obs_date:day(i-6)}},
    fast:w.clusterEW(20,17,1),prices:{corr:.15},anchor:w.anchorEW(bars)};
  const info={verified:true,core:{share:100,credit:'GREEN',trend:'GREEN',dist:4,spread:.6},
    checked:{source:{day:date}},holding:{day:'2026-11-30',pct:100}};
  return {d,info};
}
export async function packet(id,i,{shadow=id==='sd-2',trigger=false}={}){
  const {d,info}=facts(i,trigger);
  const go=id===bench&&d.anchor.trigger;
  const estimates=w.escalationEW(w.seed.training,100,[1,1,4,20,5,.6],go,500,go?await w.trained(100):null);
  const issue=id===bench?null:{reason:null,n:22,price_status:'VERIFIED',point:{day:d.day,spy:d.spy,
    anchors:{raw:{anchor:d.anchor.high,high:d.anchor.peak,first:{},depth:trigger?5:0,underwater:trigger?1:0}}},
    forecasts:Array.from({length:22},()=>({probability:.1,reason:null}))};
  return w.packet(id,d,info,issue,shadow,estimates,false);
}
