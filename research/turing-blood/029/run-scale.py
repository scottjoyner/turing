import pathlib,subprocess,json,os,hashlib
p=pathlib.Path.cwd();repo=pathlib.Path(os.environ['TURING_029_REPO']).resolve();rows=[]
arms=[(i,m,b) for i in range(4) for m,b in [('baseline',0),('encoded',15000),('decoded',15000),('encoded',150000),('decoded',150000)]]
for session in [1,2]:
 for i,m,b in arms if session==1 else list(reversed(arms)):
  args=['node',str(repo/'research/turing-blood/029/scale32-bench.mjs'),str(i),m,str(b)]
  r=subprocess.run(args,cwd=repo,capture_output=True,timeout=20,check=True,env={**os.environ,'TURING_029_ROOT':str(p)})
  x=json.loads(r.stdout);assert x['frames']==39 and x['budget']==b
  x['session']=session;rows.append(x)
  print(session,x['policy'],m,b,'reads',x['reads'],'bytes',x['bytes'],'workMs',round(x['workMs'],2),'peakPartial',x['peakPartial'],'maxRssBytes',x['maxRssBytes'],flush=True)
 (p/f'scale-session-{session}.json').write_text(json.dumps([r for r in rows if r['session']==session],indent=2)+'\n')
assert len(rows)==40
