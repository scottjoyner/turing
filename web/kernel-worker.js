import init, { replay_world, replay_batch } from "./wasm-pkg/turing_core.js";
const ready = init();
self.onmessage = async ({data}) => {
  const id = data?.id;
  try {
    if (data?.version !== 1 || !Number.isSafeInteger(id)) throw new Error("invalid kernel request");
    await ready;
    let result;
    if (data.op === "world.replay" && typeof data.world === "string" && typeof data.events === "string") {
      result = JSON.parse(replay_world(data.world, data.events));
    } else if (data.op === "kernel.batch" && typeof data.input === "string") {
      result = JSON.parse(replay_batch(data.input));
    } else throw new Error("invalid kernel request");
    self.postMessage({id, ok: true, result});
  } catch (error) {
    self.postMessage({id, ok: false, error: String(error)});
  }
};
