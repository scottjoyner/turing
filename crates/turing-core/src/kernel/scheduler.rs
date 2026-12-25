use super::{Budget, Task};
use std::collections::VecDeque;

#[derive(Debug, PartialEq, Eq)]
pub enum AdmissionError {
    Invalid,
    Duplicate,
    Capacity,
}

pub struct Scheduler {
    limit: Budget,
    queue: VecDeque<Task>,
    work: u64,
    bytes: u64,
}

impl Scheduler {
    pub fn new(limit: Budget) -> Self {
        Self {
            limit,
            queue: VecDeque::new(),
            work: 0,
            bytes: 0,
        }
    }
    pub fn admit(&mut self, task: Task) -> Result<(), AdmissionError> {
        if task.work == 0 {
            return Err(AdmissionError::Invalid);
        }
        if self.queue.iter().any(|t| t.id == task.id) {
            return Err(AdmissionError::Duplicate);
        }
        let work = self
            .work
            .checked_add(task.work)
            .ok_or(AdmissionError::Capacity)?;
        let bytes = self
            .bytes
            .checked_add(task.bytes)
            .ok_or(AdmissionError::Capacity)?;
        if self.queue.len() >= self.limit.tasks
            || work > self.limit.work
            || bytes > self.limit.bytes
        {
            return Err(AdmissionError::Capacity);
        }
        self.queue.push_back(task);
        self.work = work;
        self.bytes = bytes;
        Ok(())
    }
    pub fn pop(&mut self) -> Option<Task> {
        let task = self.queue.pop_front()?;
        self.work -= task.work;
        self.bytes -= task.bytes;
        Some(task)
    }
    pub fn cancel(&mut self, id: u64) -> Option<Task> {
        let index = self.queue.iter().position(|t| t.id == id)?;
        let task = self.queue.remove(index)?;
        self.work -= task.work;
        self.bytes -= task.bytes;
        Some(task)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn task(id: u64, work: u64) -> Task {
        Task { id, work, bytes: 1 }
    }
    #[test]
    fn fifo_and_rejection() {
        let mut s = Scheduler::new(Budget {
            tasks: 2,
            work: 4,
            bytes: 2,
        });
        assert_eq!(s.admit(task(1, 2)), Ok(()));
        assert_eq!(s.admit(task(1, 1)), Err(AdmissionError::Duplicate));
        assert_eq!(s.admit(task(2, 3)), Err(AdmissionError::Capacity));
        assert_eq!(s.admit(task(2, 2)), Ok(()));
        assert_eq!(s.pop(), Some(task(1, 2)));
        assert_eq!(s.cancel(2), Some(task(2, 2)));
        assert_eq!(s.pop(), None);
        assert_eq!(s.admit(task(3, 4)), Ok(()));
    }
    #[test]
    fn overflow_is_atomic() {
        let mut s = Scheduler::new(Budget {
            tasks: 2,
            work: u64::MAX,
            bytes: 2,
        });
        assert_eq!(s.admit(task(1, u64::MAX)), Ok(()));
        assert_eq!(s.admit(task(2, 1)), Err(AdmissionError::Capacity));
        assert_eq!(s.pop(), Some(task(1, u64::MAX)));
        assert_eq!(s.admit(task(2, 1)), Ok(()));
    }
}
