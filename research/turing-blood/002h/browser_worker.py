import json,pathlib,subprocess,sys
root=pathlib.Path(sys.argv[1]);unit,mode=sys.argv[2:];assert mode in ('baseline','decoded');cg=pathlib.Path('/proc/self/cgroup').read_text().strip().split('0::',1)[1];assert cg.endswith('/'+unit+'.service');p=pathlib.Path('/sys/fs/cgroup'+cg);limits={k:(p/k).read_text().strip() for k in ('memory.max','memory.swap.max','pids.max')};assert limits=={'memory.max':'2147483648','memory.swap.max':'0','pids.max':'256'},limits
print(json.dumps(dict(event='verified_scope',cgroup=cg,limits=limits)),flush=True)
read_events=lambda:dict((k,int(v)) for k,v in (l.split() for l in (p/'memory.events').read_text().splitlines()));before=read_events()
r=subprocess.run([sys.executable,'supervise.py',mode,'xz',mode,'0','1792','20000'],cwd=root,timeout=26);assert r.returncode==0,r.returncode
peak=int((p/'memory.peak').read_text());after=read_events();assert peak<=2147483648 and after['oom']==before['oom'] and after['oom_kill']==before['oom_kill'];print(json.dumps(dict(event='scope_complete',peak=peak,events_before=before,events_after=after,processes=(p/'cgroup.procs').read_text().splitlines())),flush=True)
