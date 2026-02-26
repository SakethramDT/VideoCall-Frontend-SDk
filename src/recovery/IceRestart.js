// src/recovery/IceRestart.js

import { SignalTypes } from "../signaling/messages.js";

/**
 * IceRestart
 *
 * mediasoup-compatible ICE restart handler.
 *
 * IMPORTANT:
 * - Client MUST NOT create SDP offers for ICE restart
 * - ICE restart is done server-side via transport.restartIce()
 */
export class IceRestart {
  constructor({ signaling, store, eventBus }) {
    this._signaling = signaling;
    this._store = store;
    this._events = eventBus;
    this._restarting = false;
  }

  async restart() {
    if (this._restarting) return;
    if (this._store.connectionState !== "connected") return;

    this._restarting = true;

    try {
      // Ask SFU to restart ICE on all transports
      this._signaling.send(SignalTypes.ICE_RESTART);

      this._events.emit("ice-restart-requested");
    } catch (err) {
      this._events.emit("error", err);
    } finally {
      this._restarting = false;
    }
  }
}
