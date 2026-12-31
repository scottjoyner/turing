import pathlib,subprocess,json,os
p=pathlib.Path.cwd();arms=[(l,i,m,b) for l in ['xy','xz'] for i in range(4) for m,b in [('baseline',0),('decoded',150000)]]
for s in [1,2]:
 rows=[]
 for l,i,m,b in arms if s==1 else reversed(arms):
  r=subprocess.run(['node','research/turing-blood/029/scale32-bench-033.mjs',str(i),m,str(b)],cwd=p/'turing',env={**os.environ,'TURING_029_ROOT':str(p/(l+'-root'))},capture_output=True,check=True,timeout=20)
  x=json.loads(r.stdout);assert x['frames']==39 and x['policy']==[1,2,4,8][i];x.update(layout=l,session=s);rows.append(x)
  print(s,l,x['policy'],m,x['reads'],x['bytes'],x['maxRssBytes'],flush=True)
 (p/f'fresh-{s}.json').write_text(json.dumps(rows,indent=2)+'\n')
