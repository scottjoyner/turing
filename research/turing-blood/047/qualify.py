import pathlib,json,hashlib,subprocess,concurrent.futures,shutil,threading
p=pathlib.Path.cwd();sha=lambda b:hashlib.sha256(b).hexdigest();raw=lambda x:json.dumps(x,separators=(',',':'),ensure_ascii=False).encode()
pins=[sha((p/n).read_bytes()) for n in ('bundle.json','result.json','signed-review.json')]
assert pins==['3a39e29cb4e5450b801805f148b54a3c5374163b501ea280a65a8da07b52519e','80d00ce6f43ad97bd1e0f1d7963fbbb2f4bb30496f04e3eefdc633de33ebe112','bf7690ce839e366779aff2e3a8637d50ac09c9e8a29a8e8ce6870349f9565ead']
q=json.loads((p/'signed-review.json').read_bytes());t=int((p/'fixture-clock.txt').read_text());bin=p/'target/debug/examples/qualify_reservation_lifecycle'
workers=p/'workers';workers.mkdir(mode=0o700)
for i in range(2):
 d=workers/str(i);d.mkdir(mode=0o700)
 for f in ('bundle.json','result.json','signed-review.json','fixture-clock.txt'):shutil.copyfile(p/f,d/f)
 for name in ('anchor-fixture','custody','ledger'):shutil.copytree(p/name,d/name)
def run(root,case,op,worker=0):
 return subprocess.run([str(bin),str(workers/str(worker)),str(root),*pins,str(case),op],capture_output=True,timeout=20)
def ok(r):
 assert r.returncode==0,(r.returncode,r.stderr.decode());return json.loads(r.stdout)
def no(r):
 assert r.returncode!=0 and not r.stdout,(r.returncode,r.stdout,r.stderr)
base=p/'accounts';base.mkdir(mode=0o700);out=[];controls=[]
for case,slots in [(3,4),(5,2),(6,2),(7,0)]:
 root=base/str(case);root.mkdir(mode=0o700)
 init=ok(run(root,case,'init'));head=gen=init['head'];assert init['total']==[0,0,0]
 ids=sorted(g['body']['proposal'] for g in q['scenarios'][case]['grants'])
 frames=[];active={}
 def event(kind,id,at,charge=None):
  b=dict(proposal=id,at=at)
  if charge is not None:b['charge_head']=charge
  return {kind:b}
 def op(ev,pin):return 'mutate:'+pin+':'+raw(ev).decode()
 def do(ev,want):
  global head
  f=ok(run(root,case,op(ev,head)));assert f['body']['previous']==head and f['body']['disposition']==want
  head=f['head'];frames.append(f);return f
 def refuse(label,ev,pin=None):
  before=(root/'account.jsonl').read_bytes();no(run(root,case,op(ev,pin or head)));assert (root/'account.jsonl').read_bytes()==before;controls.append([case,label])
 for id in ids[:slots]:
  f=do(event('Submit',id,t),'ACTIVE_REVIEW');assert f['body']['lease_expires']==t+30;active[id]=f['head']
 hold=ids[slots];do(event('Submit',hold,t),'HOLD_CAPACITY')
 refuse('consumed hold',event('Submit',hold,t))
 refuse('stale head',event('Submit',ids[slots+1],t),gen)
 refuse('future clock bound',event('Submit',ids[slots+1],t+361))
 if slots:
  id=ids[0];h=active.pop(id)
  refuse('early expiry',event('Expire',id,t+1,h))
  refuse('wrong charge head',event('Release',id,t+1,'0'*64))
  do(event('Release',id,t+1,h),'RELEASED')
  refuse('double release',event('Release',id,t+1,h))
  refuse('released grant reuse',event('Submit',id,t+1))
  refuse('clock regression',event('Submit',ids[slots+1],t))
  # Two different grants race the same externally pinned head. Exactly one commits.
  evs=[event('Submit',ids[slots+1],t+2),event('Submit',ids[slots+2],t+2)]
  barrier=threading.Barrier(2)
  def race(x):
   i,ev=x;barrier.wait(timeout=5);return run(root,case,op(ev,head),i)
  with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:replies=list(ex.map(race,enumerate(evs)))
  assert sum(x.returncode==0 for x in replies)==1
  for ev,reply in zip(evs,replies):
   if reply.returncode==0:
    f=ok(reply);assert f['body']['disposition']=='ACTIVE_REVIEW' and f['body']['previous']==head
    head=f['head'];frames.append(f);newid=ev['Submit']['proposal'];active[newid]=head
   else:no(reply);assert 'external head mismatch' in reply.stderr.decode();controls.append([case,'racing stale head'])
  refuse('release at expiration',event('Release',ids[1],t+30,active[ids[1]]))
  for id in ids[1:slots]:
   h=active.pop(id);do(event('Expire',id,t+30,h),'EXPIRED')
   refuse('double expiry',event('Expire',id,t+30,h))
  for id,h in list(active.items()):
   do(event('Expire',id,t+32,h),'EXPIRED');active.pop(id)
  late=ids[-2];f=do(event('Submit',late,t+59),'ACTIVE_REVIEW');assert f['body']['lease_expires']==t+60
  refuse('expired new grant',event('Submit',ids[-1],t+60))
  do(event('Expire',late,t+60,f['head']),'EXPIRED')
 else:
  do(event('Submit',ids[1],t+59),'HOLD_CAPACITY')
  refuse('expired new grant',event('Submit',ids[-1],t+60))
 final=ok(run(root,case,'inspect:'+head));assert final['total']==[0,0,0] and final['revision']==len(frames)
 assert ok(run(root,case,'inspect:'+head))==final
 original=(root/'account.jsonl').read_bytes()
 bad=base/f'{case}-rollback';bad.mkdir(mode=0o700);f=bad/'account.jsonl';f.write_bytes(b'\n'.join(original.splitlines()[:-1])+b'\n');f.chmod(0o600)
 no(run(bad,case,'inspect:'+head));controls.append([case,'rollback inspect'])
 no(run(bad,case,op(event('Submit',ids[-1],t+59),head)));controls.append([case,'rollback mutation'])
 assert (root/'account.jsonl').read_bytes()==original
 assert [json.loads(x) for x in original.splitlines()[1:]]==frames
 out.append(dict(case=case,genesis=gen,frames=frames,final=final,ledger_sha256=sha(original)))
summary=dict(status='PASS',scenarios=out,controls=controls,transitions=sum(len(x['frames']) for x in out),counts={},admission='HOLD',capacity_reserved=False,execution_authorized=False)
for s in out:
 for f in s['frames']:
  k=f['body']['disposition'];summary['counts'][k]=summary['counts'].get(k,0)+1
(p/'qualification.json').write_bytes(raw(summary));print({k:v for k,v in summary.items() if k not in ('scenarios','controls')});print('controls',len(controls))
