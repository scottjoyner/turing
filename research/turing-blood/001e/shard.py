from pathlib import Path
p=Path(__file__).resolve().parent.parent/'001d/project/app/main.blood'
assert not list(p.parent.glob('cases_*.blood')), 'use a clean disposable checkout'
parts=p.read_text().split('\ntest ')
assert len(parts)>1
for k in range(0,len(parts)-1,64):
    (p.parent/f'cases_{k//64:02d}.blood').write_text('namespace app\n'+''.join('\ntest '+v for v in parts[1+k:1+k+64]))
p.write_text(parts[0]+'\n')
print(f'{len(parts)-1} tests in {len(list(p.parent.glob("cases_*.blood")))} shards')
