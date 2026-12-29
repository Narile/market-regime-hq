"""Analyze moderator exports. Empty or incomplete panels cannot establish acceptance."""
import json, statistics, random, glob, sys
from collections import Counter
from math import ceil
def group(rows):
    return (rows['cohort'],rows['device'],rows['mode'])
keys = ('concern','change','allocation','authority','evidence')
builds = ('671','681','682')
orders = ("012","120","201","210","102","021")
days = ("2025-09-03","2025-09-17","2025-09-23","2026-03-17","2026-09-09","2020-03-23","2026-02-02","2026-11-30","hold")
def validate(x):
    n, r = x["reader"]-1, x["round"]-1
    cell, perm = divmod(n,6)
    block,j = divmod(r,3)
    assert 0<=n<48 and 0<=r<9
    assert x["build"]==builds[int(orders[perm][block])]
    assert x["day"]==days[block if j==0 else 3+2*block+(2-j if perm>=3 else j-1)]
    assert group(x)==("repeat" if cell>=4 else "unfamiliar","phone" if cell%4>=2 else "desktop","client" if cell%2 else "quant")
    assert x["fatigue"] in range(1,6)
    assert x["issue"] in ("None","Navigation","Terms","Legibility","Trust","Other")
    for k in keys:
        assert x['scores'][k] in ("Correct","Error","Timeout")
        assert 0<x['times'][k]<=90 and (x['scores'][k]=='Timeout')==(x['times'][k]==90)
def dist(t):
    return dict(n=len(t),p50=statistics.median(t),p90=sorted(t)[ceil(.9*len(t))-1],maximum=max(t)) if t else dict(n=0)
def timing(x):
    return max(x['times'][k] for k in keys[:4]) if all(x['scores'][k]=='Correct' for k in keys[:4]) else None
def summarize(trials):
    out={}
    for k in keys:
        times=[x['times'][k] for x in trials if x['scores'][k]=='Correct']
        out[k]=dict(counts=Counter(x['scores'][k] for x in trials),correct_seconds=dist(times),
                    all_seconds_with_penalty=dist([x['times'][k] if x['scores'][k]=='Correct' else 90 for x in trials]))
        if k in ('concern','change'):
            out[k]['correct_but_slow']=sum(t>(10 if k=='concern' else 15) for t in times)
    out['issues']=Counter(x['issue'] for x in trials)
    out['fatigue_by_block']=[dist([x['fatigue'] for x in trials if (x['round']-1)//3==b]) for b in range(3)]
    out['scenarios']={d:Counter(v for x in trials if x['day']==d for v in x['scores'].values()) for d in days}
    t=[timing(x) for x in trials if x['day'] in days[:3]]
    out['routine']=dict(correct=dist([a for a in t if a is not None]),penalized=dist([a or 90 for a in t]),failed=t.count(None))
    return out
def speed(trials,b):
    rng=random.Random(682)
    table={(x['reader'],x['build']):timing(x) for x in trials if x['day'] in days[:3]}
    ids=sorted(set(n for n,ver in table if (n,b) in table and (n,'682') in table))
    def effect(sample,penalty=False):
        data=[[table[i,v] or (90 if penalty else None) for i in sample] for v in ('682',b)]
        med=[statistics.median(filter(None,a)) if any(a) else None for a in data]
        return 100*(1-med[0]/med[1]) if all(med) else None
    t=[effect(rng.choices(ids,k=len(ids))) for _ in range(10000)]
    valid=sorted(v for v in t if v is not None)
    return dict(matched=len(ids),correct_reduction_pct=effect(ids),penalized_reduction_pct=effect(ids,True),
                undefined_draws=len(t)-len(valid),bootstrap95=[valid[int(p*len(valid))] for p in (.025,.975)] if valid else None)
def report(rows):
    for x in rows: validate(x)
    assert len(set((x['reader'],x['round']) for x in rows))==len(rows)
    out=dict(status='UNTESTED' if not rows else 'INCOMPLETE' if len(rows)<432 else 'REVIEW REQUIRED',
             reader_count=len(set(x['reader'] for x in rows)),completed_trials=len(rows),missing_trials=432-len(rows),results={})
    for g in sorted(set(map(group,rows))):
        z=[x for x in rows if group(x)==g]
        out['results']['/'.join(g)]={**{b:summarize([x for x in z if x['build']==b]) for b in builds},
                                      **{'vs_'+b:speed(z,b) for b in builds[:2]}}
    return out
if __name__=="__main__":
    raw=[]
    for name in sys.argv[1:]:
        with open(name,encoding="utf8") as f: raw.extend(json.load(f))
    print(json.dumps(report(raw),indent=2))
