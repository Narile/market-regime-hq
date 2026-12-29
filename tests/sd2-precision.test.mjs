import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {severeAsset} from '../scripts/sd2-seed.mjs';

const {code,asset}=severeAsset();
const read=p=>readFileSync(p,'utf8'),sha=x=>createHash('sha256').update(x).digest('hex');
const sessions=JSON.parse(read('seed/sessions.json')),dates=sessions.map(s=>s[0]),start=dates.indexOf(asset.protocol.first);
const state={bits:[1,1,0,0,0,0,0],sectors:2,ratio:1,trend:-2,credit:-1,attention:2,move:1};
const holding={pct:100,day:dates[start-1]},band=asset.columns.indexOf('band');
const compile=(body,days)=>{
  const idx=new Map(days.map((d,i)=>[d,i]));
  return Function('sessions','dates','indexByDay','isME',body+';return {advance,point,label,vector,track,score}')(sessions,days,idx,
    d=>days[idx.get(d)+1]?.slice(0,7)!==d.slice(0,7));
};
const m=compile(code,dates);
const roundTrip=v=>JSON.parse(JSON.stringify(v));
const calculations=p=>m.vector(state,p.anchors.raw,{runs:[3,1]},{trend:3,credit:.5},holding);
function path(prices,total=prices){
  const tape=Array.from({length:251},(_,i)=>({day:dates[start-251+i],spy:80,adjusted:80}));
  tape.at(-1).anchors={full:{high:80}};
  return prices.map((price,i)=>{
    const a=i?total[i-1]:80,b=total[i];
    const pair=a&&b?{ratio:b/a,adjusted:[a,b]}:null;
    const p=roundTrip(m.point(dates[start+i],price,pair,tape.at(-1),tape));
    tape.push(p);tape.shift();return p;
  });
}

test('SD-2 exact first hits, price notices, exclusions, bands, labels and partial rebounds on all three price references',()=>{
  assert.ok(start>=251&&dates[start+253]&&band>=0);
  let cases=0;
  for(const [q,cents] of [[5,51280],[10,51230],[15,51280],[20,64010]]){
    // Independent integer oracle. Second set includes non-cent peaks and
    // differences of 1e-12, deliberately inside the old depth epsilon.
    for(const [high,scale] of [[cents,100],[cents*1e10+123456700,1e12]]){
      const threshold=Number(BigInt(high)*BigInt(100-q)/100n);
      assert.ok(Number.isSafeInteger(threshold)&&Number.isSafeInteger(high));
      for(const offset of [-1,0,1]){
        const low=threshold+offset,hit=t=>BigInt(low)*100n<=BigInt(high)*BigInt(100-t);
        const h=q===20?126:63,target=h===126?20:15;
        const points=path([high/scale,low/scale,...Array(h+1).fill(high/scale-.1)]);
        const [peak,p,bounce]=points,f=calculations(p);
        const previous=m.track(peak.day,peak,calculations(peak),state,holding,null,true);
        const t=m.track(p.day,p,f,state,holding,{tracks:previous},true);
        const back=m.track(bounce.day,bounce,calculations(bounce),state,holding,{tracks:t},true);
        assert.equal(f.x[band],[5,10,15,20].filter(hit).length);
        assert.equal(t.eligible,!hit(10));
        assert.equal(back.eligible,!hit(10),'partial bounce cannot restore early-warning eligibility');
        assert.equal(t.warning.price.active,+hit(5));
        assert.equal(t.warning.price.first,hit(5)&&!hit(10)?p.day:null);
        assert.equal(back.warning.price.active,0);
        assert.equal(back.warning.price.first,t.warning.price.first);
        const result=m.label(points.slice(0,h+1),h),after=m.label(points.slice(2),h);
        assert.equal(result.y,+hit(target));
        if(offset===0){
          assert.equal(result.additional_loss_pct,q);
          assert.equal(result.rolling_depth_pct,q);
        }
        for(const k of ['raw','full','adjusted']){
          const a=p.anchors[k];
          assert.equal(a.band,f.x[band]);
          for(const loss of [5,10,15,20])assert.equal(a.first[loss]??null,hit(loss)?p.day:null);
          assert.deepEqual(bounce.anchors[k].first,a.first);
          for(const loss of [15,20]){
            if(hit(loss))assert.equal(a.remaining_loss_pct[loss],null);
            else assert.ok(a.remaining_loss_pct[loss]>0);
          }
          assert.equal(result.answers[k].state,hit(target)?'FIRST_BREACH':'NO_BREACH');
          assert.equal(after.answers[k].state,hit(target)?'ALREADY_BREACHED':'NO_BREACH');
        }
        const modelRows=m.score(asset,null,calculations(bounce).x,bounce.anchors.raw,null).filter(r=>r.h===h);
        assert.equal(modelRows.length,11);
        assert.ok(modelRows.every(r=>r.reason===(hit(target)?'ALREADY_BREACHED':'NO_MATURE_FIT')));
        cases++;
      }
    }
  }
  assert.equal(cases,24);
});

