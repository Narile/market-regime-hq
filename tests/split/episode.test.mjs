import test from 'node:test'
import assert from 'node:assert/strict'
import { spyEpisode } from '../../worker/split/episode.mjs'

// Synthetic ordered session labels. Use the exchange calendar in production.
function fixture(high, ...path) {
  const prices = [...Array(251).fill('50'), high, ...path]
  const sessions = prices.map((_, i) =>
    new Date(Date.UTC(2023, 0, 2 + i + 2 * Math.floor(i/5))).toISOString().slice(0,10))
  const rows = prices.map((close, i) => ({ day: sessions[i], symbol: 'SPY',
    basis: 'raw', accepted: true, close, jHigh: true, kFlatOrInverted: true }))
  return { sessions, rows, asOf: sessions.at(-1) }
}
const run = (...p) => spyEpisode(fixture(...p))
test('exact 10% closes are eligible, including varied decimal precision', () => {
  assert.equal(run('300.20', '270.18').result, 'flagged')
  assert.equal(run('300.2', '270.18000000000000001').result, 'outside')
  assert.equal(run('100', '80.0001').result, 'flagged')
})
test('first drop of 20% or more spends the episode without qualifying', () => {
  assert.equal(run('300.45', '240.36').result, 'skipped_20')
  assert.equal(run('100', '79', '91', '89').result, 'already_seen')
})
test('one crossing per episode until a tied or higher close', () => {
  assert.equal(run('100', '90', '98', '89').result, 'already_seen')
  assert.equal(run('100', '90', '100.00', '90').result, 'flagged')
  assert.equal(run('100', '90', '105', '94.5').result, 'flagged')
})
test('price anchor remains fixed when original peak rolls out', () => {
  const r = run('100', '99', ...Array(251).fill('96'), '90')
  assert.equal(r.result, 'flagged')
  assert.equal(r.anchorClose, '100')
})
test('a lower qualifying high can reset once older highs expire', () => {
  const r = run('100', ...Array(252).fill('90'), '81')
  assert.equal(r.anchorClose, '90')
  assert.equal(r.result, 'flagged')
})
test('unanchored before the first 252-close maximum', () => {
  const f = fixture('100')
  f.rows[0].close = '101'
  assert.equal(spyEpisode(f).result, 'unanchored')
  assert.equal(run('100').result, 'outside')
})
test('missing J or K means abstention even if the other input is false', () => {
  for (const [j,k] of [[null,false],[true,null],[undefined,true],[1,true]]) {
    const f = fixture('100','90')
    Object.assign(f.rows.at(-1), { jHigh:j, kFlatOrInverted:k })
    assert.equal(spyEpisode(f).result, 'abstained')
  }
})
test('abstained and negative crossings are both consumed', () => {
  for (const j of [false,null]) {
    const f = fixture('100', '90')
    f.rows.at(-1).jHigh = j
    assert.equal(spyEpisode(f).result, j === false ? 'not_flagged' : 'abstained')
    const g = fixture('100','90','89')
    g.rows.at(-2).jHigh = j
    const r = spyEpisode(g)
    assert.equal(r.result, 'already_seen')
    assert.equal(r.spentOn, f.asOf)
  }
})
test('stale, mismatched and malformed prices cannot produce a state', () => {
  for (const change of [{day:'2000-01-01'},{accepted:false},{symbol:'SPX'},
      {basis:'adjusted'},{close:null},{close:90},{close:'0'},{close:'1e2'}]) {
    const f = fixture('100','90')
    Object.assign(f.rows.at(-1),change)
    assert.equal(spyEpisode(f).result,'unavailable')
  }
})
test('no missing dates, duplicate dates, or stale calendar end', () => {
  const f = fixture('100','90')
  assert.equal(spyEpisode({...f,rows:f.rows.slice(1)}).result, 'unavailable')
  assert.equal(spyEpisode({...f,asOf:f.sessions.at(-2)}).result, 'unavailable')
  f.rows[5].day = f.sessions[5] = f.sessions[4]
  assert.equal(spyEpisode(f).result,'unavailable')
})
test('a repaired past crossing never becomes today’s first crossing', () => {
  const f = fixture('100','90','89')
  f.rows.at(-2).close = null
  assert.equal(spyEpisode(f).result, 'unavailable')
  f.rows.at(-2).close = '90'
  assert.equal(spyEpisode(f).result, 'already_seen')
})
