import ctypes as C,json,pathlib,time,statistics
p=pathlib.Path(__file__).resolve().parent; j=json.loads((p/'evidence/vectors.json').read_text());u=C.c_uint64;lib=C.CDLL(str(p/'kernel.so'));f=lib.turing_resident;f.argtypes=[C.POINTER(u),C.c_size_t,u,u,u,u];f.restype=u;lib.blood_last_trap_code.restype=C.c_int32
def invoke(v):
    a=(u*max(1,len(v['rows'])))(*v['rows']);r=f(a,len(v['rows']),v['x'],v['z'],v['cap'],v['budget']);assert lib.blood_last_trap_code()==0;return r
for v in j['vectors']:assert invoke(v)==v['mask']
for v in j['bad']:assert invoke(v)==4294967296
samples=[]
for i in range(7):
    t=time.perf_counter();
    for v in j['vectors']:assert invoke(v)==v['mask']
    samples.append((time.perf_counter()-t)*1000)
print(json.dumps(dict(cases=len(j['vectors']),invalid=len(j['bad']),native_batch_ms=samples,median_ms=statistics.median(samples))))
