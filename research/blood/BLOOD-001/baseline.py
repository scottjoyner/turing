import json, random, subprocess, time, statistics, hashlib, pathlib, platform
P=pathlib.Path(__file__).resolve().parent
MASK=2**32-1

def full(nodes):
    v=[]
    for a,b,w in nodes:
        v.append((w + (3*v[a] if a>=0 else 0) + (5*v[b] if b>=0 else 0)) & MASK)
    return v

def incremental(nodes, old, changed):
    v=old.copy(); dirty=set(changed)
    for i,(a,b,w) in enumerate(nodes):
        if i in dirty or a in dirty or b in dirty:
            dirty.add(i)
            v[i]=(w+(3*v[a] if a>=0 else 0)+(5*v[b] if b>=0 else 0)) & MASK
    return v,len(dirty)

def main():
    rng=random.Random(12001); cases=[]; expected=[]; timings=[]; dirty_counts=[]
    for k in range(64):
        n=1024
        nodes=[[-1,-1,rng.randrange(2**32)] if i<64 else [rng.randrange(i),rng.randrange(i),rng.randrange(2**32)] for i in range(n)]
        before=full(nodes); changed=rng.randrange(n); nodes2=[r.copy() for r in nodes]; nodes2[changed][2]^=1
        t=time.perf_counter_ns(); oracle=full(nodes2); cold=time.perf_counter_ns()-t
        t=time.perf_counter_ns(); inc,dirty=incremental(nodes2,before,[changed]); warm=time.perf_counter_ns()-t
        assert inc==oracle
        assert before!=oracle
        assert incremental(nodes2,before,[])[0]!=oracle
        expected.append({'values':oracle,'dirty':dirty}); dirty_counts.append(dirty); timings.append((cold,warm))
        cases.append({'nodes':nodes,'changed':changed})
    (P/'fixtures.json').write_text(json.dumps(cases,separators=(',',':')))
    start=time.perf_counter_ns(); subprocess.run(['go','build','-o',str(P/'dag-go'),str(P/'main.go')],check=True,env={**__import__('os').environ,'GOTOOLCHAIN':'local','GOPROXY':'off','CGO_ENABLED':'0'}); build=time.perf_counter_ns()-start
    data=subprocess.check_output([str(P/'dag-go'),str(P/'fixtures.json')]); got=json.loads(data)
    assert len(got)==len(expected)
    for x,y in zip(got,expected):
        assert x['values']==y['values'] and x['dirty']==y['dirty']
    receipt={'cases':len(cases),'nodes_per_case':1024,'python_full_vs_incremental':64,'go_vs_python_full':64,'node_state_comparisons':64*1024,'omitted_invalidation_detected':64,'median_dirty_nodes':statistics.median(dirty_counts),'median_python_full_ms':statistics.median(t[0] for t in timings)/1e6,'median_python_incremental_ms':statistics.median(t[1] for t in timings)/1e6,'median_go_full_ms':statistics.median(x['full_ns'] for x in got)/1e6,'median_go_incremental_ms':statistics.median(x['inc_ns'] for x in got)/1e6,'go_build_ms':build/1e6,'fixture_sha256':hashlib.sha256((P/'fixtures.json').read_bytes()).hexdigest(),'platform':platform.platform(),'python':platform.python_version(),'go':subprocess.check_output(['go','version'],text=True).strip(),'blood_status':'NOT_RUN: compiler unavailable','timing_scope':'In-process, single pass per generated fixture; no statistical speedup claim. Incremental scans all nodes.'}
    (P/'receipt.json').write_text(json.dumps(receipt,indent=2)+'\n'); print(json.dumps(receipt,indent=2))
if __name__=='__main__':main()
