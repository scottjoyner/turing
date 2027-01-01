import pathlib,subprocess,sys,json,uuid,time
p=pathlib.Path.cwd()
label,kind=sys.argv[1:3]
assert label.isalnum() and kind in ('oom','deadline','tasks','browser')
out=p/'kernel-runs'/label;out.mkdir(exist_ok=False)
mem,task,deadline={'oom':(64,16,8),'deadline':(64,16,1),'tasks':(64,8,8),'browser':(1536,384,30)}[kind]
unit='turing-040-'+uuid.uuid4().hex
req={'schema':'turing.kernel-scope.request.v1','label':label,'kind':kind,'memory_max':mem*1048576,'swap_max':0,'tasks_max':task,'deadline_sec':deadline,'unit':unit+'.service','execution_authorized':False}
(out/'request.json').write_text(json.dumps(req,sort_keys=True,indent=2)+'\n')
cmd=['systemd-run','--user','--wait','--pipe','--collect','--unit='+unit,'--working-directory='+str(p),'-p',f'MemoryMax={mem}M','-p','MemorySwapMax=0','-p',f'TasksMax={task}','-p',f'RuntimeMaxSec={deadline}s','-p','OOMPolicy=kill','-p','KillMode=control-group','-p','TimeoutStopSec=3s','-p',f'ExecStopPost=/usr/bin/python3 -B {p}/kernel-record.py {out} after','/usr/bin/python3','-B',str(p/'kernel-worker.py'),label,kind,*sys.argv[3:]]
started=time.monotonic_ns()
with (out/'service.log').open('xb') as f:
 result=subprocess.run(cmd,stdout=f,stderr=subprocess.STDOUT,timeout=deadline+15)
elapsed=(time.monotonic_ns()-started)//1000000
after=json.loads((out/'after.json').read_text());before=json.loads((out/'before.json').read_text())
assert before['cgroup']==after['cgroup'] and before['cgroup'].endswith('/'+req['unit'])
cg=pathlib.Path('/sys/fs/cgroup')/before['cgroup'].lstrip('/')
for _ in range(40):
 if not cg.exists():break
 time.sleep(.05)
receipt={'returncode':result.returncode,'elapsed_ms':elapsed,'scope_removed':not cg.exists(),'service_result':after['service_result'],'execution_authorized':False}
(out/'result.json').write_text(json.dumps(receipt,sort_keys=True,indent=2)+'\n')
print(label,receipt,'peak',after['memory.peak'],'events',after['memory.events.local'],'tasks',after['pids.events'],flush=True)
assert receipt['scope_removed']
