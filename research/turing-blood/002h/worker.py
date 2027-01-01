import json,pathlib,sys,time
unit,mode=sys.argv[1:];assert mode in ('normal','memory','deadline')
cg=pathlib.Path('/proc/self/cgroup').read_text().strip().split('0::',1)[1];assert cg.endswith('/'+unit+'.service')
p=pathlib.Path('/sys/fs/cgroup'+cg);limits={k:(p/k).read_text().strip() for k in ('memory.max','memory.swap.max','pids.max')};assert limits=={'memory.max':'67108864','memory.swap.max':'0','pids.max':'8'},limits
print(json.dumps(dict(event='verified_scope',cgroup=cg,limits=limits)),flush=True)
if mode=='deadline':time.sleep(8);raise AssertionError('deadline not enforced')
chunks=[]
for i in range(4 if mode=='normal' else 24):
 b=bytearray(4*1048576);b[::4096]=b'Z'*1024;chunks.append(b);print(json.dumps(dict(event='allocation',bytes=len(chunks)*len(b),current=int((p/'memory.current').read_text()))),flush=True);time.sleep(.03)
assert mode=='normal','memory cap not enforced';print(json.dumps(dict(event='complete',peak=int((p/'memory.peak').read_text()))),flush=True)
