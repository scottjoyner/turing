#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { snapshotFromJournal } from './graph-sim-hash.js';
import { readSnapshotFromJournal } from './graph-sim-read.js';

const args = process.argv.slice(2);
const cmd = args[0];
if (!cmd || cmd === '--help') {
  console.error('usage: node web/graph-sim-cli.js snapshot <journal.json> [--now-ms N]\n       node web/graph-sim-cli.js query <journal.json> --root <node_id> [--max-hops N]');
  process.exit(cmd ? 0 : 2);
}
const file = args[1];
const journal = JSON.parse(await readFile(file, 'utf8'));
const entries = journal.journal ?? journal;
if (cmd === 'snapshot') {
  const now = Number(args.includes('--now-ms') ? args[args.indexOf('--now-ms') + 1] : 0);
  const snap = snapshotFromJournal(entries, { networkId: 'turing-devnet', tenantId: 'demo-tenant', namespaceId: 'world-context', completeness: 'complete', createdAtUnixMs: now, contractRef: { registry_id: 'local-test-registry', contract_id: 'world-observation-v1', version: 1, digest_sha256: 'b'.repeat(64) } });
  console.log(JSON.stringify(snap, null, 2));
} else if (cmd === 'query') {
  const root = args[args.indexOf('--root') + 1];
  const now = Number(args.includes('--now-ms') ? args[args.indexOf('--now-ms') + 1] : 0);
  const maxHops = Number(args.includes('--max-hops') ? args[args.indexOf('--max-hops') + 1] : 4);
  const snap = snapshotFromJournal(entries, { networkId: 'turing-devnet', tenantId: 'demo-tenant', namespaceId: 'world-context', completeness: 'complete', createdAtUnixMs: now, contractRef: { registry_id: 'local-test-registry', contract_id: 'world-observation-v1', version: 1, digest_sha256: 'b'.repeat(64) } });
  const result = readSnapshotFromJournal(entries, snap, [root], { max_hops: maxHops, max_nodes: 100, max_edges: 100, max_response_bytes: 65536, deadline_ms: 1000 });
  console.log(JSON.stringify(result, null, 2));
} else {
  console.error(`unknown command: ${cmd}`); process.exit(2);
}
