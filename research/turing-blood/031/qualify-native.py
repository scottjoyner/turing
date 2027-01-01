import json,hashlib,pathlib,subprocess,os
p=pathlib.Path.cwd();d=p/'layouts/xz';b=json.loads((d/'fixture-config.json').read_text())['binding'];sha=lambda f:hashlib.sha256(f.read_bytes()).hexdigest()
native=pathlib.Path(os.environ['TURING_031_NATIVE']);tool=str(native/'sensorgraft');consumer=str(native/'sg_turing_observation')
source=d/'spatial.sgj';old=sha(source);db=p/'xz-observations.sgj';anchor=p/'xz-observation-anchor.json';assert not db.exists()
subprocess.run([tool,'journal-init',str(db),'turing_observation','turing_observation_v1','1'],check=True)
anchor.write_bytes(subprocess.check_output([tool,'journal-anchor',str(db)]))
records=[]
for mode in ['baseline','decoded']:
 row=json.loads((p/f'xz-{mode}.json').read_text());e=row['evidence'];f=p/f'xz-batch-{mode}.json';f.write_text(json.dumps(e))
 args=[consumer,'publish',str(db),str(anchor),str(source),str(d/'anchor1.json'),str(f),e['sha256'],b['kernel'],b['catalog'],b['source']]
 r=json.loads(subprocess.check_output(args,timeout=20));assert r['committed']==39 and not r['reused'] and not r['execution_authorized']
 anchor.write_text(json.dumps(r['anchor']));records.append((mode,args,r))
before=sha(db);out=[]
for mode,args,r in records:
 args[1]='verify';v=json.loads(subprocess.check_output(args,timeout=20));assert v['committed']==39 and v['elapsed_us']==r['elapsed_us']
 out.append(dict(mode=mode,batch=r['batch'],committed=39,elapsed_us=v['elapsed_us']))
assert before==sha(db) and old==sha(source)
(p/'native-result.json').write_text(json.dumps(dict(status='PASS',batches=2,observations=78,replays=2,source_unchanged=True,source_sha256=old,journal_sha256=before,records=out,execution_authorized=False),indent=2)+'\n')
print((p/'native-result.json').read_text())
