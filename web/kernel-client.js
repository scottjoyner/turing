// Single-flight worker host. A timeout destroys the guest, never falls back to JS.
export class KernelClient {
  constructor(makeWorker, timeoutMs = 5000) {
    this.makeWorker = makeWorker;
    this.timeoutMs = timeoutMs;
    this.worker = null;
    this.pending = null;
    this.nextId = 1;
  }
  replay(world, events) {
    if (this.pending) return Promise.reject(new Error("kernel busy"));
    if (typeof world !== "string" || typeof events !== "string")
      return Promise.reject(new Error("expected JSON strings"));
    const encoder = new TextEncoder();
    if (world.length > 1048576 || events.length > 4194304 ||
        encoder.encode(world).length > 1048576 || encoder.encode(events).length > 4194304)
      return Promise.reject(new Error("input budget exceeded"));
    return this.#request({op: "world.replay", world, events});
  }
  batch(input) {
    if (typeof input !== "string" || input.length > 8388608 || new TextEncoder().encode(input).length > 8388608)
      return Promise.reject(new Error("batch input budget exceeded"));
    return this.#request({op: "kernel.batch", input});
  }
  #request(payload) {
    if (this.pending) return Promise.reject(new Error("kernel busy"));
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      try {
        const worker = this.worker ??= this.makeWorker();
        const timer = setTimeout(() => this.cancel("kernel timeout"), this.timeoutMs);
        this.pending = {id, resolve, reject, timer};
        worker.onmessage = ({data}) => {
          if (this.worker !== worker || this.pending?.id !== id) return;
          if (data?.id !== id || typeof data.ok !== "boolean") {
            this.cancel("invalid kernel response"); return;
          }
          const p = this.pending;
          this.pending = null;
          clearTimeout(p.timer);
          if (data.ok) p.resolve(data.result);
          else p.reject(new Error(String(data.error)));
        };
        worker.onerror = () => {
          if (this.worker === worker) this.cancel("kernel worker failed");
        };
        worker.postMessage({version: 1, id, ...payload});
      } catch (error) {
        if (this.pending) this.cancel(String(error));
        else reject(error);
      }
    });
  }
  cancel(reason = "kernel cancelled") {
    const p = this.pending;
    this.pending = null;
    this.worker?.terminate();
    this.worker = null;
    if (p) { clearTimeout(p.timer); p.reject(new Error(reason)); }
  }
}
