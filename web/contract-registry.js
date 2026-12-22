// Deterministic reference registry; not a cryptographic or ledger verifier.
export class ContractRegistry {
  #records = new Map();
  #available = true;
  setAvailable(value) { this.#available = Boolean(value); }
  publish({id, version, digest, signers}) {
    if (typeof id !== 'string' || !id || !Number.isSafeInteger(version) || version < 1 ||
        typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest) ||
        !Array.isArray(signers) || !signers.length || signers.some(s => typeof s !== 'string' || !s))
      throw new Error('invalid contract');
    const old = this.#records.get(id);
    if (old && version <= old.version) throw new Error('nonmonotonic version');
    this.#records.set(id, {version, digest, signers: new Set(signers)});
  }
  resolve({id, version, digest, signer}) {
    if (!this.#available) return 'INDETERMINATE';
    const r = this.#records.get(id);
    return r && r.version === version && r.digest === digest && r.signers.has(signer)
      ? 'POLICY_MATCH_UNAUTHENTICATED' : 'DENY';
  }
}
