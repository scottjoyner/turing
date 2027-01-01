import hashlib,json,pathlib,subprocess,collections,copy
p=pathlib.Path.cwd();sha=lambda b:hashlib.sha256(b).hexdigest()
load=lambda f:json.loads(f.read_bytes())
native=pathlib.Path('/home/scott/turing-blood-027.zMfTmf/native-target/debug')
recover='/home/scott/turing-blood-030b.HbuAXH/native-target/debug/sg_turing_recover'
old=load(pathlib.Path('/nas/fileserver/shared-knowledge/50-Research/Blood/TURING-BLOOD-035-TWO-DEPTH-BROWSER-20261231/qualification.json'))
def validate(d,q,r,s,report):
 assert q['served_sha256']==sha((d/'served-inventory.json').read_bytes())
 assert load(d/'served-inventory.json')['/arm.mjs']==sha((d/'served-arm.mjs').read_bytes())
 assert r['request_sha256']==sha((d/'request.json').read_bytes())
 assert r['samples_sha256']==sha((d/'samples.json').read_bytes())
 assert s and len(s)==r['sample_count'] and all(a['elapsed_ms']<=b['elapsed_ms'] for a,b in zip(s,s[1:]))
 assert r['elapsed_ms']==s[-1]['elapsed_ms'] and r['peak_sampled_group_rss_bytes']==max(x['rss_bytes'] for x in s)
 assert r['cleanup'] and not r['execution_authorized'] and not r['source_authenticated'] and not q['execution_authorized']
 if r['outcome']=='REVIEW':
  assert r['reason']=='completed' and report and r['report_sha256']==sha((d/'report.json').read_bytes())
  assert r['peak_sampled_group_rss_bytes']<=q['rss_limit_bytes'] and r['elapsed_ms']<=q['deadline_ms']
  assert report['status']=='PASS' and report['allocationIntegrity'] and report['pressureMiB']==q['pressure_mib'] and len(report['results'])==1
  x=report['results'][0];assert (x['layout'],x['cap'],x['mode'])==(q['layout'],q['cap'],q['mode'])
 else:
  assert r['outcome']=='HOLD' and report is None and r['report_sha256'] is None
  assert (r['reason']=='rss_sample_limit' and r['peak_sampled_group_rss_bytes']>q['rss_limit_bytes']) or (r['reason']=='deadline' and r['elapsed_ms']>q['deadline_ms'])
groups=collections.defaultdict(list);controls=[];rows=[];seen=set()
for d in sorted((p/'runs').iterdir()):
 q,r,s=[load(d/f'{n}.json') for n in ['request','receipt','samples']];report=load(d/'report.json') if (d/'report.json').exists() else None
 validate(d,q,r,s,report)
 f=p/'layouts'/q['layout'];cfg=load(f/'fixture-config.json');assert (q['catalog'],q['source'],q['module'],q['oracle'],q['manifest'])==(cfg['binding']['catalog'],cfg['binding']['source'],cfg['binding']['kernel'],cfg['oracleHash'],cfg['manifestFileHash'])
 assert sha((f/'oracle.json').read_bytes())==q['oracle'] and sha((f/'manifest.json').read_bytes())==q['manifest']
 if r['outcome']=='HOLD':
  controls.append(dict(label=d.name,reason=r['reason'],peak=r['peak_sampled_group_rss_bytes'],elapsed_ms=r['elapsed_ms'],cleanup=r['cleanup']));continue
 x=report['results'][0];key=(q['pressure_mib'],q['layout'],q['mode']);assert key not in seen;seen.add(key)
 prev=next(a for a in old['rows'] if (a['pressure'],a['layout'],a['cap'],a['mode'])==(key[0],key[1],8,key[2]))
 assert (x['reads'],x['transport'],x['peakPartial'],x['peakCache'])==(prev['reads'],prev['transport'],prev['partial'],prev['cache'])
 e=x['receipt'];assert len(e['payload']['records'])==33 and e['payload']['dropped']==0 and x['shadowMatches']==x['runtimeFrames']==33
 assert x['domFrames']==(33 if q['mode']=='baseline' else 0) and x['retentionControls']==(1 if q['mode']=='baseline' else 0)
 assert all(a['comparison']=='match' and a['outcome']=='committed' and a['canonicalIds']==b['state']['partitions']['resident'] for a,b in zip(e['payload']['records'],load(f/'oracle.json')['frames'][3]))
 assert sha(json.dumps(e['payload'],separators=(',',':')).encode())==e['sha256']
 groups[q['layout']].append((d,q,r,x,e,report))
