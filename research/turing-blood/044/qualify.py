import pathlib,json,hashlib,subprocess,os
p=pathlib.Path.cwd();raw=lambda x:json.dumps(x,separators=(',',':'),ensure_ascii=False).encode();sha=lambda x:hashlib.sha256(x).hexdigest()
dom=lambda d,v:sha(d.encode()+b'\0'+raw(v))
a=p/'anchor-fixture';chain=json.loads((a/'chain.json').read_bytes());assert len(chain)==13
lines=(p/'ledger/inventory.jsonl').read_bytes().splitlines(keepends=True);assert len(lines)==96
bp=sha((p/'bundle.json').read_bytes());rp=sha((p/'result.json').read_bytes());kp=(a/'key-pin.txt').read_text();clock=(p/'fixture-clock.txt').read_text().strip()
assert kp==sha(bytes.fromhex((a/'public.hex').read_text()))
root=p/'custody';root.mkdir(mode=0o700);prefixes=p/'prefixes';prefixes.mkdir(mode=0o700)
bin=str(p/'target/debug/examples/qualify_anchor_custody')
def invoke(args,expected=0):
 r=subprocess.run([bin,*map(str,args)],capture_output=True,timeout=15)
 if expected==0:
  assert r.returncode==0,(args[0],r.stderr.decode());return json.loads(r.stdout)
 if expected=='refuse':assert r.returncode!=0 and not r.stdout,(args[0],r.returncode,r.stdout)
 else:assert r.returncode==expected and not r.stdout,(args[0],r.returncode,r.stderr.decode())
prior='0'*64;states=[];controls=[];replays=0;crashes=[]
assert invoke(['inspect',root,prior]) is None
for i,x in enumerate(chain):
 r=x['body']['revision'];d=prefixes/f'{i:02}';d.mkdir(mode=0o700)
 f=d/'inventory.jsonl';f.write_bytes(b''.join(lines[:r]));f.chmod(0o600)
 c=d/'chain.json';c.write_bytes(raw(chain[:i+1]))
 aid=dom('turing/inventory-anchor-id/v1',x);assert x['body']['ledger_sha256']==sha(f.read_bytes())
 state=dict(schema='turing.anchor-custody.v1',evidence_genesis=x['body']['evidence_genesis'],key_pin=kp,revision=r,anchor=aid,head=x['body']['head'],chain_len=i+1,issued=x['body']['issued'],previous_state=prior,execution_authorized=False,capacity_reserved=False,source_authenticated=False,admission='HOLD')
 nxt=dom('turing/anchor-custody/v1',state)
 args=[root,p,bp,rp,f,c,a/'public.hex',kp,aid,clock,prior,nxt]
 before=(root/'state.json').read_bytes() if (root/'state.json').exists() else None
 def refuse(label,op,args):
  invoke([op,*args],'refuse');controls.append({'revision':r,'control':label})
 bad=args.copy();bad[-1]='f'*64;refuse('wrong next commitment','prepare',bad)
 bad=args.copy();bad[-2]='f'*64;refuse('wrong prior commitment','prepare',bad)
 bad=args.copy();bad[7]='f'*64;refuse('wrong key pin','prepare',bad)
 refuse('publication without stage','publish',args)
 assert not (root/'state.next').exists() and ((root/'state.json').read_bytes() if (root/'state.json').exists() else None)==before
 if i==4:
  invoke(['exit-stage',*args],77);crashes.append({'revision':r,'boundary':'durable_stage','exit':77})
 else:assert invoke(['prepare',*args])==state
 assert (root/'state.next').read_bytes()==raw(state)
 refuse('pending blocks inspection','inspect',[root,prior])
 refuse('pending blocks duplicate prepare','prepare',args)
 bad=args.copy();bad[-1]='f'*64;refuse('pending rejects wrong recovery pin','publish',bad)
 assert (root/'state.next').read_bytes()==raw(state)
 if i==8:
  invoke(['exit-publish',*args],78);crashes.append({'revision':r,'boundary':'durable_publication','exit':78})
 else:assert invoke(['publish',*args])==state
 assert invoke(['publish',*args])==state;replays+=1
 assert (root/'state.json').read_bytes()==raw(state) and not (root/'state.next').exists()
 assert invoke(['inspect',root,nxt])==state
 refuse('old state pin','inspect',[root,prior])
 refuse('repeated prepare','prepare',args)
 if i>0:
  old_args=states[-1]['args'].copy();refuse('rollback publication','publish',old_args)
 states.append({'state':state,'pin':nxt,'args':list(map(str,args))})
 prior=nxt
# Deliberately malformed private stage must not be published.
(root/'state.next').write_bytes(b'{');(root/'state.next').chmod(0o600)
invoke(['inspect',root,prior],'refuse');controls.append({'revision':96,'control':'torn stage inspection'})
invoke(['publish',*states[-1]['args']],'refuse');controls.append({'revision':96,'control':'torn stage reconciliation'})
(root/'state.next').rename(root/'negative-torn.bin')
assert invoke(['inspect',root,prior])==states[-1]['state']
assert sha((p/'ledger/inventory.jsonl').read_bytes())=='1160a56358335dc804ae242c0e6af59653aacda4f7068c858ef2fbc57cdaae90'
out=dict(status='PASS',states=[{'state':s['state'],'pin':s['pin']} for s in states],transitions=len(states),controls=controls,process_exit_recoveries=crashes,idempotent_replays=replays,final_pin=prior,ledger_sha256=sha((p/'ledger/inventory.jsonl').read_bytes()),admission='HOLD',source_authenticated=False,execution_authorized=False)
(p/'qualification-custody.json').write_bytes(raw(out))
print(json.dumps({k:v for k,v in out.items() if k not in ('states','controls')},indent=2));print('negative controls',len(controls))
