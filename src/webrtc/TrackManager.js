export class TrackManager {
  constructor({ eventBus }) {
    this._events = eventBus;
    this._stream = null;
  }

  async enableCamera() {
    this._stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: true,
    });

    this._stream.getTracks().forEach((track) => {
      this._events.emit("local-track-added", {
        kind: track.kind,
        track,
      });
    });

    return this._stream;
  }

  disableCamera() {
    if (!this._stream) return;

    this._stream.getTracks().forEach((track) => track.stop());
    this._stream = null;

    this._events.emit("local-track-removed", { kind: "video" });
  }
}
