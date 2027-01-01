import pathlib,json,hashlib,subprocess,concurrent.futures,shutil,threading
p=pathlib.Path.cwd();sha=lambda b:hashlib.sha256(b).hexdigest();raw=lambda x:json.dumps(x,separators=(',',':'),ensure_ascii=False).encode()
pins=[sha((p/n).read_bytes()) for n in ('bundle.json','result.json','signed-review.json')]
assert pins==['3a39e29cb4e5450b801805f148b54a3c5374163b501ea280a65a8da07b52519e','80d00ce6f43ad97bd1e0f1d7963fbbb2f4bb30496f04e3eefdc633de33ebe112','bf7690ce839e366779aff2e3a8637d50ac09c9e8a29a8e8ce6870349f9565ead']
q=json.loads((p/'signed-review.json').read_bytes());bin=p/'target/debug/examples/qualify_reservation_ledger'
# Separate immutable verification copies prevent unrelated source-review lock contention.
workers=p/'workers';workers.mkdir(mode=0o700)
for i in range(4):
 d=workers/str(i);d.mkdir(mode=0o700)
 for f in ('bundle.json','result.json','signed-review.json','fixture-clock.txt'):shutil.copyfile(p/f,d/f)
 for name in ('anchor-fixture','custody','ledger'):shutil.copytree(p/name,d/name)
def invoke(root,idx,op,worker=0):
 return subprocess.run([str(bin),str(workers/str(worker)),str(root),*pins,str(idx),op],capture_output=True,timeout=20)
def ok(r):
 assert r.returncode==0,(r.returncode,r.stderr.decode());return json.loads(r.stdout)
def refuse(r):
 assert r.returncode!=0 and not r.stdout,(r.returncode,r.stdout,r.stderr)
out=[];controls=[];base=p/'accounts';base.mkdir(mode=0o700)
for idx in [3,5,6,7]:
 root=base/str(idx);root.mkdir(mode=0o700)
 init=ok(invoke(root,idx,'init'));gen=init['head'];assert init['revision']==0 and init['total']==[0,0,0]
 refuse(invoke(root,idx,'init'));controls.append([idx,'duplicate init'])
 refuse(invoke(root,(idx+1)%9,'inspect:'+gen));controls.append([idx,'wrong budget genesis'])
 ids=[g['body']['proposal'] for g in q['scenarios'][idx]['grants']]
 # Race four fresh processes at a time. First wave repeats the same grant twice.
 batches=[[ids[0],ids[0],ids[1],ids[2]]]+[ids[i:i+4] for i in range(3,16,4)]
 results=[];failures=0
 for wave in batches:
  barrier=threading.Barrier(len(wave))
  def worker(pair):
   n,pid=pair;barrier.wait(timeout=5)
   r=invoke(root,idx,'submit:'+pid,n)
   return (pid,r.returncode,r.stdout.decode(),r.stderr.decode())
  with concurrent.futures.ThreadPoolExecutor(max_workers=len(wave)) as ex: replies=list(ex.map(worker,enumerate(wave)))
  for pid,rc,stdout,stderr in replies:
   if rc:assert not stdout and 'consumed or bound' in stderr,(idx,pid,stderr);failures+=1
   else:results.append(json.loads(stdout))
 assert failures==1 and len(results)==16;controls.append([idx,'concurrent duplicate'])
 frames=[json.loads(x) for x in (root/'account.jsonl').read_bytes().splitlines()[1:]]
 assert sorted(results,key=lambda x:x['body']['revision'])==frames
 end=frames[-1]['head'];final=ok(invoke(root,idx,'inspect:'+end));assert final['revision']==16
 assert ok(invoke(root,idx,'inspect:'+end))==final
 assert sum(f['body']['disposition']=='FIT_REVIEW' for f in frames)==q['scenarios'][idx]['fit']
 for pid in ids:refuse(invoke(root,idx,'submit:'+pid));controls.append([idx,'consumed grant'])
 refuse(invoke(root,idx,'submit:'+'0'*64));controls.append([idx,'unknown grant'])
 refuse(invoke(root,idx,'inspect:'+gen));controls.append([idx,'old external head'])
 original=(root/'account.jsonl').read_bytes()
 # Mutate only separate fixture copies.
 for label,modified in [('torn',original+b'{'),('rollback',b'\n'.join(original.splitlines()[:-1])+b'\n'),('altered',original.replace(b'"capacity_reserved":false',b'"capacity_reserved":true',1))]:
  d=base/f'{idx}-{label}';d.mkdir(mode=0o700);f=d/'account.jsonl';f.write_bytes(modified);f.chmod(0o600)
  refuse(invoke(d,idx,'inspect:'+end));controls.append([idx,label])
 assert (root/'account.jsonl').read_bytes()==original
 out.append(dict(case=idx,genesis=gen,final=final,frames=frames,ledger_sha256=sha(original),concurrent_duplicate_refusals=failures,waves=len(batches)))
assert sum(len(v['frames']) for v in out)==64
summary=dict(status='PASS',scenarios=out,controls=controls,successful_submissions=64,concurrent_duplicate_refusals=4,capacity_fits=sum(f['body']['disposition']=='FIT_REVIEW' for x in out for f in x['frames']),capacity_holds=sum(f['body']['disposition']=='HOLD_CAPACITY' for x in out for f in x['frames']),admission='HOLD',capacity_reserved=False,execution_authorized=False)
(p/'qualification.json').write_bytes(raw(summary));print({k:v for k,v in summary.items() if k not in ['scenarios','controls']});print('controls',len(controls));print([(x['case'],x['final']['total']) for x in out])
