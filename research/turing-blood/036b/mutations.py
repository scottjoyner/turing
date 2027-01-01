import json,pathlib,subprocess,time
p=pathlib.Path.cwd();b='/home/scott/blood-002.8zpYOi/isolated-home/.blood/toolchains/v0.0.26/blood'
core=p/'project/shared/core.blood';original=core.read_text();rows=[]
def run(db,label):
 t=time.perf_counter_ns();r=subprocess.run(['nice','-n','10',b,'--db',str(p/db),'--json','test','--offline'],cwd=p/'project',capture_output=True,text=True,timeout=45)
 dt=(time.perf_counter_ns()-t)/1e6
 (p/'evidence'/f'{label}.json').write_text(r.stdout);(p/'evidence'/f'{label}.stderr').write_text(r.stderr)
 x=json.loads(r.stdout);return dict(exit=r.returncode,passed=x['passed'],failed=x['failed'],ms=dt,cached=x['cached'],outcomes={c['name']:c['observation']['stop'] for c in x['choices']})
try:
 for label,old,new in [('floor-omission','if f > l6','if false'),('rss-omission','if d > l4','if false'),('strict-transport','a > l1','a >= l1')]:
  assert old in original;core.write_text(original.replace(old,new))
  warm=run('blood-store','final-'+label+'-warm');fresh=run('final-fresh-'+label,'final-'+label+'-fresh')
  assert all(warm[k]==fresh[k] for k in ('exit','passed','failed','outcomes')) and warm['exit']!=0 and warm['failed']>0,label
  rows.append(dict(control=label,warm={k:v for k,v in warm.items() if k!='outcomes'},fresh={k:v for k,v in fresh.items() if k!='outcomes'},named_outcome_parity=True))
  core.write_text(original);restored=run('blood-store','final-'+label+'-restore');assert restored['exit']==0 and restored['passed']==876 and restored['failed']==0;rows[-1]['restored']={k:v for k,v in restored.items() if k!='outcomes'}
finally:core.write_text(original)
(p/'evidence/mutations.json').write_text(json.dumps(rows,indent=2)+'\n');print(json.dumps(rows))
