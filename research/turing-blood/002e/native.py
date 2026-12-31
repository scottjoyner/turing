import json,hashlib,pathlib,subprocess,os
w=pathlib.Path(os.environ['TURING_002E_ROOT']);bins=w/'bins';cfg=json.loads((w/'fixture/fixture-config.json').read_text());b=cfg['binding'];source=w/'fixture/spatial.sgj';sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest();old=sha(source);results=[];index=[]
for session in (1,2):
 d=w/f'native-{session}';d.mkdir();db=d/'observations.sgj';a=d/'anchor.json';tool=bins/'sensorgraft';consumer=bins/'sg_turing_observation';recover=bins/'sg_turing_recover';subprocess.run([tool,'journal-init',db,'turing_observation','turing_observation_v1','1'],check=True);a.write_bytes(subprocess.check_output([tool,'journal-anchor',db]));rows=json.loads((w/'evidence'/f'session-{session}.json').read_bytes());assert len(rows)==12;stored=[]
 for i,r in enumerate(rows):
  e=r['evidence'];f=d/f'batch-{i:02}.json';f.write_text(json.dumps(e));pins=[e['sha256'],b['kernel'],b['catalog'],b['source']];out=json.loads(subprocess.check_output([consumer,'publish',db,a,source,w/'fixture/anchor1.json',f,*pins],timeout=20));assert out['committed']==39 and not out['reused'] and not out['execution_authorized'];a.write_text(json.dumps(out['anchor']));stored.append((r,pins,out))
 before=sha(db)
 for r,pins,out in stored:
  v=subprocess.run([recover,db,a,source,w/'fixture/anchor1.json',*pins],capture_output=True,check=True,timeout=20);assert json.loads(v.stdout)==r['evidence'];assert r['peakPartial']==max(x['stage']+x['cache']+x['frame'] for x in r['samples']);assert r['maxRssBytes']>=max(x['memory']['rss'] for x in r['samples']);index.append(dict(session=session,pressure=r['pressureBytes'],policy=r['policy'],mode=r['mode'],budget=r['budget'],reads=r['reads'],transport=r['bytes'],decodes=r['decodes'],partial=r['peakPartial'],rss=r['maxRssBytes'],batch=pins[0]))
 assert sha(db)==before and sha(source)==old;results.append(dict(session=session,batches=len(stored),observations=39*len(stored),journal_sha256=before,anchor=json.loads(a.read_text())))
(w/'evidence/native.json').write_text(json.dumps(results,indent=2)+'\n');print('native publish and recover',sum(x['batches'] for x in results),'batches',sum(x['observations'] for x in results),'records');
for pressure in (0,16777216):
 raw=dict(schema='turing.xz-memory-review.v1',catalog=b['catalog'],source=b['source'],module=b['kernel'],pressure=pressure,rows=[{k:v for k,v in r.items() if k!='pressure'} for r in index if r['pressure']==pressure],measurement_authenticated=False);(w/'evidence'/f'index-{pressure}.json').write_text(json.dumps(raw,separators=(',',':')))
