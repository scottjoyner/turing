#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { applyBiasEvidence, renderBiasOverlay } from './bias-overlay.js';

function usage() {
  console.error('usage: node web/bias-overlay-cli.js --overlay <file> [--events <jsonl>] [--scope <scope>] [--now-ms <ms>] [--limit <n>]');
}

function parseArgs(argv) {
  const out = { scope: '', limit: 8, nowMs: Date.now() };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--overlay') out.overlay = argv[++i];
    else if (a === '--events') out.events = argv[++i];
    else if (a === '--scope') out.scope = argv[++i] ?? '';
    else if (a === '--now-ms') out.nowMs = Number(argv[++i]);
    else if (a === '--limit') out.limit = Number(argv[++i]);
    else if (a === '--help') out.help = true;
    else throw new Error(`unknown arg: ${a}`);
  }
  return out;
}

async function readEvents(path) {
  const text = await readFile(path, 'utf8');
  return text.split(/\n/).map((l) => l.trim()).filter(Boolean).map((line) => {
    const e = JSON.parse(line);
    return [{ observed_at_unix_ms: e.ts_ms, source: e.source ?? 'event', outcome: e.outcome, note: e.note ?? '' }, e.ts_ms];
  });
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help || !args.overlay) { usage(); process.exit(args.help ? 0 : 2); }
  const overlay = JSON.parse(await readFile(args.overlay, 'utf8'));
  const events = args.events ? await readEvents(args.events) : [];
  const byId = new Map((overlay.records ?? []).map((r) => [r.bias_id, structuredClone(r)]));
  for (const [ev, ts] of events) {
    // event shape: {ts_ms,bias_id,outcome,source,note}
    // we don't have bias_id in ev tuple; read raw below by reconstructing
  }
  // re-read to apply bias_id routing
  if (args.events) {
    const text = await readFile(args.events, 'utf8');
    for (const line of text.split(/\n/).map((l) => l.trim()).filter(Boolean)) {
      const e = JSON.parse(line);
      const rec = byId.get(e.bias_id);
      if (!rec) continue;
      byId.set(e.bias_id, applyBiasEvidence(rec, { observed_at_unix_ms: e.ts_ms, source: e.source ?? 'event', outcome: e.outcome, note: e.note ?? '' }, e.ts_ms));
    }
  }
  overlay.records = [...byId.values()];
  process.stdout.write(renderBiasOverlay(overlay, args.scope, args.nowMs, args.limit));
}

main().catch((e) => { console.error(e.message); process.exit(1); });
