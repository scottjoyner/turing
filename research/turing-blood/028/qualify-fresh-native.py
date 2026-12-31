import os
import json,hashlib,pathlib,subprocess
p=pathlib.Path.cwd();b=json.loads((p/'fixture/fixture-config.json').read_text())['binding']
sha=lambda f:hashlib.sha256(f.read_bytes()).hexdigest()
source=p/'fixture/spatial.sgj';old=sha(source)
tool=os.environ['TURING_NATIVE_CLI']
native=os.environ['TURING_OBSERVATION_CLI']
db=p/'confidence-observations.sgj';a=p/'observation-anchor.json';assert not db.exists()
subprocess.run([tool,'journal-init',str(db),'turing_observation','turing_observation_v1','1'],check=True)
a.write_bytes(subprocess.check_output([tool,'journal-anchor',str(db)]))
retained=[]
# Qualify single-region 100000-byte holdout arms, all modes and both processes.
for session,name in enumerate(['holdout-first.json','holdout-reverse.json'],1):
 r=json.loads((p/name).read_text())
 for row,e in zip(r['rows'],r['evidence']):
  if row['policy']!=1 or row['budget']!=100000:continue
  assert e['sha256']==row['observation']
  f=p/('batch-'+str(session)+'-'+row['trace']+'-'+str(row['budget'])+'-'+row['mode']+'.json');f.write_text(json.dumps(e))
  args=[native,'publish',str(db),str(a),str(source),str(p/'fixture/anchor1.json'),str(f),e['sha256'],b['kernel'],b['catalog'],b['source']]
  out=json.loads(subprocess.check_output(args,timeout=20));assert out['committed']==39 and not out['reused'] and not out['execution_authorized']
  a.write_text(json.dumps(out['anchor']));retained.append((args,session,row,out))
before=sha(db);records=[]
for args,session,row,out in retained:
 args[1]='verify';v=json.loads(subprocess.check_output(args,timeout=20));assert v['committed']==39 and v['elapsed_us']==out['elapsed_us']
 records.append(dict(session=session,trace=row['trace'],policy=row['policy'],budget=row['budget'],mode=row['mode'],batch=out['batch'],committed=v['committed'],elapsed_us=v['elapsed_us']))
assert sha(db)==before and sha(source)==old and len(records)==24
out={'batches':len(retained),'observations':sum(x['committed'] for x in records),'native_replays':len(retained),'journal_sha256':before,'source_unchanged':True,'anchor':json.loads(a.read_text()),'records':records,'execution_authorized':False}
(p/'confidence-native.json').write_text(json.dumps(out,indent=2)+'\n')
print(json.dumps({k:v for k,v in out.items() if k!='records'}))
