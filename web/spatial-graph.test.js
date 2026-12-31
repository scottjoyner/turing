import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {prepareSpatialGraphCatalog} from './spatial-partitions.js';
const fixture=await readFile(new URL('../fixtures/turing-r56c4c-manifest.json',import.meta.url));
const catalog=(await readFile(new URL('../fixtures/turing-r56c4c-manifest.sha256',import.meta.url),'utf8')).trim();
const source=(await readFile(new URL('../fixtures/turing-r56c4c-source.sha256',import.meta.url),'utf8')).trim();
test('actual producer fixture exports byte-identical native graph-journal input',async()=>{
 const out=await prepareSpatialGraphCatalog(JSON.parse(fixture),catalog,source);
 assert.deepEqual(Buffer.from(out.bytes),fixture);assert.equal(out.regions,2);assert.equal(out.catalog,catalog);assert.equal(out.source,source);assert.equal(out.productionAdmission,false);
});
test('graph export normalizes order and excludes gzip transport',async()=>{
 const m=JSON.parse(fixture);m.partitions.reverse();for(const e of m.partitions)e.transport={codec:'gzip',bytes:100};
 const out=await prepareSpatialGraphCatalog(m,catalog,source);assert.deepEqual(Buffer.from(out.bytes),fixture);
});
test('graph export refuses missing, mismatched and incoherent external identities',async()=>{
 const m=JSON.parse(fixture);await assert.rejects(prepareSpatialGraphCatalog(m,catalog),/external graph pins/);
 await assert.rejects(prepareSpatialGraphCatalog(m,catalog,'f'.repeat(64)),/source receipt mismatch/);
 await assert.rejects(prepareSpatialGraphCatalog(m,'f'.repeat(64),source),/catalog|manifest digest/);
 m.partitions[1].pin.digest='f'.repeat(64);await assert.rejects(prepareSpatialGraphCatalog(m,catalog,source),/manifest digest/);
});
