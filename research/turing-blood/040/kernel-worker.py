import pathlib,subprocess,sys,time,errno
p=pathlib.Path.cwd();label,kind=sys.argv[1:3];out=p/'kernel-runs'/label
subprocess.run([sys.executable,'-B',str(p/'kernel-record.py'),str(out),'before'],check=True)
unit=pathlib.Path('/proc/self/cgroup').read_text().strip().split('/')[-1]
assert unit.startswith('turing-040-') and unit.endswith('.service')
props=subprocess.check_output(['systemctl','--user','show',unit,'-p','RuntimeMaxUSec','-p','MemoryMax','-p','MemorySwapMax','-p','TasksMax','-p','OOMPolicy','-p','KillMode','--no-pager'],text=True,timeout=5)
(out/'properties.txt').write_text(props)
if kind=='oom':
 b=bytearray(96*1024*1024)
 for i in range(0,len(b),4096):b[i]=1
 raise RuntimeError('allocation unexpectedly survived')
elif kind=='deadline':
 time.sleep(10)
 raise RuntimeError('deadline unexpectedly survived')
elif kind=='tasks':
 children=[];refused=False
 try:
  for _ in range(12):
   try:children.append(subprocess.Popen(['/usr/bin/sleep','3']))
   except OSError as e:
    if e.errno!=errno.EAGAIN:raise
    refused=True;break
  assert refused
  print('bounded task creation refused',len(children),flush=True)
 finally:
  for c in children:c.terminate()
  for c in children:c.wait(timeout=3)
elif kind=='browser':
 subprocess.run([sys.executable,'-B',str(p/'supervise.py'),label,*sys.argv[3:]],check=True,timeout=25)
else:raise ValueError(kind)
