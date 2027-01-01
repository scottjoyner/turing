import json,pathlib,subprocess,sys,time
root=pathlib.Path(sys.argv[1]);worker=pathlib.Path(sys.argv[2]).resolve();prefix='turing-blood-002h-'+root.name.split('.')[-1].lower();out=root/'evidence';rows=[]
for mode in ('normal','memory','deadline'):
 unit=prefix+'-'+mode
 # Only this newly named, private transient user service; no persistent or parent-unit modifications.
 before=subprocess.run(['systemctl','--user','show',unit+'.service','--property=LoadState','--value'],capture_output=True,text=True,timeout=5);assert before.stdout.strip()=='not-found',before.stdout
 cmd=['systemd-run','--user','--wait','--pipe','--collect','--unit='+unit,'--service-type=exec','-p','MemoryMax=64M','-p','MemorySwapMax=0','-p','TasksMax=8','-p','RuntimeMaxSec=3s','-p','TimeoutStopSec=1s','-p','KillMode=control-group','-p','OOMPolicy=kill','--',sys.executable,str(worker),unit,mode]
 t=time.monotonic();r=subprocess.run(cmd,capture_output=True,text=True,timeout=15);elapsed=round((time.monotonic()-t)*1000);(out/(mode+'.stdout')).write_text(r.stdout);(out/(mode+'.stderr')).write_text(r.stderr)
 events=[json.loads(l) for l in r.stdout.splitlines() if l.startswith('{')];assert events and events[0]['event']=='verified_scope',(r.returncode,r.stderr);cg=pathlib.Path('/sys/fs/cgroup'+events[0]['cgroup']);state=subprocess.run(['systemctl','--user','show',unit+'.service','--property=LoadState','--value'],capture_output=True,text=True,timeout=5).stdout.strip();row=dict(mode=mode,returncode=r.returncode,elapsed_ms=elapsed,events=events,manager_output=r.stderr,unit_load_state=state,cgroup_exists=cg.exists());rows.append(row);(out/'resource-results.json').write_text(json.dumps(rows,indent=2)+'\n');assert state=='not-found' and not cg.exists(),row
 if mode=='normal':assert r.returncode==0 and events[-1]['event']=='complete' and events[-1]['peak']<=67108864,row
 elif mode=='memory':assert r.returncode!=0 and 'oom-kill' in r.stderr.lower() and all(e['event']!='complete' for e in events),row
 else:assert r.returncode!=0 and 'timeout' in r.stderr.lower() and all(e['event']!='complete' for e in events),row
 print(mode,'PASS',r.returncode,elapsed,flush=True)
print('3/3 isolated synthetic hard limit controls PASS')
