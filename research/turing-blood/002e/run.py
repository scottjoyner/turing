import pathlib,os,json,subprocess,sys
w=pathlib.Path(os.environ['TURING_002E_ROOT']);repo=pathlib.Path.cwd();cases=[(pi,mode,budget,pressure) for pi in (2,3) for mode,budget in [('baseline',0),('encoded',150000),('decoded',150000)] for pressure in (0,16777216)]
for session in (1,2):
 rows=[]
 for pi,mode,budget,pressure in (cases if session==1 else cases[::-1]):
  env=dict(os.environ,TURING_002E_PRESSURE=str(pressure));v=json.loads(subprocess.check_output(['node',str(repo/'research/turing-blood/002e/bench.mjs'),str(pi),mode,str(budget)],env=env,timeout=30));v['session']=session;assert v['frames']==39 and v['pressureBytes']==pressure;rows.append(v);print(session,v['policy'],mode,pressure,v['bytes'],v['decodes'],v['peakPartial'],v['maxRssBytes'],round(v['workMs'],2),flush=True)
 (w/'evidence'/f'session-{session}.json').write_text(json.dumps(rows,separators=(',',':'))+'\n')
