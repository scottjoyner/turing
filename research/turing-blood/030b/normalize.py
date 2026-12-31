import hashlib,json,pathlib,subprocess
p=pathlib.Path.cwd();q=p/'inputs';sha=lambda b:hashlib.sha256(b).hexdigest()
def load(f):return json.loads(f.read_bytes())
def compact(v):return json.dumps(v,separators=(',',':')).encode()
cfg=load(q/'fixture/fixture-config.json');b=cfg['binding'];v=load(q/'scale-native.json');summary=load(q/'scale-summary.json')
source=q/'fixture/spatial.sgj';before=sha(source.read_bytes())
assert sha((q/'fixture/retrieved.json').read_bytes())==cfg['manifestFileHash']
assert sha((q/'fixture/oracle.json').read_bytes())==cfg['oracleHash']
assert v['status']=='PASS' and v['observations']==1560 and v['native_replays']==40
rows=[];seen=set()
for session in [1,2]:
 f=q/f'scale-session-{session}.json';raw=f.read_bytes();a=json.loads(raw);assert len(a)==20
 s=v['sessions'][session-1];d=q/f'native-{session}';db=d/'observations.sgj';assert sha(db.read_bytes())==s['journal_sha256']
 for r in a:
  key=(r['policy'],r['mode'],r['budget']);k=(*key,session);assert k not in seen;seen.add(k)
  assert r['session']==session and r['frames']==39
  receipt=next(x for x in s['records'] if (x['policy'],x['mode'],x['budget'])==key)
  e=r['evidence'];assert e['sha256']==receipt['batch'] and sha(compact(e['payload']))==e['sha256']
  x=subprocess.run([str(p/'native-target/debug/sg_turing_recover'),str(db),str(d/'anchor.json'),str(source),str(q/'fixture/anchor1.json'),e['sha256'],b['kernel'],b['catalog'],b['source']],capture_output=True,timeout=20,check=True)
  assert json.loads(x.stdout)==e and len(e['payload']['records'])==39 and e['payload']['dropped']==0
  assert all(z['comparison']=='match' and z['outcome']=='committed' for z in e['payload']['records'])
  assert sum(z['elapsedUs'] for z in e['payload']['records'])==receipt['elapsed_us']
  samples=r['samples'];assert [z['i'] for z in samples]==list(range(39))
  for k2,k3 in [('peakStage','stage'),('peakCache','cache'),('peakFrame','frame'),('peakRetained','retained')]:assert r[k2]==max(z[k3] for z in samples)
  assert r['peakPartial']==max(z['stage']+z['cache']+z['frame'] for z in samples)
  assert r['maxRssBytes']>=max([r['sampleMax']['rss'],r['memoryStart']['rss']]+[z['memory']['rss'] for z in samples])
  assert r['peakCache']<=r['budget']
  if r['mode']=='baseline':assert r['decodes']==r['logical']==r['reads'] and r['metrics'] is None
  elif r['mode']=='decoded':assert r['metrics']['decodes']==r['decodes']==r['reads'] and r['metrics']['transport']==r['bytes']
  else:assert r['metrics']['reads']==r['reads'] and r['metrics']['transport']==r['bytes'] and r['decodes']==r['logical']+r['metrics']['misses']
  sm=next(z for z in summary['rows'] if (z['policy'],z['mode'],z['budget'])==key)
  assert all(r[k]==sm[k] for k in ['reads','bytes','decodes','peakPartial','peakCache'])
  assert r['maxRssBytes']==sm['maxRssBytes'][session-1]
  rows.append(dict(policy=r['policy'],mode=r['mode'],budget=r['budget'],session=session,reads=r['reads'],transport=r['bytes'],decodes=r['decodes'],partial=r['peakPartial'],rss=r['maxRssBytes'],batch=e['sha256'],report=sha(raw),journal=s['journal_sha256']))
 assert sha(db.read_bytes())==s['journal_sha256']
assert len(rows)==40 and sha(source.read_bytes())==before
assert max(r['rss'] for r in rows)==77946880
out=dict(schema='turing.retention-measurement.v1',rows=rows,catalog=b['catalog'],source=b['source'],native_receipt=sha((q/'scale-native.json').read_bytes()),source_authenticated=False,execution_authorized=False)
(p/'policy-input.json').write_bytes(compact(out))
print('40 exact anchored recoveries; 1560 observations; source and observation journals unchanged; per-arm counters and RSS bound to retained reports')
