//! Local staged snapshot recovery against an already signed immutable journal fixture.
use super::*;
use crate::{turing_projection_checkpoint as c,turing_inventory_anchor as a};
use serde_json::Value;
#[derive(Clone,Copy,Debug,PartialEq,Eq)]pub enum Boundary{IntentDurable,SnapshotDurable}
pub struct Context<'a>{pub evidence:&'a Evidence,pub ledger:&'a Path,pub reference:&'a Path,pub chain:&'a[c::Signed],pub public:&'a[u8],pub key_pin:&'a str,pub anchor_pin:&'a str,pub storage_pin:&'a str,pub now:u64}
fn expected(ctx:&Context,old:&str,next:&str)->R<(Stored,Stored)>{
 need(next==ctx.storage_pin,"next not externally anchored")?;let e=ctx.evidence;
 let v=c::verify(e,ctx.ledger,ctx.reference,ctx.chain,ctx.public,ctx.key_pin,ctx.anchor_pin,ctx.storage_pin,ctx.now)?;need(v.revision>0&&v.revision<=96,"revision")?;
 let b=a::read_bound(ctx.ledger,262144)?;let last=ctx.chain.last().ok_or("chain")?;need(a::sha(&b)==last.body.ledger_prefix,"prefix changed")?;
 let mut s=empty(e)?;let mut prior=None;for line in b.split_inclusive(|x|*x==b'\n'){let f:Value=serde_json::from_slice(line).map_err(err)?;let event:Event=serde_json::from_value(f["event"].clone()).map_err(err)?;if s.projection.revision+1==v.revision{prior=Some(s.clone());}s=advance(e,&s,&event)?;need(f["head"]==s.journal_head&&f["revision"]==s.projection.revision,"replay frame")?;}
 let prior=prior.ok_or("prior missing")?;need(storage_identity(&prior)?==old&&storage_identity(&s)?==next&&identity(&s.projection)?==v.projection&&s.journal_head==v.journal_head,"reconstructed heads")?;Ok((prior,s))
}
fn stage(root:&Path,s:&Stored)->R<()>{let b=raw(s)?;need(b.len()<=524288,"size")?;let mut f=OpenOptions::new().write(true).create_new(true).mode(0o600).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC).open(root.join("snapshot.next")).map_err(err)?;f.write_all(&b).and_then(|_|f.sync_all()).map_err(err)?;File::open(root).and_then(|d|d.sync_all()).map_err(err)}
fn publish(root:&Path)->R<()>{fs::rename(root.join("snapshot.next"),root.join("snapshot.json")).map_err(err)?;File::open(root).and_then(|d|d.sync_all()).map_err(err)}
fn staged(root:&Path)->R<Stored>{let f=OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC|libc::O_NONBLOCK).open(root.join("snapshot.next")).map_err(err)?;file_ok(&f)?;let mut b=vec![];f.take(524289).read_to_end(&mut b).map_err(err)?;need(b.len()<=524288,"size")?;let s:Stored=serde_json::from_slice(&b).map_err(err)?;need(raw(&s)?==b,"canonical stage")?;Ok(s)}
pub fn apply(root:&Path,ctx:&Context,old:&str,next:&str,mut hook:impl FnMut(Boundary))->R<Stored>{need(root!=ctx.reference,"reference must stay separate")?;let _l=lock(root)?;need(!exists(&root.join("snapshot.next"))?,"pending")?;let(prior,s)=expected(ctx,old,next)?;need(read(root)?==prior,"prior state")?;stage(root,&s)?;hook(Boundary::IntentDurable);publish(root)?;hook(Boundary::SnapshotDurable);Ok(s)}
pub fn reconcile(root:&Path,ctx:&Context,old:&str,next:&str)->R<Stored>{need(root!=ctx.reference,"reference must stay separate")?;let _l=lock(root)?;let(prior,s)=expected(ctx,old,next)?;let current=read(root)?;let pending=exists(&root.join("snapshot.next"))?;if current==s&&!pending{return Ok(s)}need(current==prior&&pending,"unresolved transition")?;need(staged(root)?==s,"staged state mismatch")?;File::open(root.join("snapshot.next")).and_then(|f|f.sync_all()).map_err(err)?;publish(root)?;Ok(s)}
