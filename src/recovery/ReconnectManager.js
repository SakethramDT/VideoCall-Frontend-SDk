// src/recovery/ReconnectManager.js

import { SignalTypes } from "../signaling/messages.js";

/**
 * ReconnectManager
 *
 * Responsibilities:
 * - Reconnect signaling
 * - Reset WebRTC state
 * - Re-establish mediasoup session correctly
 * - Re-send RTP capabilities (FIX-5)
 */
export class ReconnectManager {
  constructor({ signaling, webrtc, store, eventBus }) {
    this._signaling = signaling;
    this._webrtc = webrtc;
    this._store = store;
    this._events = eventBus;

    this._reconnecting = false;
    this._attempt = 0;
    this._maxAttempts = 5;
    this._enabled = true;
  }

  async handleDisconnect(payload = {}) {
    if (!this._enabled) return;
    if (payload?.manual) return;
    if (this._reconnecting) return;

    this._reconnecting = true;
    this._attempt = 0;

    this._store.setConnectionState("reconnecting");
    this._events.emit("reconnecting");

    while (this._attempt < this._maxAttempts) {
      try {
        await this._delay(this._backoff());
        await this._reconnect();
        this._reconnecting = false;
        this._attempt = 0;
        return;
      } catch (err) {
        this._attempt++;
      }
    }

    this._events.emit("error", new Error("Reconnect failed"));
  }

  async _reconnect() {
    /* ---------------------------------------------------------
     * 1️⃣ Reconnect signaling
     * --------------------------------------------------------- */
    this._signaling.connect();
    await this._signaling.whenConnected();

    /* ---------------------------------------------------------
     * 2️⃣ Reset mediasoup / WebRTC state
     * --------------------------------------------------------- */
    if (this._webrtc.transports?.send) {
      this._webrtc.transports.send.close();
    }
    if (this._webrtc.transports?.recv) {
      this._webrtc.transports.recv.close();
    }

    this._webrtc.transports = {};

    /* ---------------------------------------------------------
     * 3️⃣ Rejoin room (media-level)
     * --------------------------------------------------------- */
    const room = this._store.room;
    if (!room?.id) {
      throw new Error("Cannot reconnect: no room info");
    }

    this._signaling.send(SignalTypes.JOIN, {
      roomId: room.id,
      peerId: this._store.peerId,
      iceServers: this._store.iceServers,
      reconnect: true,
    });

    /* ---------------------------------------------------------
     * 4️⃣ FIX-5: RTP capabilities will be resent automatically
     * ---------------------------------------------------------
     * Flow:
     *   SFU → ROUTER_RTP_CAPS
     *   Client → CLIENT_RTP_CAPS
     *   SFU → CREATE_TRANSPORT
     *
     * SignalRouter handles this chain.
     */

    this._store.setConnectionState("connected");
    this._events.emit("reconnected");
  }

  _backoff() {
    return Math.min(1000 * 2 ** this._attempt, 15000);
  }

  _delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  destroy() {
    this._enabled = false;
    this._reconnecting = false;
  }
}