test('SD-2 adjusted-only equality through non-terminating index ratio, restart, equal high and competing reset',()=>{
  const tape=Array.from({length:251},()=>({spy:80,adjusted:80}));
  let prior={spy:80,adjusted:80,anchors:{full:{high:80}}};
  const prints=[640.10,589.750003,512.08,580.09,640.10,512.08,...Array(126).fill(530)];
  const ps=prints.map((b,i)=>{
    const a=i?prints[i-1]:61.73;
    const pair={ratio:b/a,adjusted:[a,b]};
    prior=roundTrip(m.point(dates[start+i],i===0?100:99,pair,prior,tape));
    tape.push(prior);tape.shift();return prior;
  });
  assert.equal(ps[2].anchors.raw.band,0);
  assert.equal(ps[2].anchors.adjusted.first[20],ps[2].day);
  assert.equal(ps[3].anchors.adjusted.first[20],ps[2].day);
  assert.equal(ps[4].anchors.adjusted.replaced.regained,true);
  assert.deepEqual(ps[4].anchors.adjusted.first,{});
  assert.equal(ps[5].anchors.adjusted.first[20],ps[5].day);
  assert.equal(m.label(ps.slice(0,127),126).answers.adjusted.state,'FIRST_BREACH');
  assert.equal(m.label(ps.slice(3,130),126).answers.adjusted.state,'ALREADY_BREACHED');
  const tied=path([640.10,580,640.10,512.08,...Array(123).fill(525)]);
  for(const answer of Object.values(m.label(tied,126).answers))assert.equal(answer.state,'COMPETING_RESET');
  assert.equal(tied[3].anchors.raw.first[20],tied[3].day);
});

test('SD-2 rolling replacement differs from full recovery. Gaps cannot bridge an adjusted return',()=>{
  const falling=path([100,...Array.from({length:252},(_,i)=>80-i*.01),90,100]);
  for(const k of ['raw','adjusted']){
    assert.equal(falling[252].anchors[k].high,100);
    assert.equal(falling[253].anchors[k].replaced.regained,false);
    assert.deepEqual(falling[253].anchors[k].first,{});
  }
  assert.equal(falling[253].anchors.full.first[20],falling[1].day);
  assert.deepEqual(falling[254].anchors.full.first,{});
  const gap=path([100,...Array(63).fill(80)],[100,null,...Array(62).fill(80)]);
  assert.equal(gap[2].anchors.adjusted,null);
  const result=m.label(gap,63);
  assert.equal(result.answers.adjusted.state,'UNAVAILABLE');
  assert.equal(result.answers.raw.state,'FIRST_BREACH');
});

// Always replay every historical origin against the immutable labels. A separate
// dated archive comparison can also be run with SD1_DAILY_DIR pointing at the
// original SD-1 warnings/results folder (historical labels, never live input).
const archives={
  raw:['price_252','978a224cc23f0c81ea4c45466913f1be22742296d9826cba2e1d4328797903db'],
  full:['price_full','c70a4a6eb01c15043efe2c598b41d5f7f0fde7e3d54b3918e3bf5ff434673577'],
  adjusted:['adjusted_252','968ad4ecf2c24759faf26493a98157e32bca1da818604468d90f6db7a78460f0']
};
const stateNames={FIRST_BREACH:'HIT',ALREADY_BREACHED:'ALREADY_CROSSED',COMPETING_RESET:'RESET_FIRST',NO_BREACH:'NO_HIT'};
function archiveRows(key){
  if(!process.env.SD1_DAILY_DIR)return null;
  const [name,checksum]=archives[key],buf=readFileSync(process.env.SD1_DAILY_DIR+'/daily_'+name+'.csv.gz');
  assert.equal(sha(buf),checksum);
  const rows=gunzipSync(buf).toString().trim().split(/\r?\n/).slice(1).map(r=>r.split(','));
  assert.equal(rows.length,4897);
  return rows;
}
function rebuild(model,tape){
  let raw=null,adjusted=null,full=null;
  const window=[],tr=[];
  return tape.map(([day,s,a])=>{
    const spy=+s;
    raw=model.advance(day,spy,raw,window);
    full=model.advance(day,spy,full??{high:0},[],true);
    adjusted=model.advance(day,+a,adjusted,tr);
    if(window.length===251){window.shift();tr.shift();}
    window.push(spy);tr.push(+a);
    return {day,spy,anchors:{raw,full,adjusted}};
  });
}

