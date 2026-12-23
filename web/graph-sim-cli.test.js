import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

test('graph-sim CLI query returns golden result', () => {
  const out = execFileSync('node', ['web/graph-sim-cli.js', 'query', 'fixtures/graph-sim-golden-v1.json', '--root', '00000000000000000000000000000001', '--now-ms', '1797960000000'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  const result = JSON.parse(out);
  assert.equal(result.completeness, 'complete');
  assert.equal(result.nodes.length, 2);
  assert.equal(result.edges.length, 1);
  assert.equal(result.estimated_response_bytes, 675);
});
