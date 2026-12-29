"""Freeze a causal replay tape and the reference implementation's quarterly fits.
Usage: python make-training.py /path/to/verified-kit [output-dir]
"""
import hashlib, json, sys
from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

kit=Path(sys.argv[1]).resolve()
out=Path(sys.argv[2]) if len(sys.argv)>2 else Path(__file__).parent
sys.path.insert(0,str(kit))
from gauges import read, gauges
from evaluate import OLD, outcome

p,d=read()
g=gauges(p).loc[d.index]
data=pd.concat([d[OLD],g[['union','narrow','inverted','low','spread','rv_adj','relative63','spy63_adj','trend_gap']],d[['rv20_pct']]],axis=1).loc['2016':]
data['interaction']=data.union*data.narrow
ix=data.index
f=data.to_numpy(dtype=float)
assert ix[0]=='2016-01-04' and ix[-1]=='2026-12-24' and len(ix)==2761
spy=d.spy.loc[ix].to_numpy()
y={h:outcome(spy,h,cut) for h,cut in [(21,5),(63,10)]}
def label(h,i):
    return None if not np.isfinite(y[h][i]) else int(y[h][i])
rows=[]
for i,day in enumerate(ix):
    # The full session index is retained even where a warning was unavailable.
    mask=None if not np.isfinite(f[i]).all() else sum(int(x)<<k for k,x in enumerate(f[i,:11]))
    # Preserve the complete bridge needed to mature the final 63 right-censored labels.
    rows.append([day,mask,*f[i,11:17].tolist(),label(21,i),label(63,i),float(spy[i]) if len(ix)-i<=63 else None])
base=list(range(7))
both=base+[7,8]
raw=base+[11,12,13,14,15]
models=dict(base7=base,swap7=[0,1,8,7,4,5,6],plus_spread=base+[7],plus_narrow=base+[8],plus_both=both,joint=both+[17],plus_inverted=base+[9],plus_low=base+[10],split_arms=base+[9,10,8],inputs=raw,inputs_plus=raw+[7,8])
calm=dict(individual=[7,8],joint=[7,8,17])
quiet=(f[:,0]==0)&(f[:,1]==0)&(f[:,16]<80)
ok=np.isfinite(f).all(axis=1)
fits={}
for q in pd.period_range('2020Q1','2027Q1',freq='Q'):
    start=int(ix.searchsorted(q.start_time.date().isoformat()))
    for h in (21,63):
        matched=ok & (np.arange(len(ix))+h<start) & np.isfinite(y[h])
        for suffix, use, defs in [('',matched,models)]+([('/calm',matched & quiet,calm)] if h==63 else []):
            z=y[h][use]
            if len(z)<756 or np.unique(z).size<2: continue
            fitted={}
            for key,cols in defs.items():
                x=f[use][:,cols]
                scaler=StandardScaler()
                scaled=scaler.fit_transform(x)
                clf=LogisticRegression(C=.1,max_iter=2000,tol=1e-8).fit(scaled,z)
                coefs=clf.coef_[0]/scaler.scale_
                bias=clf.intercept_[0]-np.dot(coefs,scaler.mean_)
                q90=np.quantile(clf.predict_proba(scaled)[:,1],0.9)
                fitted[key]=[float(q90),float(bias),*coefs.tolist()]
            fits[f'{q}/{h}{suffix}']=[int(use.sum()),int(z.sum()),fitted]
spec={'id':'six-ridge-1','columns':list(data.columns),'models':models,'calm':calm,
      'hashes':{name:hashlib.sha256((kit/name).read_bytes()).hexdigest() for name in ['data/base.csv','data/prices.csv','gauges.py','evaluate.py']},
      'rows':rows,'fits':fits}
path=out/'training.json'
path.write_text(json.dumps(spec,allow_nan=False,separators=(',',':'))+'\n')
print('Frozen training rows, model sets, bytes, SHA256',len(rows),len(fits),path.stat().st_size,hashlib.sha256(path.read_bytes()).hexdigest())