test('SD-2 reconciliation: frozen daily tape, SD-1 implementation, 4,897 dates and both target horizons',()=>{
  const seedText=read('evidence/severe/seed.json'),frozen=read('worker/severe/model.js'),prices=read('evidence/six/prices.csv');
  assert.equal(sha(seedText),'88e58ab6de603f37891230f9eb696455b3ed9ae64d91206e9c9ff0f3ac1d13b8');
  assert.equal(sha(frozen),'d5f51e13a6e3eb4acbb9de290af42a2aabe3ed363869994d86962a772ea88d64');
  assert.equal(sha(prices),'7b5f8a08d154b90ba32b24cf4a90848e0acfdd3b6c32f55bae38fa194fc857c0');
  const {rows}=JSON.parse(seedText),tape=prices.trim().split(/\r?\n/).slice(1).map(r=>r.split(','));
  // Confirm no source decimals on this archive are lost by JSON representation.
  for(const [,s,a] of tape)for(const text of [s,a])assert.equal(String(+text),text.replace(/\.0+$/,''));
  const days=tape.map(r=>r[0]),startDay=days.indexOf(rows[0][0]);
  assert.equal(rows.length,4897);
  assert.equal(days.length-startDay,rows.length);
  const old=compile(frozen,days),next=compile(code,days),before=rebuild(old,tape),after=rebuild(next,tape);
  const keys=Object.keys(archives),daily=Object.fromEntries(keys.map(k=>[k,archiveRows(k)]));
  const changes=[],counts=Object.fromEntries(keys.map(k=>[k,{63:{},126:{}}]));
  function check(date,field,actual,expected){
    if(actual!==expected)changes.push({date,field,actual,expected});
  }
  for(const [j,[date,x,y126,y63]] of rows.entries()){
    const i=startDay+j;
    assert.equal(date,days[i]);
    const a=after[i].anchors.raw,prior=before[i].anchors.raw;
    check(date,'seed.band',a.band,x[band]);
    check(date,'old.band',a.band,old.vector(state,prior,null,null,holding).x[band]);
    for(const k of keys){
      const now=after[i].anchors[k],then=before[i].anchors[k],d=daily[k]?.[j];
      check(date,k+'.anchor',now.anchor,then.anchor);
      if(d){
        check(date,k+'.file.date',date,d[1]);
        check(date,k+'.file.anchor',now.anchor,d[2]);
        check(date,k+'.file.eligible',!now.first[10],d[6]==='True');
      }
      for(const [q,col] of [[5,7],[10,8],[15,9],[20,13]]){
        check(date,k+'.first.'+q,now.first[q],then.first[q]);
        if(d)check(date,k+'.file.first.'+q,now.first[q]??'',d[col]);
      }
    }
    for(const [h,y,col] of [[63,y63,11],[126,y126,15]]){
      const mature=i+h<days.length;
      const b=mature?old.label(before.slice(i,i+h+1),h):null;
      const c=mature?next.label(after.slice(i,i+h+1),h):null;
      check(date,'seed.y'+h,c?.y??null,y);
      for(const k of keys){
        const state=c?.answers[k].state;
        check(date,k+'.state.'+h,state,b?.answers[k].state);
        check(date,k+'.date.'+h,c?.answers[k].date,b?.answers[k].date);
        const answer=mature?stateNames[state]:'CENSORED',totals=counts[k][h];
        totals[answer]=(totals[answer]??0)+1;
        if(daily[k])check(date,k+'.file.state.'+h,answer,daily[k][j][col]);
      }
    }
  }
  console.log(JSON.stringify({source:'SD-1',seed:sha(seedText),start:rows[0][0],end:rows.at(-1)[0],
    prices:tape.length,origins:rows.length,seedLabels:rows.length*2,references:counts,
    archivedGzipChecked:!!daily.raw,differences:changes.length,firstDifferences:changes.slice(0,5)}));
  assert.equal(changes.length,0);
});
