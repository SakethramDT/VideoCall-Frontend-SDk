// src/events/EventBus.js

export class EventBus {
  constructor() {
    this._listeners = Object.create(null);
  }

  on(event, handler) {
    if (typeof handler !== "function") {
      throw new TypeError("Event handler must be a function");
    }

    if (!this._listeners[event]) {
      this._listeners[event] = new Set();
    }

    this._listeners[event].add(handler);

    // unsubscribe function (DX improvement)
    return () => this.off(event, handler);
  }

  off(event, handler) {
    const set = this._listeners[event];
    if (!set) return;
    set.delete(handler);
    if (set.size === 0) {
      delete this._listeners[event];
    }
  }

  emit(event, payload) {
    const set = this._listeners[event];
    if (!set) return;

    for (const handler of set) {
      try {
        handler(payload);
      } catch (err) {
        // SDK must never crash because of user code
        console.error(`[VideoSDK] Event error (${event})`, err);
      }
    }
  }

  clear() {
    this._listeners = Object.create(null);
  }
}
