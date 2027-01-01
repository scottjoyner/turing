"""Verify frozen fixture packet identity, then compare Rust arithmetic to tested JS."""
import hashlib,json,pathlib,subprocess,sys
root=pathlib.Path(sys.argv[1]);raw=(root/'packets.json').read_bytes()
assert hashlib.sha256(raw).hexdigest()=='e1004e2afb215f03710dbf07a1ba78b1a3caaabbc486efc21e81af4b4fa1c651'
pack=json.loads(raw);assert len(pack['packets'])==16
def digest(x):return hashlib.sha256(json.dumps(x,separators=(',',':'),ensure_ascii=False).encode()).hexdigest()
actions=['left','right','forward','back','turn-left','turn-right','reset']
frames=0;arms=[];controls=[]
for p in pack['packets']:
 m,md,plan,expected=p['manifest'],p['metadata'],p['plan'],p['expected']
 assert digest(md)==p['metadataPin']==plan['metadataPin'] and digest(plan)==p['planPin']
 assert m['id']==digest({'version':2,'partitions':m['partitions']})==plan['catalog']==md['catalog']
 assert hashlib.sha256(b'turing/spatial-source/v1\0'+json.dumps(m['partitions'][0]['pin']['receipt'],separators=(',',':')).encode()).hexdigest()==plan['source']==md['source']
 ids=[e['id'] for e in m['partitions']];assert ids==sorted(set(ids))
 lines=[[len(ids),plan['cap'],int(plan['mode']=='retained'),plan['cacheBudget'],plan['maxStagingBytes'],len(plan['actions'])]]
 for e,v in zip(m['partitions'],md['entries'],strict=True):
  assert (e['id'],e['pin']['digest'],e['bytes'])==(v['id'],v['digest'],v['bytes'])
  lines.append([*e['pin']['bounds']['min'],*e['pin']['bounds']['max'],v['bytes'],v['vertices'],v['faces'],v['payload']])
 lines.append([actions.index(a) for a in plan['actions']])
 def execute(ls):
  return subprocess.run([str(root/'accounting')],input='\n'.join(' '.join(map(str,l)) for l in ls)+'\n',text=True,capture_output=True,timeout=5)
 a=execute(lines);assert a.returncode==0,a.stderr
 b=execute(lines);assert a.stdout==b.stdout and b.returncode==0
 rows=a.stdout.splitlines();assert len(rows)==len(expected['samples'])
 for row,s in zip(rows,expected['samples']):
  c=s['camera'];values=[c['x'],c['z'],c['yaw'],','.join(str(ids.index(i)) for i in s['ids']),*[s[k] for k in ('reads','transport','newDecodedBytes','cacheHits','cache','staging','stagingUpperBound')]]
  assert row==' '.join(map(str,values)),(row,values);frames+=1
 arms.append(dict(scene=p['scene'],cap=plan['cap'],mode=plan['mode'],frames=len(rows),sha256=hashlib.sha256(a.stdout.encode()).hexdigest()))
 if len(arms)==1:
  import copy
  for label,mut in [('payload',lambda l:l[1].__setitem__(-1,l[1][-1]+1)),('missing region',lambda l:l.pop(1)),('overlap',lambda l:l[2].__setitem__(slice(0,6),l[1][:6])),('invalid action',lambda l:l[-1].__setitem__(0,9)),('tight budget',lambda l:l[0].__setitem__(4,1)),('extra input',lambda l:l.append([99])),('invalid cap',lambda l:l[0].__setitem__(1,9))]:
   ls=copy.deepcopy(lines);mut(ls);r=execute(ls);assert r.returncode!=0 and not r.stdout,(label,r.stdout,r.stderr);controls.append(dict(case=label,reason=r.stderr.strip()))
assert frames==336
print(json.dumps(dict(schema='turing.native-accounting-qualification.v1',arms=arms,frames=frames,replays=len(arms),controls=controls,quality=None,sourceAuthenticated=False,executionAuthorized=False,admission='HOLD'),indent=2,sort_keys=True))
