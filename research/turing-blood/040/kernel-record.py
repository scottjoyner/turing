"""Read only the current disposable service's own kernel accounting."""
import pathlib,json,sys,os
out=pathlib.Path(sys.argv[1]);phase=sys.argv[2]
cg=pathlib.Path('/proc/self/cgroup').read_text().strip().split(':',2)[2]
assert '/turing-040-' in cg and cg.endswith('.service'),cg
root=pathlib.Path('/sys/fs/cgroup')/cg.lstrip('/')
names=['memory.max','memory.current','memory.peak','memory.swap.max','memory.swap.current','memory.swap.peak','memory.events.local','memory.oom.group','pids.max','pids.current','pids.peak','pids.events','cgroup.events']
data={k:(root/k).read_text().strip() for k in names}
data.update(cgroup=cg,phase=phase,service_result=os.environ.get('SERVICE_RESULT'),exit_code=os.environ.get('EXIT_CODE'),exit_status=os.environ.get('EXIT_STATUS'))
(out/(phase+'.json')).write_text(json.dumps(data,sort_keys=True,indent=2)+'\n')
