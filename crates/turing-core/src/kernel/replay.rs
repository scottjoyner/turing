use super::{Budget, Scheduler, Task};
use crate::{WorldEventLogV1, WorldPackageV1};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::BTreeMap;

const MAX_TASKS: usize = 8;
const MAX_BYTES: usize = 8 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Batch {
    jobs: Vec<Job>,
    cancel: Vec<u32>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Job {
    id: u32,
    world: String,
    events: String,
}

// Byte-based admission is a logical reservation, not a CPU or heap limit.
pub fn replay_batch(input: &str) -> Result<Value, String> {
    if input.len() > MAX_BYTES {
        return Err("batch input budget exceeded".into());
    }
    let batch: Batch = serde_json::from_str(input).map_err(|_| "invalid batch envelope")?;
    if batch.jobs.is_empty() || batch.jobs.len() > MAX_TASKS || batch.cancel.len() > MAX_TASKS {
        return Err("batch count budget exceeded".into());
    }
    let mut scheduler = Scheduler::new(Budget {
        tasks: MAX_TASKS,
        work: MAX_BYTES as u64,
        bytes: MAX_BYTES as u64,
    });
    let mut jobs = BTreeMap::new();
    for job in batch.jobs {
        if job.id == 0 || job.world.len() > 1024 * 1024 || job.events.len() > 4 * 1024 * 1024 {
            return Err("invalid job id or input budget".into());
        }
        let bytes = (job.world.len() + job.events.len()) as u64;
        scheduler
            .admit(Task {
                id: u64::from(job.id),
                work: bytes.max(1),
                bytes,
            })
            .map_err(|err| format!("admission rejected: {err:?}"))?;
        jobs.insert(u64::from(job.id), job);
    }
    let mut receipts = Vec::new();
    for id in batch.cancel {
        let id = u64::from(id);
        scheduler
            .cancel(id)
            .ok_or("unknown or duplicate cancellation")?;
        jobs.remove(&id);
        receipts.push(json!({"id":id,"status":"cancelled"}));
    }
    while let Some(task) = scheduler.pop() {
        let job = jobs
            .remove(&task.id)
            .ok_or("scheduler invariant violated")?;
        let replay = WorldPackageV1::from_json(&job.world).and_then(|world| {
            let result = WorldEventLogV1::replay_json(&job.events, &world)?;
            Ok(json!({
                "schema":"turing.world-replay-result.v1",
                "world_id":world.world_id,
                "event_count":result.event_count,
                "camera_tile":{"x":result.camera_tile_x,"z":result.camera_tile_z}
            }))
        });
        match replay {
            Ok(result) => receipts.push(json!({"id":task.id,"status":"completed","result":result})),
            Err(_) => {
                receipts.push(json!({"id":task.id,"status":"failed","error":"invalid replay"}))
            }
        }
    }
    Ok(json!({"schema":"turing.kernel-batch-result.v1","receipts":receipts}))
}

#[cfg(test)]
mod tests {
    use super::*;
    const WORLD: &str = include_str!("../../../../fixtures/world-package-v1.json");
    const EVENTS: &str = include_str!("../../../../fixtures/world-events-v1.json");

    fn job(id: u32) -> Value {
        json!({"id":id,"world":WORLD,"events":EVENTS})
    }

    #[test]
    fn fifo_cancel_failure_and_replay() {
        let request =
            json!({"jobs":[job(3),job(1),{"id":2,"world":"{}","events":"{}"},job(4)],"cancel":[1]})
                .to_string();
        let result = replay_batch(&request).unwrap();
        assert_eq!(result, replay_batch(&request).unwrap());
        let golden: Value = serde_json::from_str(include_str!(
            "../../../../fixtures/world-replay-result-v1.json"
        ))
        .unwrap();
        assert_eq!(
            result["receipts"],
            json!([
                {"id":1,"status":"cancelled"},
                {"id":3,"status":"completed","result":golden},
                {"id":2,"status":"failed","error":"invalid replay"},
                {"id":4,"status":"completed","result":golden}
            ])
        );
    }

    #[test]
    fn admission_rejects_duplicate_unknown_cancel_and_zero_id() {
        for request in [
            json!({"jobs":[job(1),job(1)],"cancel":[]}),
            json!({"jobs":[job(1)],"cancel":[2]}),
            json!({"jobs":[job(1)],"cancel":[1,1]}),
            json!({"jobs":[job(0)],"cancel":[]}),
            json!({"jobs":[],"cancel":[]}),
            json!({"jobs":[job(1)],"cancel":[],"extra":0}),
        ] {
            assert!(replay_batch(&request.to_string()).is_err());
        }
        assert!(replay_batch(r#"{"jobs":[],"jobs":[],"cancel":[]}"#).is_err());
    }

    #[test]
    fn bounds_count_and_bytes() {
        assert!(replay_batch(
            &json!({"jobs":(1..=9).map(job).collect::<Vec<_>>(),"cancel":[]}).to_string()
        )
        .is_err());
        assert!(replay_batch(&"x".repeat(MAX_BYTES + 1)).is_err());
        assert!(replay_batch(
            &json!({"jobs":[{"id":1,"world":"x".repeat(1024*1024+1),"events":"{}"}],"cancel":[]})
                .to_string()
        )
        .is_err());
    }
}
