import os
import hashlib,json,pathlib,subprocess,copy
p=pathlib.Path.cwd();q=p/'inputs'
compact=lambda v:json.dumps(v,separators=(',',':')).encode()
sha=lambda b:hashlib.sha256(b).hexdigest()
v=json.loads((q/'confidence-native.json').read_bytes());b=json.loads((q/'fixture/fixture-config.json').read_bytes())['binding']
assert sha((q/'confidence-observations.sgj').read_bytes())==v['journal_sha256']
assert len(v['records'])==24
rows=[]
for session,name in enumerate(['holdout-first.json','holdout-reverse.json'],1):
 raw=(q/name).read_bytes();r=json.loads(raw);assert r['status']=='PASS'
 for row,e in zip(r['rows'],r['evidence']):
  if row['policy']!=1 or row['budget']!=100000:continue
  item=[x for x in v['records'] if (x['session'],x['trace'],x['mode'])==(session,row['trace'],row['mode'])];assert len(item)==1 and item[0]['batch']==e['sha256']==row['observation']
  cmd=[os.environ['TURING_RECOVERY_CLI'],str(q/'confidence-observations.sgj'),str(q/'observation-anchor.json'),str(q/'fixture/spatial.sgj'),str(q/'fixture/anchor1.json'),e['sha256'],b['kernel'],b['catalog'],b['source']]
  run=subprocess.run(cmd,capture_output=True,check=True,timeout=15);env=json.loads(run.stdout);assert env==e
  payload=env['payload'];assert sha(compact(payload))==e['sha256'] and len(payload['records'])==39 and payload['dropped']==0
  assert sum(x['elapsedUs'] for x in payload['records'])==item[0]['elapsed_us']
  desc={'schema':'turing.retained-holdout-context.v1','report_sha256':sha(raw),'batch':e['sha256'],'session':session,'trace':row['trace'],'mode':row['mode'],'catalog':b['catalog'],'module':b['kernel'],'source_anchor':sha((q/'fixture/anchor1.json').read_bytes()),'observation_anchor':sha((q/'observation-anchor.json').read_bytes())}
  identity=sha(compact(desc));idx=len(rows);path=p/'scopes'/str(idx);path.mkdir()
  (path/'descriptor.json').write_bytes(compact(desc));history=[]
  for j,count in enumerate([21,39]):
   pl=copy.deepcopy(payload);pl['records']=pl['records'][:count];pin=sha(compact(pl))
   part={'schema':'turing.shadow-context-partition.v1','authority':'advisory','sourceDigest':pin,'moduleDigest':b['kernel'],'sourceDropped':0,'retainedCount':count,'subsets':[{'manifest':b['catalog'],'module':b['kernel'],'sha256':pin,'payload':pl}],'metrics':{'committed':count,'aborted':0,'observedElapsedUs':sum(x['elapsedUs'] for x in pl['records'])},'execution_authorized':False,'safe_to_skip':[]}
   s=f'source-{j}.json';t=f'partition-{j}.json';(path/s).write_bytes(compact(pl));(path/t).write_bytes(compact(part));history.append({'source':s,'partition':t,'source_pin':pin,'partition_pin':sha(compact(part))})
  def head(h):return sha(('turing/blood/append/v1:'+identity+':'+b['kernel']+':0001:'+b['catalog']+f':{len(h):04}:'+''.join(x['source_pin']+x['partition_pin'] for x in h)).encode())
  z=row['retention'];assert z['prefetchReads']==z['readyPrefetchHits']+z['joinedPrefetchHits']+z['unusedPrefetched']+z['unusedPrefetchEvictions']
  assert z['prefetchBytes']==z['usefulPrefetchBytes']+z['unusedPrefetchHeldBytes']+z['unusedPrefetchEvictedBytes']
  assert z['transport']==z['demandBytes']+z['prefetchBytes']
  rows.append({'id':f'arm-{idx:02}','dir':str(idx),'session':identity,'trace':row['trace'],'mode':row['mode'],'process':session,'module':b['kernel'],'manifest':b['catalog'],'history':history,'heads':[head(history[:i]) for i in range(3)],'source_batch':e['sha256'],'elapsed_us':item[0]['elapsed_us'],'work_us':round((row['workMs']+row['suggestMs'])*1000),'transport':z['transport'],'peak':z['peak'],'ready':z['readyPrefetchHits'],'joined':z['joinedPrefetchHits'],'unused_bytes':z['unusedPrefetchHeldBytes']+z['unusedPrefetchEvictedBytes'],'prefetch':z['prefetchReads'],'misses':row['deadlineMisses']})
assert len(rows)==24
(p/'index.json').write_bytes(compact({'schema':'turing.holdout-coordinated.v1','rows':rows,'execution_authorized':False,'source_authenticated':False}))
print('Recovered exact 24 native envelopes; prepared 48 overlapping snapshots, independent inventory heads')
