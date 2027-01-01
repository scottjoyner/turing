import pathlib,json,hashlib,collections,itertools,subprocess,copy
p=pathlib.Path.cwd();sha=lambda b:hashlib.sha256(b).hexdigest();canonical=lambda x:json.dumps(x,sort_keys=True,separators=(',',':')).encode();raw=(p/'bundle.json').read_bytes();b=json.loads(raw);r=json.load(open('result.json'))
assert r['input_sha256']==sha(raw) and not r['execution_authorized'] and r['admission']=='HOLD'
groups=collections.defaultdict(list)
for a in b['arms']:
 q=json.loads(a['request_raw']);s=json.loads(a['samples_raw']);x=json.loads(a['report_raw'])['results'][0]
 groups[q['layout'],q['mode']].append((max(v['rss_bytes'] for v in s),s[-1]['elapsed_ms'],x['transport'],x['peakPartial']))
env={k:[max(x[i] for x in g) for i in range(4)] for k,g in groups.items()}
pairs={sha(canonical(x['request'])):x for x in b['pairs']}
counts=collections.Counter();scopes=collections.defaultdict(collections.Counter);seen=set();node_feasible=0;combined_hold=0;alternates=0;scope_fail=0
for d in r['decisions']:
 pair=pairs[d['world_request_sha256']];q=pair['request'];w=pair['receipt']['receipt'];assert d['world_receipt_sha256']==pair['receipt']['receipt_sha256']
 rss=d['browser_rss_limit'];deadline=d['browser_deadline_ms'];scope=d['scope'];key=(d['world_request_sha256'],rss,deadline,scope);assert key not in seen;seen.add(key)
 ranks=[];checks={}
 for c in w['checks']:
  k=c['layout'],c['mode'];a=c['worst'];failed=[i for i,(x,y) in enumerate(zip(a,q['limits'])) if x>y];assert c['failed']==failed
  e=env[k];f=[e[0]>rss,e[1]>deadline,scope=='dom-required' and k[1]!='baseline']
  checks[k]=(failed,f)
  if not failed and not any(f):ranks.append((*a[:5],*k))
 expected='hold' if not ranks else ':'.join(min(ranks)[-2:])
 assert expected==d['review'] and d['node_review']==w['review'] and not d['execution_authorized'] and d['admission']=='HOLD'
 assert len(d['checks'])==4
 for c in d['checks']:assert checks[c['layout'],c['mode']]==(c['node_failed'],c['browser_failed'])
 counts[expected]+=1;scopes[scope][expected]+=1
 if w['review']!='hold':
  node_feasible+=1
  if expected=='hold':combined_hold+=1
  elif expected!=w['review']:alternates+=1
 if scope=='dom-required' and any(not a and not any(f[:2]) and f[2] for a,f in checks.values()):scope_fail+=1
assert seen==set(itertools.product(pairs,[1024*1048576,1280*1048576,1536*1048576],[2000,2500,3000],['runtime','dom-required']))
assert dict(counts)==r['counts'] and r['native_comparisons']==24 and r['cache_hits']==6
bin=str(p/'target/debug/examples/turing_browser_world_review');out=subprocess.check_output([bin,'bundle.json',sha(raw)],timeout=60);assert json.loads(out)==r
controls=[]
def refuse(label,v,pin=None):
 f=p/f'negative-{len(controls)}.json';f.write_bytes(canonical(v));z=subprocess.run([bin,str(f),pin or sha(f.read_bytes())],capture_output=True,timeout=15);assert z.returncode!=0 and not z.stdout,(label,z.stdout[:100]);controls.append(label)
refuse('wrong bundle pin',b,'0'*64)
for label,edit in [('missing arm',lambda z:z['arms'].pop()),('duplicate arm',lambda z:z['arms'].__setitem__(1,copy.deepcopy(z['arms'][0]))),('authority escalation',lambda z:z.update(execution_authorized=True)),('raw report mismatch',lambda z:z['arms'][0].update(report_raw='{}')),('changed world',lambda z:z['pairs'][0]['request'].update(world='033A')),('changed catalog',lambda z:z['pairs'][0]['request']['catalogs'].update(xz='0'*64)),('changed receipt',lambda z:z['pairs'][0]['receipt']['receipt'].update(review='xz:decoded')),('duplicate world request',lambda z:z['pairs'].__setitem__(1,copy.deepcopy(z['pairs'][0])))]:
 v=copy.deepcopy(b);edit(v);refuse(label,v)
out=dict(status='PASS',decisions=len(seen),candidate_checks=len(seen)*4,counts=dict(counts),by_scope=scopes,node_feasible=node_feasible,combined_hold=combined_hold,alternative_reviews=alternates,dom_scope_exclusions=scope_fail,controls=controls,replays=1,execution_authorized=False)
(p/'qualification.json').write_text(json.dumps(out,indent=2)+'\n');print(json.dumps(out,indent=2))
