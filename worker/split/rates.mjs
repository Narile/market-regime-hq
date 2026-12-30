// Offline calculation reference only. One ordered, complete NYSE sessions array
// ending at t. The caller verifies the calendar, trusted cutoff, source identities,
// vintages, quality, and any noPublication markers against the official calendars.
// Select one as-of vintage per series and observation day BEFORE passing rows.
// rows = [{day, DFII10: print, T10YIE: print, DGS10: print, DFF: print,
//          noPublication?: ['DFII10', 'T10YIE', 'DGS10']}]. Supply endpoints and
// every weekday through t−2 back to five eligible pairs, even on NYSE holidays.
// print = {series, day, value, accepted:true, receivedAt, publishedAt?, vintage}.
// Dates YYYY-MM-DD. Times UTC ISO Z. Yields in percentage points at source precision
// (up to eight decimal places). Persist the original vintages with the result.
const dayOK = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) &&
  Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10) === d
const timeOK = s => typeof s === 'string' && dayOK(s.slice(0,10)) &&
  /^.{10}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?Z$/.test(s)
const absent = reason => ({state:'Unavailable', reason, allocation_authority_pct:0})
const observed = (state,data) => ({state, ...data, allocation_authority_pct:0})
function value(row, series, cutoff, strict) {
  const p = row?.[series]
  if (p?.series !== series || p.day !== row.day || p.accepted !== true ||
      typeof p.vintage !== 'string' || !p.vintage.trim() || !timeOK(p.receivedAt) ||
      Date.parse(p.receivedAt) > Date.parse(cutoff) || p.receivedAt.slice(0,10) < row.day ||
      (p.publishedAt != null && (!timeOK(p.publishedAt) ||
       Date.parse(p.publishedAt) > Date.parse(p.receivedAt) || p.publishedAt.slice(0,10)<row.day))) return null
  // Registered closes keep their inclusive clock. Current decision-time
  // reads additionally require genuine release and validation evidence.
  if (strict) {
    const available=p.availableAt??p.publishedAt;
    if (!timeOK(available) || !timeOK(p.validatedAt) || available.slice(0,10)<row.day ||
        Date.parse(available)>Date.parse(p.receivedAt) || Date.parse(p.receivedAt)>Date.parse(p.validatedAt) ||
        Date.parse(p.validatedAt)>=Date.parse(cutoff) || p.disputed===true) return null;
  }
  if (!Number.isFinite(p.value) && typeof p.value !== 'string') return null
  const s = String(p.value)
  if (!/^[+-]?\d+(?:\.\d{1,8})?$/.test(s)) return null
  const [a,b=''] = s.split('.')
  const n = Number(a+b.padEnd(8,'0'))
  return Number.isSafeInteger(n) ? BigInt(n) : null
}

export function rates({sessions,cutoff,rows,preview=false,strict=false}) {
  const finish = (tightening,curve) => ({tightening,curve,curve_bps:curve.bps ?? null})
  if (!Array.isArray(sessions) || !sessions.length || !timeOK(cutoff) ||
      !sessions.every((d,i)=>dayOK(d) && (!i || sessions[i-1]<d)) ||
      sessions.at(-1)>cutoff.slice(0,10) || !Array.isArray(rows)) {
    return finish(absent('calendar_or_cutoff'),absent('calendar_or_cutoff'))
  }
  const byDay = new Map()
  for (const row of rows) {
    if (!dayOK(row?.day)) return finish(absent('invalid_day'),absent('invalid_day'))
    byDay.set(row.day, byDay.has(row.day) ? null : row)
  }
  const closed = (row,key) => Array.isArray(row?.noPublication) && row.noPublication.includes(key)
  function endpoint(offset) {
    for (let step=0;step<=1;step++) {
      const day=sessions.at(-1-offset-step), row=byDay.get(day)
      if (!row) return null
      if (closed(row,'DFII10') || closed(row,'T10YIE')) {
        if (closed(row,'DFII10') && closed(row,'T10YIE') &&
            row.DFII10==null && row.T10YIE==null) continue
        return null
      }
      const real=value(row,'DFII10',cutoff,strict), be=value(row,'T10YIE',cutoff,strict)
      return real==null || be==null ? null : {day,real,be}
    }
    return null
  }
  function tightening() {
    const now=endpoint(1), base=endpoint(64)
    if (!now || !base) return absent('missing_or_unmatched_yield_pair')
    const real=now.real-base.real, be=now.be-base.be
    return observed(real>15000000n && be< -10000000n ? 'Tightening':'Clear',{
      real_bps:Number(real)/1e6, breakeven_bps:Number(be)/1e6,
      real_date:now.day,breakeven_date:now.day,real_base:base.day,breakeven_base:base.day
    })
  }
  function curve() {
    // Keep the clock on the actual observation date t. The approach display
    // for a possible next-session crossing may use matched data through t-1.
    // The sealed crossing continues to require t-2 or earlier observations.
    const limit=sessions.at(preview===true ? -2 : -3)
    if (!limit) return absent('calendar_too_short')
    const days=[]
    let sum=0n
    for (let i=0;days.length<5;i++) {
      const date=new Date(Date.parse(limit)-i*86400000)
      if (![1,2,3,4,5].includes(date.getUTCDay())) continue
      const d=date.toISOString().slice(0,10), row=byDay.get(d)
      if (!row) return absent('missing_or_duplicate_pair_'+d)
      if (strict && closed(row,'DFF')) return absent('invalid_funds_calendar_'+d)
      if (closed(row,'DGS10') || closed(row,'DFF')) {
        if ((closed(row,'DGS10') && row.DGS10!=null) || (closed(row,'DFF') && row.DFF!=null))
          return absent('contradictory_holiday_'+d)
        continue
      }
      if (!days.length && i>7) return absent('stale_rate_pair')
      const nominal=value(row,'DGS10',cutoff,strict), funds=value(row,'DFF',cutoff,strict)
      if (nominal==null || funds==null) return absent('unmatched_or_ineligible_pair_'+d)
      days.push(d)
      sum+=nominal-funds
    }
    // Test the sign before division, preserving all source precision.
    return observed(sum<=0n?'Flat or inverted':'Positive',{
      bps:Number(sum)/5e6,asOf:limit,days:days.reverse()
    })
  }
  return finish(tightening(),curve())
}
