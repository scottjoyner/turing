import pathlib,json,hashlib,subprocess
p=pathlib.Path.cwd();raw=lambda v:json.dumps(v,separators=(',',':'),ensure_ascii=False).encode();sha=lambda b:hashlib.sha256(b).hexdigest()
dom=lambda d,v:sha(d.encode()+b'\0'+raw(v))
q=json.loads((p/'anchor-qualification.json').read_bytes());chain=json.loads((p/'checkpoint-chain.json').read_bytes())
assert sha((p/'checkpoint-chain.json').read_bytes())=='0edb1e1b9093365a1bc2c58d920415a1ba6c2dc9734cf525c87e2d816208d6a1'
assert len(chain)==38 and q['status']=='PASS'
root=p/'custody';root.mkdir(mode=0o700);binary=p/'target/debug/examples/qualify_scenario_custody'
def run(op,rev,prior,nxt):
 return subprocess.run([str(binary),str(p),str(root),q['key_pin'],q['final_anchor'],str(q['fixture_clock']),op,str(rev),prior,nxt],capture_output=True,timeout=15)
def ok(r):
 assert r.returncode==0,(r.returncode,r.stderr.decode());return json.loads(r.stdout)
def no(r):
 assert r.returncode!=0 and not r.stdout,(r.returncode,r.stdout,r.stderr)
prev='0'*64;states=[];controls=[];recoveries=[]
assert ok(run('inspect',0,prev,prev)) is None
for i,a in enumerate(chain):
 b=a['body'];s=dict(schema='turing.scenario-custody.v1',scope=q['scope'],history_pin=b['history_pin'],key_pin=q['key_pin'],chain_tip=q['final_anchor'],revision=i,checkpoint=dom('turing/scenario-registry-anchor/v1',a),registry_state=b['state'],prefixes=b['prefixes'],previous_state=prev,alternative_scenarios=True,fixture_only=True,capacity_reserved=False,execution_authorized=False,admission='HOLD')
 nxt=dom('turing/scenario-custody/v1',s)
 old=(root/'state.json').read_bytes() if (root/'state.json').exists() else None
 no(run('prepare',i,prev,'f'*64));controls.append([i,'wrong successor'])
 no(run('prepare',i,'f'*64,nxt));controls.append([i,'wrong prior'])
 no(run('publish',i,prev,nxt));controls.append([i,'missing stage'])
 assert not (root/'state.next').exists()
 if i==8:
  r=run('exit-stage',i,prev,nxt);assert r.returncode==77 and not r.stdout;recoveries.append([i,'durable stage',77])
 else:assert ok(run('prepare',i,prev,nxt))==s
 assert (root/'state.next').read_bytes()==raw(s)
 assert ((root/'state.json').read_bytes() if (root/'state.json').exists() else None)==old
 no(run('inspect',i,prev,nxt));controls.append([i,'pending inspection'])
 no(run('prepare',i,prev,nxt));controls.append([i,'pending prepare'])
 no(run('publish',i,prev,'f'*64));controls.append([i,'wrong recovery pin'])
 if i==24:
  r=run('exit-publish',i,prev,nxt);assert r.returncode==78 and not r.stdout;recoveries.append([i,'durable publication',78])
 else:assert ok(run('publish',i,prev,nxt))==s
 assert ok(run('publish',i,prev,nxt))==s
 assert ok(run('inspect',i,nxt,nxt))==s
 assert (root/'state.json').read_bytes()==raw(s) and not (root/'state.next').exists()
 no(run('inspect',i,prev,nxt));controls.append([i,'stale inspection'])
 no(run('prepare',i,prev,nxt));controls.append([i,'duplicate prepare'])
 states.append(dict(state=s,pin=nxt));prev=nxt
assert len(states)==38 and len(controls)==304
result=dict(status='PASS',states=states,controls=controls,recoveries=recoveries,idempotent_replays=38,final_pin=prev,admission='HOLD')
(p/'qualification.json').write_bytes(raw(result))
print('PASS',len(states),'custody transitions',len(controls),'refusals',recoveries,prev)
