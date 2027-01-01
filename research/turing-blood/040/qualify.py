import json,pathlib,hashlib,subprocess,copy,collections
p=pathlib.Path.cwd();load=lambda f:json.loads(f.read_bytes());sha=lambda f:hashlib.sha256(f.read_bytes()).hexdigest()
fields=lambda s:{k:int(v) for k,v in (l.split() for l in s.splitlines())}
prior=load(pathlib.Path('/nas/fileserver/shared-knowledge/50-Research/Blood/TURING-BLOOD-038-BROWSER-SUPERVISION-20270101/qualification.json'))
native=pathlib.Path('/home/scott/turing-blood-027.zMfTmf/native-target/debug');recover='/home/scott/turing-blood-030b.HbuAXH/native-target/debug/sg_turing_recover'
def verify(q,b,a,r,props):
 assert b['cgroup']==a['cgroup'] and a['cgroup'].endswith('/'+q['unit'])
 assert b['phase']=='before' and a['phase']=='after'
 assert q['execution_authorized'] is False and r['execution_authorized'] is False and r['scope_removed']
 for z in [b,a]:
  assert int(z['memory.max'])==q['memory_max'] and int(z['memory.swap.max'])==q['swap_max']==0 and int(z['pids.max'])==q['tasks_max'] and z['memory.oom.group']=='1'
  assert int(z['memory.swap.peak'])==0
 assert int(a['pids.peak'])<=q['tasks_max']
 assert props==dict(RuntimeMaxUSec=f"{q['deadline_sec']}s",OOMPolicy='kill',MemoryMax=str(q['memory_max']),MemorySwapMax='0',TasksMax=str(q['tasks_max']),KillMode='control-group')
 assert r['service_result']==a['service_result']
 e=fields(a['memory.events.local']);t=fields(a['pids.events'])
 if q['kind']=='oom':
  assert r['returncode']!=0 and r['service_result']=='oom-kill' and e['oom']>0 and e['oom_kill']>0 and e['oom_group_kill']>0
 elif q['kind']=='deadline':
  assert r['returncode']!=0 and r['service_result']=='timeout' and r['elapsed_ms']>=1000
 elif q['kind']=='tasks':
  assert r['returncode']==0 and r['service_result']=='success' and t['max']>0 and int(a['pids.peak'])==q['tasks_max']
 else:
  assert q['kind']=='browser' and r['returncode']==0 and r['service_result']=='success' and e['oom']==e['oom_kill']==e['max']==t['max']==0 and 0<int(a['memory.peak'])<=q['memory_max']
 return e,t
rows=[];controls=[];groups=collections.defaultdict(list);seen=set();mutations=[]
for d in sorted((p/'kernel-runs').iterdir()):
 q,b,a,r=[load(d/(k+'.json')) for k in ['request','before','after','result']];props=dict(x.split('=',1) for x in (d/'properties.txt').read_text().splitlines());e,t=verify(q,b,a,r,props)
 record=dict(label=d.name,kind=q['kind'],kernel_peak=int(a['memory.peak']),pids_peak=int(a['pids.peak']),swap_peak=int(a['memory.swap.peak']),elapsed_ms=r['elapsed_ms'],service_result=r['service_result'],scope_removed=True,events=e,pids_events=t,files={f.name:sha(f) for f in sorted(d.iterdir())})
 if q['kind']!='browser':controls.append(record);continue
 f=p/'runs'/d.name;rq,rr,s,report=[load(f/(k+'.json')) for k in ['request','receipt','samples','report']]
 for k in ['request','samples','report']:assert rr[k+'_sha256']==sha(f/(k+'.json'))
 assert rr['outcome']=='REVIEW' and rr['cleanup'] and rr['reason']=='completed' and not rr['execution_authorized']
 assert len(s)==rr['sample_count'] and all(z['cgroup']=='0::'+a['cgroup'] and 0<=z['membership_checked']<=z['processes'] for z in s)
 assert sum(z['membership_checked'] for z in s)>0
 assert rr['peak_sampled_group_rss_bytes']==max(z['rss_bytes'] for z in s)
 assert rr['elapsed_ms']==s[-1]['elapsed_ms'] and rr['elapsed_ms']<=rq['deadline_ms']
 assert report['status']=='PASS' and report['allocationIntegrity'] and len(report['results'])==1
 x=report['results'][0];l=rq['layout'];m=rq['mode'];pr=rq['pressure_mib'];key=(l,m,pr);assert key not in seen;seen.add(key)
 prev=next(z for z in prior['rows'] if (z['layout'],z['mode'],z['pressure'])==key)
 assert (x['reads'],x['transport'],x['peakPartial'])==(prev['reads'],prev['transport'],prev['partial'])
 assert x['runtimeFrames']==x['shadowMatches']==33 and x['domFrames']==(33 if m=='baseline' else 0)
 fixture=p/'layouts'/l;cfg=load(fixture/'fixture-config.json');oracle=load(fixture/'oracle.json');ev=x['receipt'];assert rq['catalog']==cfg['binding']['catalog'] and rq['source']==cfg['binding']['source'] and rq['module']==cfg['binding']['kernel']
 assert rq['oracle']==sha(fixture/'oracle.json') and rq['manifest']==sha(fixture/'manifest.json')
 assert len(ev['payload']['records'])==33 and ev['payload']['dropped']==0 and all(z['comparison']=='match' and z['outcome']=='committed' and z['canonicalIds']==v['state']['partitions']['resident'] for z,v in zip(ev['payload']['records'],oracle['frames'][3]))
 record.update(layout=l,mode=m,pressure=pr,catalog=rq['catalog'],source=rq['source'],batch=ev['sha256'],runtime_frames=33,dom_frames=x['domFrames'],transport=x['transport'],partial=x['peakPartial'],rss=rr['peak_sampled_group_rss_bytes'],membership_checks=sum(z['membership_checked'] for z in s),browser_receipt=sha(f/'receipt.json'))
 groups[l].append((record,ev));rows.append(record)
