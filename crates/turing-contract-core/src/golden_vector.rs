#[path="canonical.rs"] mod canonical;
fn main() {
 let c=canonical::Contract{schema:1,component:"renderer",issuer:"node-a",audience:"world-a",generation:4,graph_namespace:"world-a",graph_revision:2,capabilities:&["graph.read","world.render"]};
 let bytes=canonical::encode(&c).unwrap();
 for b in bytes {print!("{:02x}",b)} println!();
}
