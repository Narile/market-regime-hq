// Pure replay of the SPY / nine-ETF definition. No writes, alerts or portfolio actions.
// Supply the authoritative US equity calendar from a fixed seed through asOf.
// Each row must carry the accepted raw SPY close as a decimal string for that day.
// The caller verifies source identity, freshness, timestamps and eligible J/K inputs.
// Only the selected day is classified. A repair is a reconstruction. An external
// immutable journal must preserve each first print, including any abstention.
function price(s) {
  if (typeof s !== 'string' || !/^(0|[1-9]\d*)(\.\d+)?$/.test(s)) return null
  const [whole, fraction = ''] = s.split('.')
  const n = BigInt(whole + fraction)
  return n > 0n ? { n, d: 10n ** BigInt(fraction.length) } : null
}
function iso(day) {
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0,10) === day
}

export function spyEpisode({ sessions, rows, asOf }) {
  const fail = (reason, day = asOf) => ({ asOf, result: 'unavailable', reason, day })
  if (!iso(asOf) || !Array.isArray(sessions) || !sessions.length ||
      sessions.at(-1) !== asOf) return fail('calendar_or_cutoff')
  if (!Array.isArray(rows) || rows.length !== sessions.length) return fail('path_length')

  // The queue tracks the rolling maximum. Pin the episode high separately.
  const queue = []
  let anchor = null, spentOn = null, result = 'unanchored'
  for (let i = 0; i < sessions.length; i++) {
    const day = sessions[i], row = rows[i]
    if (!iso(day) || (i && day <= sessions[i-1])) return fail('calendar_order', day)
    if (row?.day !== day || row.symbol !== 'SPY' || row.basis !== 'raw' ||
        row.accepted !== true) return fail('unverified_or_misaligned', day)
    const px = price(row.close)
    if (!px) return fail('invalid_price', day)
    if (queue[0]?.i <= i - 252) queue.shift()
    while (queue.length) {
      const last = queue.at(-1)
      if (px.n * last.d < last.n * px.d) break
      queue.pop() // Equal highs reset the episode to the newer day.
    }
    queue.push({ ...px, i, day, close: row.close })
    if (i >= 251 && queue[0].i === i) {
      anchor = queue[0]
      spentOn = null
    }
    if (!anchor) continue
    if (spentOn) { result = 'already_seen'; continue }
    const current = 10n * px.n * anchor.d, high = anchor.n * px.d
    if (current > 9n * high) { result = 'outside'; continue }
    spentOn = day
    if (current <= 8n * high) { result = 'skipped_20'; continue }
    const { jHigh, kFlatOrInverted } = row
    if (typeof jHigh !== 'boolean' || typeof kFlatOrInverted !== 'boolean') {
      result = 'abstained'
    } else {
      result = jHigh && kFlatOrInverted ? 'flagged' : 'not_flagged'
    }
  }
  return { asOf, result, anchorDay: anchor?.day ?? null,
    anchorClose: anchor?.close ?? null, spentOn }
}