assert len(rows)==8 and len(controls)==3
for l,arms in groups.items():
 f=p/'layouts'/l;cfg=load(f/'fixture-config.json')['binding'];source=f/'spatial.sgj';before=sha(source)
 out=p/f'native-{l}';out.mkdir();db=out/'observations.sgj';anchor=out/'anchor.json'
 subprocess.run([str(native/'sensorgraft'),'journal-init',str(db),'turing_observation','turing_observation_v1','1'],check=True,capture_output=True)
 anchor.write_bytes(subprocess.check_output([str(native/'sensorgraft'),'journal-anchor',str(db)]))
 for r,e in arms:
  v=out/(r['label']+'.json');v.write_text(json.dumps(e))
  z=json.loads(subprocess.check_output([str(native/'sg_turing_observation'),'publish',str(db),str(anchor),str(source),str(f/'anchor1.json'),str(v),e['sha256'],cfg['kernel'],cfg['catalog'],cfg['source']],timeout=20));assert z['committed']==33 and not z['reused'] and not z['execution_authorized'];anchor.write_text(json.dumps(z['anchor']))
 j=sha(db)
 for r,e in arms:
  z=json.loads(subprocess.check_output([recover,str(db),str(anchor),str(source),str(f/'anchor1.json'),e['sha256'],cfg['kernel'],cfg['catalog'],cfg['source']],timeout=20,stderr=subprocess.DEVNULL));assert z==e;r['journal']=j
 assert sha(db)==j and sha(source)==before
d=p/'kernel-runs/xzbaseline0';orig=[load(d/(k+'.json')) for k in ['request','before','after','result']];props=dict(x.split('=',1) for x in (d/'properties.txt').read_text().splitlines())
for name,i,k,v in [('changed group',2,'cgroup','wrong'),('changed limit',2,'memory.max','0'),('swap enabled',2,'memory.swap.max','1'),('task limit changed',2,'pids.max','1'),('cleanup false',3,'scope_removed',False),('execution authority',3,'execution_authorized',True),('OOM in successful run',2,'memory.events.local','low 0\nhigh 0\nmax 1\noom 1\noom_kill 1\noom_group_kill 1')]:
 args=copy.deepcopy(orig);args[i][k]=v
 try:verify(*args,props)
 except AssertionError:mutations.append(name)
 else:raise AssertionError(name)
summary=dict(status='PASS',browser_arms=8,scope_cleanup=11,controls=controls,rows=rows,runtime_frames=264,dom_frames=132,native_recoveries=8,native_records=264,membership_checks=sum(r['membership_checks'] for r in rows),receipt_mutations=mutations,source_authenticated=False,execution_authorized=False,admission='HOLD')
(p/'qualification.json').write_text(json.dumps(summary,indent=2)+'\n')
print({k:v for k,v in summary.items() if k not in ['controls','rows']})
for r in rows:print(r['label'],r['kernel_peak'],r['rss'],r['pids_peak'],r['membership_checks'],r['transport'])
