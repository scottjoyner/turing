const DOMAIN = new TextEncoder().encode("sensorgraft.strata.evidence.v1\0");
const FIELDS = ["schema","source","source_id","namespace","query_identity","source_version","snapshot_id","evidence_receipt","value","trust"];
const HEX = /^[0-9a-f]{64}$/;
const MAX_BYTES = 8 * 1024;
function scanJson(text) {
  let i = 0;
  const ws = () => { while (/\s/.test(text[i] ?? "")) i++; };
  const string = () => {
    const start = i++;
    while (i < text.length) {
      if (text[i] === "\\") { i += 2; continue; }
      if (text[i++] === '"') return JSON.parse(text.slice(start, i));
    }
    throw new TypeError("unterminated JSON string");
  };
  const value = () => {
    ws();
    if (text[i] === "{") return object();
    if (text[i] === "[") return array();
    if (text[i] === '"') { string(); return; }
    const start = i;
    while (i < text.length && !/[\s,\]}]/.test(text[i])) i++;
    if (i === start) throw new TypeError("invalid JSON value");
  };
  const object = () => {
    i++; ws();
    const keys = new Set();
    if (text[i] === "}") { i++; return; }
    while (i < text.length) {
      ws();
      if (text[i] !== '"') throw new TypeError("object key must be a string");
      const key = string();
      if (keys.has(key)) throw new TypeError("duplicate JSON object key");
      keys.add(key); ws();
      if (text[i++] !== ":") throw new TypeError("missing object colon");
      value(); ws();
      const delimiter = text[i++];
      if (delimiter === "}") return;
      if (delimiter !== ",") throw new TypeError("invalid object delimiter");
    }
    throw new TypeError("unterminated JSON object");
  };
  const array = () => {
    i++; ws();
    if (text[i] === "]") { i++; return; }
    while (i < text.length) {
      value(); ws();
      const delimiter = text[i++];
      if (delimiter === "]") return;
      if (delimiter !== ",") throw new TypeError("invalid array delimiter");
    }
    throw new TypeError("unterminated JSON array");
  };
  ws();
  if (text[i] !== "{") throw new TypeError("evidence must be a JSON object");
  object(); ws();
  if (i !== text.length) throw new TypeError("trailing JSON data");
}
export function assertNoDuplicateJsonKeys(text) {
  if (typeof text !== "string") throw new TypeError("JSON input must be text");
  scanJson(text);
}

function hexBytes(hex) {
  if (!HEX.test(hex)) throw new TypeError("expected lowercase SHA-256 hex");
  return Uint8Array.from(hex.match(/../g), byte => Number.parseInt(byte, 16));
}
function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}
function encodeSourceIdentity(sourceId, version) {
  const bytes = new Uint8Array(12), view = new DataView(bytes.buffer);
  view.setUint32(0, sourceId, true);
  view.setBigUint64(4, BigInt(version), true);
  return bytes;
}
function encodeValue(value) {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigInt64(0, BigInt(value), true);
  return bytes;
}
function toHex(bytes) {
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}
/**
 * Verify the exact v1 receipt emitted by Magnitude's SensorGraph adapter.
 * Integrity success does not authenticate the producer or elevate trust.
 */
export async function verifySensorGraphEvidenceJson(text) {
  if (typeof text !== "string" || text.length === 0 || new TextEncoder().encode(text).length > MAX_BYTES)
    throw new TypeError("evidence JSON must be 1..8192 UTF-8 bytes");
  scanJson(text);
  const item = JSON.parse(text);
  if (Object.keys(item).sort().join("|") !== [...FIELDS].sort().join("|"))
    throw new TypeError("evidence fields do not match v1 contract");
  if (item.schema !== "sensorgraft.strata-source-evidence.v1" || item.source !== "sensorgraft" ||
      item.trust !== "source-reported-unverified") throw new TypeError("unsupported source or trust label");
  if (!Number.isInteger(item.source_id) || item.source_id < 1 || item.source_id > 0xffffffff ||
      !Number.isSafeInteger(item.source_version) || item.source_version < 1 ||
      !Number.isSafeInteger(item.value) || Math.abs(item.value) > 1_000_000_000_000 ||
      typeof item.namespace !== "string" || !/^[A-Za-z][A-Za-z0-9_]{0,127}$/.test(item.namespace))
    throw new TypeError("evidence scalar or namespace is outside v1 bounds");
  const query = hexBytes(item.query_identity), snapshot = hexBytes(item.snapshot_id);
  const supplied = hexBytes(item.evidence_receipt);
  const digestInput = concat([DOMAIN, encodeSourceIdentity(item.source_id, item.source_version), query, snapshot, encodeValue(item.value)]);
  if (!globalThis.crypto?.subtle) throw new Error("WebCrypto SHA-256 is unavailable");
  const expected = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", digestInput));
  if (toHex(expected) !== toHex(supplied)) throw new TypeError("evidence receipt mismatch");
  return Object.freeze({...item, integrity: "receipt-valid", authenticity: "unverified"});
}