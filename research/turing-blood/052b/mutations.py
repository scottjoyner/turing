import pathlib,json,subprocess,time
p=pathlib.Path.cwd();b='/home/scott/blood-002.8zpYOi/isolated-home/.blood/toolchains/v0.0.26/blood';core=p/'project/shared/core.blood';original=core.read_text()
def run(db,label):
 t=time.perf_counter_ns();r=subprocess.run(['nice','-n','10',b,'--db',str(p/db),'--json','test','--offline'],cwd=p/'project',capture_output=True,text=True,timeout=45)
 x=json.loads(r.stdout);(p/'evidence'/f'{label}.json').write_text(r.stdout);(p/'evidence'/f'{label}.stderr').write_text(r.stderr)
 return dict(exit=r.returncode,passed=x['passed'],failed=x['failed'],cached=x['cached'],ms=(time.perf_counter_ns()-t)/1e6,outcomes={c['name']:c['observation']['stop'] for c in x['choices']})
results=[]
try:
 for label,old,new in [('authority-omission','flags == 0','flags <= 15'),('reason-omission','reasons == 63','reasons <= 63'),('shape-omission','shape == 1','shape <= 1'),('memory-boundary','mem <= 51539607552','mem < 51539607552')]:
  assert old in original;core.write_text(original.replace(old,new))
  a=run('blood-store',label+'-warm');f=run('fresh-'+label,label+'-fresh')
  assert a['exit']==f['exit']==1 and a['failed']>0 and all(a[k]==f[k] for k in ('passed','failed','outcomes'))
  core.write_text(original);restored=run('blood-store',label+'-restore')
  assert restored['exit']==0 and restored['passed']==1100 and restored['failed']==0
  results.append(dict(control=label,warm={k:v for k,v in a.items() if k!='outcomes'},fresh={k:v for k,v in f.items() if k!='outcomes'},restored={k:v for k,v in restored.items() if k!='outcomes'},named_outcome_parity=True))
finally:core.write_text(original)
(p/'evidence/mutations.json').write_text(json.dumps(results,indent=2)+'\n');print(json.dumps(results))
