"""One result per original key. Inputs are displayed results of each pinned bundle and raw-column oracles."""
from pathlib import Path
import csv,json,sys,collections,hashlib,math
from decimal import Decimal
s=Path('.tmp')
read=lambda p:json.loads(Path(p).read_text())
a,b=read(s/'after.json'),read(s/'before.json')
data=list(csv.DictReader(open(sys.argv[1],encoding='utf-8-sig',newline='')))
assert len(a)==len(b)==4897
assert len(data)==len({(x['case'],x['replay_date']) for x in data})==2964
assert len({x['replay_date'] for x in data})==2923
assert collections.Counter(x["case"] for x in data)==dict(A=8,B=67,C=2887,D=2)
def exact(v,t):
    return v is not None and abs(Decimal(str(v))-Decimal(t))<=Decimal("0.0000005")
out=[]
for row in data:
    family,d=row["case"],row['replay_date']
    before,after=b[d],a[d]
    col={'A':'sector','B':'real','C':'btc','D':'bond'}[family]
    v,last,direction,source,available=after[col]
    ref=after['expected']['ABCD'.index(family)]
    ok=exact(v,row["reference_value"]) and exact(ref,row["reference_value"])
    rel=row["related_value"]
    details=' | '.join(after["developments"])
    if family=="A":
        observed=next((v for v in before[2] if "Two or fewer" in v or "Breadth recovered" in v),"")
        measured=after['small' if 'Small' in row['related_field'] else 'cyc'][2]
        ok &= direction==("Deterioration" if last>v else "Recovery") and measured==rel and after["breadth"]=="Mixed" and f"Sectors {last} → {v} of 9" in details
        proof=next((x for x in after['developments'] if 'Sectors' in x),'')
        reproduced=observed==row["observed"]
    elif family=="B":
        observed=before[1]
        measured=after["premium"][0]
        ok &= exact(measured,rel) and exact(after['expected'][4],rel)
        ok &= [after["metric"],after["headline"],after["headlineDate"]]==after["headlineOracle"]
        proof=after['headline']+' | Real yield '+str(round(v,6))+' bps | Term premium '+str(round(measured,6))+' bps at '+str(after['premium'][3])
        reproduced=observed==row["observed"]
    elif family=="C":
        observed='Unavailable' if before[0] is None else str(before[0])
        measured=source
        ok &= measured==rel==after['bar'] and available[:10]<=d
        proof=f"UTC bar {source}, usable {available}, selected close {d}"
        reproduced=observed==row["observed"]
    else:
        observed=next((v for v in before[2] if 'rate pressure warning' in v),'')
        measured=last
        ok &= exact(measured,rel) and last<15<=v and direction=='Deterioration' and 'Rates warning intensified' in details and after["rates"]=="Mixed"
        proof=next((x for x in after['developments'] if 'Bond volatility' in x),'')
        reproduced=observed==row["observed"]
    out.append({**row,"test_id":f"HQ682-{family}-{d}","pinned_observed":observed,"reproduced":reproduced,
      "oracle_value":ref,"after_value":v,"after_prior":last,"after_direction":direction,"after_related":measured,
      "source_date":source,"usable_utc":available,"after_evidence":proof,
      "baseline_commit":"eea21051f6f39bfeac21a76d4445140548dcb729","candidate_commit":sys.argv[2],
      "verdict":"PASS" if ok and reproduced else "FAIL"})
with open(s/'exceptions.csv','w',encoding="utf-8-sig",newline="") as f:
    w=csv.DictWriter(f,fieldnames=out[0].keys());w.writeheader();w.writerows(out)
labels=collections.Counter(a[r['replay_date']]['metric'] for r in data if r['case']=='B')
print('Matched rate headline labels',labels)
assert labels=={'premium':59,'real':5,'bondVol':3}
# Rebuild audit populations using the original warning flags and availability gates.
rows=[x["inputs"] for x in read('seed/intelligence-65.json')['rows']]
rates=lambda r:(r['move_gap']>=15,r['t65']>80,r['t10y3m']<0)
valid=lambda r:all(r.get(k)!=None for k in ['move','move_gap','t65','t10y3m'])
pops=dict(A=sum(x["sector"][2] in ["Recovery","Deterioration"] and not(x["sector"][0]==2 and x["sector"][1]<=1) for x in a.values()),
 B=sum((x[1] or "").startswith("Real yield ") for x in b.values()),C=sum(x['bar'] is not None for x in a.values() if "bar" in x),
 D=sum(valid(x) and valid(y) and any(n and not o for o,n in zip(rates(x),rates(y))) for x,y in zip(rows,rows[1:])))
print(pops)
assert list(pops.values())==[375,307,2887,230]
for family in "ABCD":
    cases=[x for x in out if x['case']==family]
    wrong=[(x['replay_date'],x['pinned_observed'],x['observed']) for x in cases if x['verdict']=='FAIL']
    print(family,len(cases),len(wrong),'unresolved',wrong[:1])
assert all(x["verdict"]=="PASS" for x in out)
