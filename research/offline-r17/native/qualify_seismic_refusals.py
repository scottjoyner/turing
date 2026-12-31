import pathlib as P,hashlib,json,subprocess,shutil
w=P.Path.cwd();b=w/'target/debug/examples/turing_seismic_audit';policy=w/'test-policy.json'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
base=json.loads(policy.read_bytes());cases=[]
for kind in ['wrong-policy-pin','wrong-host','production-scope','wrong-advice-pin','wrong-review-pin','wrong-anchor','corrupt-asset','missing-asset','duplicate-reservation']:
    root=w;pol=policy;pin=sha(policy);out=w/('refusal-'+kind)
    if kind=='duplicate-reservation':out=w/'success'
    else:out.mkdir()
    if kind=='wrong-policy-pin':pin='f'*64
    if kind in ('wrong-host','production-scope','wrong-advice-pin','wrong-review-pin','wrong-anchor'):
        q=base.copy()
        k,v={'wrong-host':('host','wrong-host'),'production-scope':('production_execution_authorized',True),'wrong-advice-pin':('advice_sha256','f'*64),'wrong-review-pin':('review_sha256','f'*64),'wrong-anchor':('anchor_sha256','f'*64)}[kind]
        q[k]=v;pol=w/(kind+'.json');pol.write_text(json.dumps(q,sort_keys=True,separators=(',',':'))+'\n');pin=sha(pol)
    if kind in ('corrupt-asset','missing-asset'):
        root=w/('fixture-'+kind);root.mkdir()
        shutil.copytree(w/'input',root/'input');shutil.copy2(w/'advice.json',root);shutil.copy2(w/'review.json',root)
        f=sorted((root/'input/large').glob('*.bin'))[0]
        if kind=='missing-asset':f.rename(f.with_suffix('.omitted'))
        else:
            raw=bytearray(f.read_bytes());raw[-1]^=1;f.write_bytes(raw)
    before={p.name:sha(p) for p in out.glob('*.json')}
    r=subprocess.run([str(b),str(root),str(pol),pin,str(out)],capture_output=True,timeout=15)
    after={p.name:sha(p) for p in out.glob('*.json')}
    assert r.returncode!=0 and before==after,kind
    (w/(kind+'.err')).write_bytes(r.stderr)
    cases.append(dict(case=kind,exit=r.returncode,receipt_state_unchanged=True,error=r.stderr.decode().strip()))
(w/'refusals.json').write_text(json.dumps(cases,indent=2)+'\n');print(json.dumps(cases))
