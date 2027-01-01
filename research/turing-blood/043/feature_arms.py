import hashlib,itertools,json,pathlib,re,subprocess,sys
root=pathlib.Path(sys.argv[1]).resolve();out=root/'arms';out.mkdir()
cases=list(itertools.product((1,2,4,8),('baseline','retained')));inventory=[]
for session in (1,2):
 for cap,mode in (cases if session==1 else reversed(cases)):
  m=pathlib.Path('/proc/meminfo').read_text()
  a=int(re.search(r'MemAvailable:\s+(\d+)',m)[1]);b=int(re.search(r'SwapFree:\s+(\d+)',m)[1])
  if a<1048576 and b<1024:raise RuntimeError('fleet resource HOLD')
  p=subprocess.run(['node','research/turing-blood/043/new-arm.mjs','5',str(cap),mode],cwd=root/'repo',capture_output=True,timeout=10,check=True)
  r=json.loads(p.stdout);assert (r['scene'],r['cap'],r['mode'],r['frames'])==(5,cap,mode,21)
  name=f's{session}-w5-r{cap}-{mode}.json';(out/name).write_bytes(p.stdout)
  inventory.append(dict(session=session,scene=5,cap=cap,mode=mode,file=name,sha256=hashlib.sha256(p.stdout).hexdigest(),bytes=len(p.stdout)))
(root/'holdout-inventory.json').write_text(json.dumps(inventory,indent=2)+'\n')
print('fresh arms',len(inventory))
