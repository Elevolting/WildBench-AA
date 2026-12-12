"""Compare complete keyboard/geometry outputs, excluding clock, build, and DOM node counts."""
import hashlib, json, csv, sys
from pathlib import Path
def read(path):
    data = json.loads((path/"geometry.json").read_text())
    assert data["status"]=="passed"
    return data
a,b=map(Path,sys.argv[1:3])
tolerance=float(sys.argv[3]) if len(sys.argv)>3 else 0
assert 0<=tolerance<=.5
print("CSS pixel limit", tolerance)
def compare(x,y):
    if x==y: return 0
    if type(x) in (int,float) and type(y) in (int,float): return abs(x-y)
    if isinstance(x,list) and isinstance(y,list) and len(x)==len(y):
        return max([0]+[compare(l,r) for l,r in zip(x,y)])
    if isinstance(x,dict) and isinstance(y,dict) and set(x)==set(y):
        return max([0]+[compare(x[k],y[k]) for k in x])
    return float("inf")
first,second=read(a),read(b)
assert first["engine"]==second["engine"] and first["browser"]==second["browser"]
print("builds",first["build"],second["build"],first["engine"],first["browser"])
fields=["height","scrollY","overflow","focus","rail","first","last","sections","inventory","label"]
steps=[]
for left,right in zip(first["steps"],second["steps"],strict=True):
    deltas={key:compare(left.get(key),right.get(key)) for key in fields}
    diff=[key for key,delta in deltas.items() if delta>tolerance]
    print(left["label"],left["elements"],right["elements"],"changed",diff,"max delta",max(deltas.values()))
    steps.append([left["label"], left["inventory"], left["height"],right["height"],left["elements"],right["elements"],max(deltas.values()),",".join(diff)])
for path in sorted(a.glob("*.png")):
    one=hashlib.sha256(path.read_bytes()).hexdigest()
    two=hashlib.sha256((b/path.name).read_bytes()).hexdigest()
    print(path.name, one, two, one==two)
with (b/("audit-subpixel.csv" if tolerance else "audit.csv")).open("w",newline="") as stream:
    writer=csv.writer(stream)
    writer.writerow(["step","inventory","controlHeight","variantHeight","controlDOM","variantDOM","maxDelta","changedFields"])
    writer.writerows(steps)
assert all(not step[-1] for step in steps)
