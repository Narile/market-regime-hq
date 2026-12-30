// A private export from the validated worker journal is the trust boundary.
// Validate linkage, authority, calendar, field types and path again in the reader.
// This reader never mutates the journal or infers an absent forecast/outcome.
import assert from "node:assert/strict";
import {assess,bit,isoDay,columns,models,probability} from "./metrics.mjs";
import {createHash} from "node:crypto";
import {overlapWindow7} from "../../worker/independence.mjs";
import {dimensions} from "./dimensions.mjs";
import {pathDetails,sessions} from "./paths.mjs";

export const first="2027-01-04";
const policy="hq-split-1";
const eastern=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"});
const iso=t=>typeof t==="string"&&Number.isFinite(Date.parse(t))&&new Date(t).toISOString()===t;
const dayAt=t=>eastern.format(new Date(t));
const raw=x=>typeof x==="string"&&/^(0|[1-9]\d*)(\.\d+)?$/.test(x)&&Number.isFinite(+x)&&+x>0;
const authority=b=>b.allocation_authority_pct===0&&b.alert_authority_pct===0&&b.confidence_change===0&&b.changes_the_share===false;
function indexEntries(records,asOf){
  const ids=new Map(),entries=new Map(),seen=new Set();
  const parsed=records.filter(r=>r.study===policy).map(r=>{
    assert(iso(r.stored_at),"bad persistence time");
    return {...r,body:typeof r.body==="string"?JSON.parse(r.body):r.body};
  }).filter(r=>r.stored_at<=asOf).sort((a,b)=>a.stored_at.localeCompare(b.stored_at));
  for(const r of parsed){
    const {body:b,day,event,revision,record_id}=r;
    assert(b.study===policy&&b.event===event&&isoDay(day)&&b.day===day&&authority(b),"invalid private envelope");
    assert(typeof record_id==="string"&&record_id.length&&!ids.has(record_id),"duplicate or missing record ID");
    const key=[day,event,revision].join("/");
    assert(!seen.has(key)&&typeof revision==="string"&&revision.length,"conflicting private record");
    if(!["REVISION","RECONSTRUCTION"].includes(event))assert.equal(revision,"first");
    ids.set(record_id,r);seen.add(key);
  }
  for(const r of parsed){
    const parent=ids.get(r.parent);
    if(r.parent!=null || r.event==="REVISION" || r.event==="RECONSTRUCTION"){
      assert(parent && parent!==r && parent.day===r.day && parent.stored_at<=r.stored_at,"invalid revision chain");
    }
    const slot=entries.get(r.day)??{};
    if (["ISSUE","GAP"].includes(r.event)) {
      assert(!slot.forecast,"competing forecast records");
      slot.forecast=r;
    }
    if(r.event==="CONFLICT")slot.conflict=true;
    if(r.event==="OUTCOME63")slot.label=r;
    if(r.event==="CLOSE" || r.event==="RECONSTRUCTION"){
      if(r.event==="CLOSE" && r.body.spy===null && r.body.status==="unavailable")continue;
      assert(!slot.price && raw(r.body.spy),"duplicate or invalid close");
      slot.price=r;
    }
    // An explicit reconstruction can fill an absent print only. A revision to
    // an existing CLOSE never changes that first print or any forecast.
    entries.set(r.day,slot);
  }
  return entries;
}

// Prospective seven-bit results never borrow observations from the replay.
// The existing archive statistics remain distinct from a current dated result.
export function datedWarnings88(tape){
  const fields=columns.slice(0,7),version="warnings-7-v2";
  function at(end){
    const slots=tape.slice(Math.max(0,end-756),end),last=slots.at(-1);
    const valid=r=>r.dimValid===true&&r.reason!=="disputed_record"&&fields.every(k=>bit(r[k]));
    const good=slots.filter(valid),summary=overlapWindow7(good.map(r=>fields.map(k=>r[k])),fields);
    const reason=slots.length<756?"incomplete_window":!valid(last)?"missing_current_close":
      good.length<719?"insufficient_coverage":summary.effective==null?"constant_or_invalid":null;
    const snapshot_id=createHash("sha256").update(JSON.stringify([version,fields,slots.map(r=>
      [r.date,r.originToken,valid(r)?fields.map(k=>r[k]):null])])).digest("hex");
    return {version,snapshot_id,fields,from:slots[0]?.date??null,through:last?.date??null,slots:slots.length,
      complete:good.length,required:719,gaps:slots.filter(r=>r.noObservation).length,
      rejected:slots.filter(r=>!r.noObservation&&!valid(r)).length,
      reason,effective:reason?null:summary.effective,largest:reason?[]:summary.largest};
  }
  const current=at(tape.length);
  let prior=null;
  if(current.reason)for(let i=tape.length-1;i>=756;i--){
    if(!tape[i-1].dimValid)continue;
    const x=at(i);
    if(!x.reason){prior=x;break;}
  }
  return {current,prior};
}

