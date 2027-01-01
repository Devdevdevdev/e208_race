/** Lets parts of the game communicate without knowing about each other. */
export class EventBus {
  #handlers = new Map();

  /**
   * Calls `handler(payload)` whenever `type` is emitted. Returns a function that unsubscribes.
   * As with addEventListener, aborting `signal` unsubscribes too.
   */
  on(type, handler, { signal } = {}) {
    if (signal?.aborted) return () => {};

    if (!this.#handlers.has(type)) this.#handlers.set(type, new Set());
    this.#handlers.get(type).add(handler);

    const off = () => this.off(type, handler);
    signal?.addEventListener('abort', off, { once: true });
    return off;
  }

  off(type, handler) {
    this.#handlers.get(type)?.delete(handler);
  }

  /** Runs the handlers immediately, in the order they subscribed. */
  emit(type, payload) {
    const handlers = this.#handlers.get(type);
    if (!handlers) return;
    // Loop over a copy: handlers may subscribe or unsubscribe others while running.
    for (const handler of [...handlers]) {
      if (handlers.has(handler)) handler(payload);
    }
  }
}
