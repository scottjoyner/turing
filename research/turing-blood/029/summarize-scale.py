import json,pathlib,statistics
p=pathlib.Path('.');g=json.loads((p/'fixture/generation.json').read_text());rows=[]
for session in [1,2]:
 rows+=json.loads((p/f'scale-session-{session}.json').read_text())
assert len(rows)==40 and all(r['frames']==39 for r in rows)
result=[]
for policy in [1,2,4,8]:
 for mode,budget in [('baseline',0),('encoded',15000),('decoded',15000),('encoded',150000),('decoded',150000)]:
  a=[r for r in rows if (r['policy'],r['mode'],r['budget'])==(policy,mode,budget)]
  assert len(a)==2
  for k in ['reads','bytes','logical','decodes','peakStage','peakCache','peakFrame','peakRetained','peakPartial','triangles']:assert a[0][k]==a[1][k],(policy,mode,k)
  result.append(dict(policy=policy,mode=mode,budget=budget,**{k:a[0][k] for k in ['reads','bytes','logical','decodes','peakStage','peakCache','peakFrame','peakRetained','peakPartial','triangles']},workMs=[r['workMs'] for r in a],maxRssBytes=[r['maxRssBytes'] for r in a],sampleMax={k:max(r['sampleMax'][k] for r in a) for k in a[0]['sampleMax']}))
out={'status':'PASS','generation':g,'frames':1560,'arms':40,'rows':result,'maxRssBytes':max(r['maxRssBytes'] for r in rows),'maxPartial':max(r['peakPartial'] for r in rows),'scope':'partial payload = staging decoded estimate + retained cache + one returned frame; excludes other allocations; sampled process memory and OS RSS HWM include process startup, verification and runtime overhead'}
(p/'scale-summary.json').write_text(json.dumps(out,indent=2)+'\n')
for r in result: print(r['policy'],r['mode'],r['budget'],r['reads'],r['bytes'],r['decodes'],r['triangles'],r['peakStage'],r['peakCache'],r['peakFrame'],r['peakPartial'],[round(x,1) for x in r['workMs']],[round(x/1048576,1) for x in r['maxRssBytes']])
print('max rss',out['maxRssBytes'],'max partial',out['maxPartial'])