assert len(seen)==8 and len(controls)==2
for l,arms in groups.items():
 f=p/'layouts'/l;cfg=load(f/'fixture-config.json')['binding'];source=f/'spatial.sgj';before=sha(source.read_bytes())
 out=p/f'native-{l}';out.mkdir();db=out/'observations.sgj';anchor=out/'anchor.json'
 subprocess.run([str(native/'sensorgraft'),'journal-init',str(db),'turing_observation','turing_observation_v1','1'],check=True,capture_output=True)
 anchor.write_bytes(subprocess.check_output([str(native/'sensorgraft'),'journal-anchor',str(db)]))
 for d,q,r,x,e,report in arms:
  b=out/f'{d.name}.json';b.write_text(json.dumps(e));v=load(b)
  z=json.loads(subprocess.check_output([str(native/'sg_turing_observation'),'publish',str(db),str(anchor),str(source),str(f/'anchor1.json'),str(b),v['sha256'],cfg['kernel'],cfg['catalog'],cfg['source']],timeout=20));assert z['committed']==33 and not z['reused'] and not z['execution_authorized'];anchor.write_text(json.dumps(z['anchor']))
 j=sha(db.read_bytes())
 for d,q,r,x,e,report in arms:
  z=json.loads(subprocess.check_output([recover,str(db),str(anchor),str(source),str(f/'anchor1.json'),e['sha256'],cfg['kernel'],cfg['catalog'],cfg['source']],timeout=20,stderr=subprocess.DEVNULL));assert z==e
  rows.append(dict(label=d.name,layout=l,mode=q['mode'],pressure=q['pressure_mib'],rss=r['peak_sampled_group_rss_bytes'],elapsed_ms=r['elapsed_ms'],reads=x['reads'],transport=x['transport'],partial=x['peakPartial'],runtime_frames=x['runtimeFrames'],dom_frames=x['domFrames'],catalog=q['catalog'],source=q['source'],batch=e['sha256'],journal=j,supervisor_receipt=sha((d/'receipt.json').read_bytes()),webgl=report['webglAvailable']))
 assert sha(db.read_bytes())==j and sha(source.read_bytes())==before
# Negative receipt verification controls, deliberately edit only temporary in-memory objects.
d=p/'runs/xzbase0';q,r,s=[load(d/f'{n}.json') for n in ['request','receipt','samples']];report=load(d/'report.json');neg=[]
for label,change in [('wrong report pin',lambda r:r.update(report_sha256='0'*64)),('wrong sample pin',lambda r:r.update(samples_sha256='0'*64)),('wrong request pin',lambda r:r.update(request_sha256='0'*64)),('authority escalation',lambda r:r.update(execution_authorized=True)),('cleanup failure',lambda r:r.update(cleanup=False)),('false RSS peak',lambda r:r.update(peak_sampled_group_rss_bytes=0)),('false deadline',lambda r:r.update(elapsed_ms=0))]:
 m=copy.deepcopy(r);change(m)
 try:validate(d,q,m,s,report)
 except AssertionError:neg.append(label)
 else:raise AssertionError(label)
result=dict(status='PASS',review_arms=len(rows),runtime_frames=sum(x['runtime_frames'] for x in rows),dom_frames=sum(x['dom_frames'] for x in rows),native_recoveries=len(rows),native_records=sum(x['runtime_frames'] for x in rows),matched_prior_counters=len(rows),invalid_pin_dom_controls=sum(x['dom_frames']>0 for x in rows),stop_controls=controls,receipt_mutations=neg,rows=rows,execution_authorized=False,source_authenticated=False,admission='HOLD')
(p/'qualification.json').write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps(result,indent=2))