export function journal(records,schedule,through,asOf){
  const calendar=sessions(schedule),start=calendar.indexOf(first), end=calendar.indexOf(through);
  assert(start>=0&&end>=0&&iso(asOf)&&through<=dayAt(asOf),"invalid reporting window");
  const entries=indexEntries(records,asOf);
  const tape=[],prints=new Map();
  for(const [day,slot] of entries){
    if(!slot.price&&!slot.forecast&&!slot.label)continue;
    assert(calendar.includes(day),"non-session record");
    if(day<=through&&slot.price&&!slot.conflict)prints.set(day,+slot.price.body.spy);
  }
  for(let t=start;t<=end;t++){
    const i=t-start,date=calendar[t],due=calendar[t+63]??null,elapsed=!!due&&due<=through;
    const {forecast:f,label:l,conflict}=entries.get(date)??{};
    const b=f?.body,x=b?.row??{},p=b?.forecast??{};
    const row={date,due,i,elapsed,status:'invalid',y:null,reason:b?.reason??'no_frozen_record'};
    for(const k of columns)row[k]=bit(x[k])?x[k]:null;
    row.noObservation=!f;
    row.originToken=f?.record_id??null;
    // GAP may have all seven original bits when one research extra is missing.
    // Do not count a late or unproved gap row as a contemporaneous observation.
    const dated=f?.event==="ISSUE"||(f?.event==="GAP"&&dayAt(f.stored_at)===date&&
      Date.parse(f.stored_at)>=schedule[t][2]*1000&&
      (f.cutoff==null||iso(f.cutoff)&&f.stored_at<=f.cutoff)&&
      (b.cutoff==null||iso(b.availableAt)&&iso(b.cutoff)&&b.availableAt<=b.cutoff&&b.cutoff<=f.stored_at));
    row.dimValid=!!dated&&!conflict&&columns.slice(0,7).every(k=>bit(row[k]));
    row.stress=pathDetails(calendar,t,prints).stress;
    if(conflict){row.reason='disputed_record';tape.push(row);continue;}
    if(f?.event==="ISSUE"){
      assert(date===dayAt(f.stored_at) && due && b.due===due,"invalid issue date");
      assert(iso(f.cutoff)&&f.stored_at<=f.cutoff&&dayAt(f.cutoff)===date,"invalid issue cutoff");
      if(b.cutoff!=null)assert(iso(b.availableAt)&&iso(b.cutoff)&&iso(b.issued)&&b.availableAt<=b.cutoff&&b.cutoff<=b.issued&&b.issued<=f.stored_at,"invalid observation time");
      const close=schedule[t][2];
      assert(Number.isInteger(close)&&Date.parse(f.stored_at)>=close*1000,"issue before exchange close");
      assert(p.status==='eligible'&&columns.every(k=>bit(row[k]))&&models.every(k=>probability(p[k])),"incomplete issue");
      assert.equal(p.split,row.trend!==row.credit);
      for(const k of models)row[k]=p[k];
      row.status='eligible';
      row.reason=null;
    }else if(f?.event==="GAP"){
      row.status=p.status==="partial"?"partial":"invalid";
      row.reason=b?.reason??p.reason??"gap";
    }
    if(l && row.status==='eligible'){
      const {known,result}=l.body;
      assert(elapsed&&l.body.due===due&&isoDay(known)&&known>=due&&known<=dayAt(l.stored_at)&&bit(result?.event),"outcome date or label mismatch");
      const observed=new Map();
      for(const d of calendar.slice(t,t+64)){
        const slot=entries.get(d);
        const last=slot?.price;
        if(last && !slot.conflict && last.stored_at<=l.stored_at && dayAt(last.stored_at)<=known)observed.set(d,+last.body.spy);
      }
      const resolved=pathDetails(calendar,t,observed);
      if(!resolved.label)row.reason="incomplete_exported_price_path";
      else{
        assert(result.event===resolved.label.event&&result.drawdown===resolved.label.drawdown,"price path conflicts with issued label");
        row.y=result.event;row.known=known;
        row.hitDate=resolved.hitDate;
        row.hitIndex=resolved.hitDate?i+resolved.label.first:null;
      }
    }
    tape.push(row);
  }
  return {...assess(tape,"Prospective first issues and booked outcomes only. Historical replay assumes revised data, due-date availability and one-session rate fills. Live inputs require verified timestamps and documented common nonpublication."),
    dimensions:{...dimensions(tape),dated:datedWarnings88(tape)},reviewCutoff:asOf,expectedThrough:through,
    firstEligible:first,firstDue:calendar[start+63],firstIssue:tape.find(r=>r.status==="eligible")?.date??null,
    verifiedCloses:tape.filter(r=>prints.has(r.date)).length,
    note:"Below 756 prospective sessions the rolling dimensions have no complete window. Substitutions require their own complete archived columns."};
}
