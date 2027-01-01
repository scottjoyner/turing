import hashlib,json,pathlib,subprocess
p=pathlib.Path.cwd()
native=pathlib.Path('/home/scott/turing-blood-027.zMfTmf/native-target/debug')
recover='/home/scott/turing-blood-030b.HbuAXH/native-target/debug/sg_turing_recover'
sha=lambda b:hashlib.sha256(b).hexdigest()
def invoke(exe,*args):
 return subprocess.check_output([str(exe),*map(str,args)],timeout=20)
report=json.loads((p/'browser-result.json').read_bytes());assert report['status']=='PASS'
summary=[]
for l in ('xy','xz'):
 d=p/'layouts'/l;cfg=json.loads((d/'fixture-config.json').read_text())['binding']
 oracle=json.loads((d/'oracle.json').read_text());source=d/'spatial.sgj'
 source_pin=sha(source.read_bytes())
 out=p/f'native-browser-{l}';out.mkdir();db=out/'observations.sgj';anchor=out/'anchor.json'
 invoke(native/'sensorgraft','journal-init',db,'turing_observation','turing_observation_v1','1')
 anchor.write_bytes(invoke(native/'sensorgraft','journal-anchor',db))
 kept=[]
 for i,r in enumerate(x for x in report['results'] if x['layout']==l):
  assert r['cap']==oracle['policies'][i]['maxPartitions']
  e=r['receipt'];records=e['payload']['records'];assert len(records)==len(oracle['frames'][i])
  for a,b in zip(records,oracle['frames'][i]):
   assert a['canonicalIds']==b['state']['partitions']['resident'] and a['candidateIds']==a['canonicalIds']
  f=out/f'batch-{i}.json';f.write_text(json.dumps(e))
  v=json.loads(invoke(native/'sg_turing_observation','publish',db,anchor,source,d/'anchor1.json',f,e['sha256'],cfg['kernel'],cfg['catalog'],cfg['source']))
  assert v['committed']==len(records) and not v['execution_authorized'] and not v['verdict_reuse_authorized']
  (out/f'publication-{i}.json').write_text(json.dumps(v));anchor.write_text(json.dumps(v['anchor']));kept.append(e)
 j=sha(db.read_bytes())
 for i,e in enumerate(kept):
  z=json.loads(invoke(recover,db,anchor,source,d/'anchor1.json',e['sha256'],cfg['kernel'],cfg['catalog'],cfg['source']))
  assert z==e
  (out/f'recovery-{i}.json').write_text(json.dumps(z))
 assert sha(db.read_bytes())==j and sha(source.read_bytes())==source_pin
 summary.append(dict(layout=l,batches=len(kept),records=sum(len(x['payload']['records']) for x in kept),journal_sha256=j,source_sha256=source_pin,execution_authorized=False))
(p/'native-summary.json').write_text(json.dumps(summary,indent=2)+'\n')
print(json.dumps(summary))
