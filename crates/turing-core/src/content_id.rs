//! Shared domain-separated streaming content identifiers.
use sha2::{Digest, Sha256};

pub type ContentId = [u8; 32];

pub struct ContentHasher(Sha256);

impl ContentHasher {
    /// Framing is TURCID01, u64 LE domain length, domain, then canonical payload.
    pub fn new(domain: &[u8]) -> Self {
        let mut h = Sha256::new();
        h.update(b"TURCID01");
        h.update((domain.len() as u64).to_le_bytes());
        h.update(domain);
        Self(h)
    }

    pub fn update(&mut self, bytes: &[u8]) { self.0.update(bytes); }

    pub fn finish(self) -> ContentId { self.0.finalize().into() }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stream_and_domain_separation() {
        let mut a = ContentHasher::new(b"audio");
        a.update(b"ab"); a.update(b"c");
        let mut b = ContentHasher::new(b"audio");
        b.update(b"abc");
        let mut c = ContentHasher::new(b"video");
        c.update(b"abc");
        let id = a.finish();
        assert_eq!(id,b.finish());
        assert_ne!(id,c.finish());
    }
}
