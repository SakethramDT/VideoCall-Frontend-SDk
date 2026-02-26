export class SignalingClient {
  constructor({ wsUrl, token, eventBus, debug }) {
    this._wsUrl = wsUrl;
    this._token = token;
    this._eventBus = eventBus;
    this._debug = debug;

    this._ws = null;
    this._connected = false;

    this._connectedResolve = null;
    this._resetConnectedPromise();
  }

  /* ---------------- INTERNAL ---------------- */

  _resetConnectedPromise() {
    this._connectedPromise = new Promise((res) => {
      this._connectedResolve = res;
    });
  }

  _log(...args) {
    this._debug && console.log(...args);
  }

  _warn(...args) {
    this._debug && console.warn(...args);
  }

  /* ---------------- CONNECT ---------------- */

  connect() {
    if (this._ws) {
      this._warn("[Signaling] connect() ignored (already connected)");
      return;
    }

    this._log("[Signaling] connecting ->", this._wsUrl);

    this._connected = false;
    this._resetConnectedPromise();

    const ws = new WebSocket(this._wsUrl);
    this._ws = ws;

    ws.onopen = () => {
      if (this._ws !== ws) return;

      this._connected = true;
      this._log("[Signaling] WS connected");
      this._connectedResolve?.();
    };

    ws.onmessage = (event) => {
      if (this._ws !== ws) return;

      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch (err) {
        console.error("[Signaling] invalid JSON:", event.data);
        return;
      }

      const { type, payload } = msg;
      this._log("[WS EVENT]", type, payload);
      this._eventBus.emit(`signal:${type}`, payload);
    };

    ws.onclose = () => {
      if (this._ws !== ws) return;

      this._warn("[Signaling] WS closed");

      this._connected = false;
      this._ws = null;

      this._eventBus.emit("signaling-disconnected", { manual: false });
    };

    ws.onerror = (err) => {
      console.error("[Signaling] WS error", err);
    };
  }

  /* ---------------- STATE ---------------- */

  async whenConnected() {
    return this._connectedPromise;
  }

  isConnected() {
    return this._connected && this._ws?.readyState === WebSocket.OPEN;
  }

  /* ---------------- SEND ---------------- */

  send(type, payload) {
    if (!this.isConnected()) {
      this._warn("[Signaling] send skipped, WS not open:", type);
      return;
    }

    try {
      this._ws.send(JSON.stringify({ type, payload }));
    } catch (err) {
      console.error("[Signaling] send failed:", err);
    }
  }

  /* ---------------- CLOSE ---------------- */

  close({ emitDisconnectedEvent = true } = {}) {
    if (!this._ws) return;

    this._warn("[Signaling] closing WS");

    const ws = this._ws;
    this._ws = null;
    this._connected = false;

    try {
      ws.close();
    } catch {
      // no-op
    }

    if (emitDisconnectedEvent) {
      this._eventBus.emit("signaling-disconnected", { manual: true });
    }
  }
}