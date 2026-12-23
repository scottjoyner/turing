# Turing POC 002I — canonical contract cross-node Ed25519 verification
2026-12-23, Fleet Commander execution.
Input: canonical contract golden vector produced in POC 002C (native.hex). X-Wing converted its hex to exact canonical binary bytes, generated a NEW EPHEMERAL TEST Ed25519 keypair, signed the binary with OpenSSL pkeyutl. Only public.pem, contract.bin, signature.bin and contract.hex were archived; PRIVATE KEY NEVER COPIED TO NAS OR DEATHSTAR.
Deathstar independently verified the signature using OpenSSL: Signature Verified Successfully.
Cross-node SHA256 matched: contract.bin d025c23cc37a666d3d8f84ee035840d9e9e9d89a2b68e31b5e273b6e9fc50692; public.pem a1913169b96b7cbcff4f360cd4220f308116463291ac8a0df06d8d59d7e2dfd2; signature.bin 97b7c4781d95cfb0456881fc729e7717a05f8fd329f38fe48f0df3b7f70c939a.
Deathstar tampered-contract negative control: TAMPER_REJECTED_PASS.
NAS /nas/backups/turing-architecture-handoff-20261222/poc-002i/ 4/4 payload checksums PASS.
Scope: signature verification of canonical contract BYTES, not complete Turing contract admission on Deathstar. Deathstar used OpenSSL rather than Turing Rust verifier; no trusted issuer registry, durable generation CAS, revocation, or host storage security. Production admission HOLD.
