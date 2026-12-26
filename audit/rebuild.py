"""Independent closed-session check. Only the final comparison reads the app API."""
import argparse
import datetime as dt
import json
from decimal import Decimal as D, ROUND_HALF_UP
from pathlib import Path
from urllib.request import urlopen, Request
from urllib.parse import quote
from zoneinfo import ZoneInfo


def require(condition, message):
    if not condition:
        raise ValueError(message)


def get(url):
    with urlopen(Request(url, headers={'User-Agent': 'Market-Regime-Data-Audit/1.0'}), timeout=30) as r:
        return json.load(r, parse_float=D)


def quotes(day, first, last):
    def fetch(sym, period, interval):
        url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + quote(sym)
        url += '?range=' + period + '&interval=' + interval + '&includeAdjustedClose=true&events=div%2Csplits'
        data = get(url)['chart']['result'][0]
        require(data['meta']['symbol'] == sym, 'Ticker mismatch')
        return data
    snap = {}
    for sym in ('SPY','HYG','LQD','^TNX'):
        data = fetch(sym, '4y' if sym == 'SPY' else '6mo','1d')
        close = data['indicators']['quote'][0]['close']
        adj = data['indicators']['adjclose'][0]['adjclose'] if sym in ('HYG','LQD') else close
        snap[sym] = {'rows': [[dt.datetime.fromtimestamp(t,dt.timezone.utc).date().isoformat(),
                                {'close': c, 'adj': a}] for t,c,a in zip(data['timestamp'],close,adj)]}
    bars = fetch('^TNX','5d','1m')
    times = zip(bars['timestamp'],bars['indicators']['quote'][0]['close'])
    t, rate = max((t,r) for t,r in times if first <= t < last and r is not None)
    snap['^TNX']['rows'].append([day, {'close':rate}])
    snap['^TNX']['stamp'] = t
    return snap


def rebuild(raw, days, day, asof):
    rows = {k: dict(x['rows']) for k,x in raw.items()}
    i = days.index(day)
    previous = max(j for j in range(i) if days[j][:7] != days[j+1][:7])
    def metrics(n):
        spy = [D(rows['SPY'][d]['close']) for d in days[n-324:n+1]]
        require(len(spy) == 325 and min(spy)>0, 'SPY dates incomplete')
        gaps = [spy[k+199] * 200 / sum(spy[k:k+200])-1 for k in range(126)]
        def total(sym):
            start, end = [D(rows[sym][days[k]]['adj']) for k in (n-63,n)]
            return end / start - 1
        spread = total('HYG') - D('.42') * total('LQD')
        positive = sum(x >= 0 for x in gaps)
        return gaps[-1], spread, positive
    spot, credit, passed = metrics(i)
    prior_gap, prior_credit, prior_count = metrics(previous)
    rate = [D(rows['^TNX'][d]['close']) for d in days[i-62:i+1]]
    position = ((rate[-1]-min(rate))*100/(max(rate)-min(rate))).quantize(D('0.0000000001'),rounding=ROUND_HALF_UP)
    cycle = 15 if asof.year % 4 == 3 and asof.month <= 6 else 10
    context = 0 if asof.month==9 else cycle + (15 if position<60 else 8 if position<=80 else 0)
    result = {}
    for ep in (False,True):
        active = int(prior_count >= 26 if ep else prior_gap>=0) + int(prior_credit>0)
        projection = int(passed >= 26 if ep else spot>=0) + int(credit>0)
        floor, span = [(0,34),(35,29),(67,33)][projection]
        score = floor + int((D(context*span)/30).quantize(1,rounding=ROUND_HALF_UP))
        result['extra_patient_me' if ep else 'base_me'] = dict(
            day=day, decision_date_et=days[previous], share_in_force_pct=active*50,
            projected_share_pct=projection*50, score_secondary=score, trend_diff=spot*100,
            credit_spread=credit*100, epPct=D(passed)*100/126, t65=position)
    return result


def run():
    p = argparse.ArgumentParser()
    p.add_argument('--day',required=True,help='ET date of latest locked session, after fill of preceding decision')
    p.add_argument('--asof',help='ET calendar date when checking the API')
    p.add_argument('--capture',type=Path,help='Unrounded source rows saved at the time of observation')
    group = p.add_mutually_exclusive_group(required=True)
    group.add_argument('--api',help='Site origin')
    group.add_argument('--snapshots',type=Path,help='Directory with one response per mode')
    args=p.parse_args()
    calendar=json.loads((Path(__file__).resolve().parents[1]/'seed'/'sessions.json').read_text())
    days = [d for d,_,_ in calendar]
    _,first,last=calendar[days.index(args.day)]
    today=dt.datetime.now(ZoneInfo('America/New_York')).date()
    asof=dt.date.fromisoformat(args.asof) if args.asof else today
    raw=json.loads(args.capture.read_text(),parse_float=D) if args.capture else quotes(args.day,first,last)
    require(first <= raw['^TNX']['stamp'] < last, 'Yield timestamp outside session')
    expected=rebuild(raw,days,args.day,asof)
    report={'source':'Yahoo Finance','input':'recorded' if args.capture else 'fresh','date':args.day,
            'as_of':asof.isoformat(),'commercial':False,'modes':{}}
    matched=True
    for mode,calc in expected.items():
        if args.api:
            resp=get(args.api.rstrip('/')+'/api/regime-snapshot?mode='+mode)
        else:
            resp=json.loads((args.snapshots/(mode+'.json')).read_text(),parse_float=D)
        require(resp['mode']==mode and resp['locked'] and not resp['stale'], 'No matching verified close')
        actual={**resp,**resp['inputs'],**resp['result']}
        delta={k:(D(actual[k])-calc[k])*100 for k in ('trend_diff','credit_spread','epPct','t65')}
        points=actual['score_secondary']-calc['score_secondary']
        match=all(actual[k]==v for k,v in calc.items() if k not in delta) and all(abs(d)<D('0.00000001') for d in delta.values())
        matched &= match
        report['modes'][mode]={'values':{k:float(v) if isinstance(v,D) else v for k,v in calc.items()},
            'delta_bp':{k:(round(float(v),8) or 0) for k,v in delta.items()},'delta_points':points,'match':match}
    print(json.dumps(report,indent=2))
    if not matched:
        raise SystemExit(1)


if __name__=='__main__':
    run()
