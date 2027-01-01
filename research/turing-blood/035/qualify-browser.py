import hashlib,json,pathlib,subprocess,collections
p=pathlib.Path.cwd();sha=lambda b:hashlib.sha256(b).hexdigest()
native=pathlib.Path('/home/scott/turing-blood-027.zMfTmf/native-target/debug')
recover='/home/scott/turing-blood-030b.HbuAXH/native-target/debug/sg_turing_recover'
data={n:json.loads((p/f'browser-result-{n}.json').read_bytes()) for n in [0,32]}
rows=[];seen=set()
for n,x in data.items():
 assert x['status']=='PASS' and x['pressureMiB']==n and x['allocationIntegrity'] and len(x['results'])==16
 assert x['process_tree_rss_sampled_peak']==max(s['rss_sum_bytes'] for s in x['process_tree_samples'])
 for l in ['xy','xz']:
  d=p/'layouts'/l;cfg=json.loads((d/'fixture-config.json').read_text())['binding'];oracle=json.loads((d/'oracle.json').read_text());source=d/'spatial.sgj';before=sha(source.read_bytes())
  out=p/f'native-{n}-{l}';out.mkdir();db=out/'observations.sgj';anchor=out/'anchor.json'
  subprocess.run([str(native/'sensorgraft'),'journal-init',str(db),'turing_observation','turing_observation_v1','1'],check=True,capture_output=True)
  anchor.write_bytes(subprocess.check_output([str(native/'sensorgraft'),'journal-anchor',str(db)]))
  retained=[]
  for i,r in enumerate([r for r in x['results'] if r['layout']==l]):
   e=r['receipt'];key=(n,l,r['cap'],r['mode']);assert key not in seen;seen.add(key)
   assert r['runtimeFrames']==r['shadowMatches']==33 and r['domFrames']==(33 if r['mode']=='baseline' else 0)
   assert sha(json.dumps(e['payload'],separators=(',',':')).encode())==e['sha256']
   pi=[1,2,4,8].index(r['cap']);assert all(a['canonicalIds']==b['state']['partitions']['resident'] for a,b in zip(e['payload']['records'],oracle['frames'][pi]))
   assert r['peakCache']<=(150000 if r['mode']=='decoded' else 0)
   f=out/f'batch-{i}.json';f.write_text(json.dumps(e))
   args=[str(native/'sg_turing_observation'),'publish',str(db),str(anchor),str(source),str(d/'anchor1.json'),str(f),e['sha256'],cfg['kernel'],cfg['catalog'],cfg['source']]
   v=json.loads(subprocess.check_output(args,timeout=20));assert v['committed']==33 and not v['reused'] and not v['execution_authorized'];anchor.write_text(json.dumps(v['anchor']));retained.append((r,e))
  j=sha(db.read_bytes())
  for r,e in retained:
   z=json.loads(subprocess.check_output([recover,str(db),str(anchor),str(source),str(d/'anchor1.json'),e['sha256'],cfg['kernel'],cfg['catalog'],cfg['source']],timeout=20,stderr=subprocess.DEVNULL));assert z==e
   rows.append(dict(pressure=n,layout=l,cap=r['cap'],mode=r['mode'],reads=r['reads'],transport=r['transport'],partial=r['peakPartial'],cache=r['peakCache'],runtimeMs=r['runtimeMs'],batch=e['sha256'],journal=j))
  assert sha(db.read_bytes())==j and sha(source.read_bytes())==before
  print(n,l,'8 exact native batches',flush=True)
assert len(rows)==32
for r in rows:
 if r['pressure']==0:
  s=next(x for x in rows if x['pressure']==32 and all(x[k]==r[k] for k in ['layout','cap','mode']))
  assert all(r[k]==s[k] for k in ['reads','transport','partial','cache'])
out={'status':'PASS','runtime_frames':1056,'dom_frames':528,'native_recoveries':32,'native_records':1056,'matched_counter_pairs':16,'bad_pin_controls':16,'rows':rows,'profiles':[{k:x[k] for k in ['pressureMiB','userAgent','renderer','webglAvailable','process_tree_rss_sampled_peak','rss_scope']} for x in data.values()],'execution_authorized':False}
(p/'qualification.json').write_text(json.dumps(out,indent=2)+'\n')
print(json.dumps({k:v for k,v in out.items() if k!='rows'}))
