import json,sys
d=json.load(sys.stdin)
if not d['ok']:
    print(d['error']); sys.exit()
for r in d['result']:
    i=r.get('island')
    pos=('at %d,%d'%(i['x'],i['y'])) if i else ''
    print(f"{r['site']:26} island={'yes' if i else 'no':4} {pos:12} picked={str(r.get('picked')):5} focus={r.get('focusAfterTab','')[-22:]!r:26} cleared={r.get('clearedTo','')!r} {r.get('error','')}")
