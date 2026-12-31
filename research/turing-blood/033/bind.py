import pathlib,subprocess,json,hashlib
p=pathlib.Path.cwd();sha=lambda b:hashlib.sha256(b).hexdigest();compact=lambda x:json.dumps(x,separators=(',',':')).encode()
a=json.load(open('layout-first.json'));b=json.load(open('layout-reverse.json'));assert a['coverage']==b['coverage']
native=pathlib.Path('/home/scott/turing-blood-027.zMfTmf/native-target/debug')
recover='/home/scott/turing-blood-030b.HbuAXH/native-target/debug/sg_turing_recover'
rows=[]
for l in ['xy','xz']:
 d=p/(l+'-root')/'fixture';cfg=json.loads((d/'fixture-config.json').read_text())['binding'];source=d/'spatial.sgj';source_hash=sha(source.read_bytes())
 for s in [1,2]:
  raw=(p/f'fresh-{s}.json').read_bytes();r=[x for x in json.loads(raw) if x['layout']==l];assert len(r)==8
  out=p/f'native-{l}-{s}';out.mkdir();db=out/'observations.sgj';anchor=out/'anchor.json'
  subprocess.run([str(native/'sensorgraft'),'journal-init',str(db),'turing_observation','turing_observation_v1','1'],check=True,capture_output=True)
  anchor.write_bytes(subprocess.check_output([str(native/'sensorgraft'),'journal-anchor',str(db)]))
  retained=[]
  for i,x in enumerate(r):
   e=x['evidence'];f=out/f'batch-{i}.json';f.write_text(json.dumps(e))
   args=[str(native/'sg_turing_observation'),'publish',str(db),str(anchor),str(source),str(d/'anchor1.json'),str(f),e['sha256'],cfg['kernel'],cfg['catalog'],cfg['source']]
   v=json.loads(subprocess.check_output(args,timeout=20));assert v['committed']==31 and not v['execution_authorized'];anchor.write_text(json.dumps(v['anchor']));retained.append((x,e,v))
  j=sha(db.read_bytes())
  for x,e,v in retained:
   z=json.loads(subprocess.check_output([recover,str(db),str(anchor),str(source),str(d/'anchor1.json'),e['sha256'],cfg['kernel'],cfg['catalog'],cfg['source']],timeout=20));assert z==e and len(e['payload']['records'])==31
   q=[y for y in a['coverage'] if y['name']==l and y['n']==x['policy']];assert len(q)==31
   assert all(y['ids']==z['canonicalIds'] for y,z in zip(q,e['payload']['records']))
   assert all(y['visible']>0 and 0<=y['depthMatches']<=y['visible'] for y in q)
   samples=x['samples'];assert x['peakPartial']==max(y['stage']+y['cache']+y['frame'] for y in samples)
   assert x['maxRssBytes']>=max(y['memory']['rss'] for y in samples)
   total=sum(y['depthMatches'] for y in q);den=sum(y['visible'] for y in q);floor=min(y['depthMatches']*10000//y['visible'] for y in q)
   rows.append(dict(layout=l,policy=x['policy'],mode=x['mode'],session=s,transport=x['bytes'],decodes=x['decodes'],partial=x['peakPartial'],rss=x['maxRssBytes'],quality=total*10000//den,floor=floor,batch=e['sha256'],report=sha(raw),journal=j,catalog=cfg['catalog']))
  assert sha(db.read_bytes())==j and sha(source.read_bytes())==source_hash
  print(l,s,'8 batches 248 exact recovered records',flush=True)
assert len(rows)==32
(p/'policy-input.json').write_bytes(compact(dict(schema='turing.quality-policy.v1',rows=rows,coverage_sha256=sha((p/'layout-first.json').read_bytes()),execution_authorized=False,source_authenticated=False)))
