"""Generate deterministic Blood tests from the canonical oracle fixtures."""
import argparse,json,pathlib
p=pathlib.Path(__file__).resolve().parent
parser=argparse.ArgumentParser();parser.add_argument('--all',action='store_true');a=parser.parse_args()
cases=json.loads((p/'evidence/cases.json').read_text())
chosen=list(enumerate(cases)) if a.all else [(i,c) for i,c in enumerate(cases) if i>=640 or i%20 in (0,5)]
lines=['namespace app','pub fn main() {}']; assertions=0
for i,c in chosen:
    es=sorted(c['m']['partitions'],key=lambda e:e['id']); q=lambda x:int(x*4+8704)
    lines.append(f'test "catalog {i:04d}" {{')
    for k,e in enumerate(es):
        b=e['pin']['bounds'];values=[c['c']['x'],c['c']['z'],b['min'][0],b['max'][0],b['min'][2],b['max'][2]]
        lines.append(f' let d{k} = shared.distance('+', '.join(str(q(v)) for v in values)+');')
    for k,e in enumerate(es):
        rank=' + '.join(f'shared.rank_delta(d{k},{k},d{j},{j})' for j in range(len(es)) if j!=k) or '0'
        prefix=' + '.join(f'shared.prefix_delta(d{k},{k},d{j},{j},{peer["bytes"]})' for j,peer in enumerate(es) if j!=k) or '0'
        expected=str(e['id'] in c['expected']).lower()
        lines.append(f' assert shared.eligible({rank}, {prefix}, {e["bytes"]}, {c["p"]["maxPartitions"]}, {c["p"]["maxBytes"]}) == {expected};')
        assertions+=1
    lines.append('}')
(p/'project/app/main.blood').write_text('\n'.join(lines)+'\n')
(p/'evidence/generated-suite.json').write_text(json.dumps({'generated_tests':len(chosen),'generated_assertions':assertions,'compiled':False,'source_bytes':(p/'project/app/main.blood').stat().st_size},indent=2)+'\n')
print((p/'evidence/generated-suite.json').read_text())
