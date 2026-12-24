#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Budget {
    pub tasks: usize,
    pub work: u64,
    pub bytes: u64,
}
