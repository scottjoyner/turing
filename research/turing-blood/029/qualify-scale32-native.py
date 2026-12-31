import json,hashlib,pathlib,subprocess,os
p=pathlib.Path.cwd();b=json.loads((p/'fixture/fixture-config.json').read_text())['binding']
sha=lambda f:hashlib.sha256(f.read_bytes()).hexdigest()
native=pathlib.Path(os.environ['TURING_029_NATIVE']);tool=str(native/'sensorgraft');consumer=str(native/'sg_turing_observation')
source=p/'fixture/spatial.sgj';old=sha(source);results=[]
for session in [1,2]:
 d=p/f'native-{session}';d.mkdir();db=d/'observations.sgj';a=d/'anchor.json'
 subprocess.run([tool,'journal-init',str(db),'turing_observation','turing_observation_v1','1'],check=True)
 a.write_bytes(subprocess.check_output([tool,'journal-anchor',str(db)]))
 retained=[]
 for i,row in enumerate(json.loads((p/f'scale-session-{session}.json').read_text())):
  e=row['evidence'];f=d/f'batch-{i:02}.json';f.write_text(json.dumps(e))
  args=[consumer,'publish',str(db),str(a),str(source),str(p/'fixture/anchor1.json'),str(f),e['sha256'],b['kernel'],b['catalog'],b['source']]
  out=json.loads(subprocess.check_output(args,timeout=20));assert out['committed']==39 and not out['reused'] and not out['execution_authorized']
  a.write_text(json.dumps(out['anchor']));retained.append((args,row,out))
 before=sha(db);records=[]
 for args,row,out in retained:
  args[1]='verify';v=json.loads(subprocess.check_output(args,timeout=20));assert v['committed']==39 and v['elapsed_us']==out['elapsed_us']
  records.append(dict(policy=row['policy'],mode=row['mode'],budget=row['budget'],batch=out['batch'],committed=v['committed'],elapsed_us=v['elapsed_us']))
 assert sha(db)==before and sha(source)==old and len(records)==20
 result={'session':session,'batches':20,'observations':780,'native_replays':20,'journal_sha256':before,'anchor':json.loads(a.read_text()),'records':records}
 results.append(result);print(json.dumps({k:v for k,v in result.items() if k!='records'}),flush=True)
out={'status':'PASS','batches':40,'observations':1560,'native_replays':40,'source_unchanged':True,'sessions':results,'execution_authorized':False}
(p/'scale-native.json').write_text(json.dumps(out,indent=2)+'\n')
