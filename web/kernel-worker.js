import init, { replay_world } from "./wasm-pkg/turing_core.js";
const ready = init();
self.onmessage = async ({data}) => {
  const id = data?.id;
  try {
    if (data?.version !== 1 || data.op !== "world.replay" ||
        !Number.isSafeInteger(id) || typeof data.world !== "string" ||
        typeof data.events !== "string") throw new Error("invalid kernel request");
    await ready;
    const result = JSON.parse(replay_world(data.world, data.events));
    self.postMessage({id, ok: true, result});
  } catch (error) {
    self.postMessage({id, ok: false, error: String(error)});
  }
};
