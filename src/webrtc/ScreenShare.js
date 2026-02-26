export class ScreenShare {
  constructor() {
    this._stream = null;
  }

  async start(constraints = { video: true, audio: false }) {
    this._stream = await navigator.mediaDevices.getDisplayMedia(constraints);
    return this._stream;
  }

  stop() {
    if (!this._stream) return;

    this._stream.getTracks().forEach((t) => t.stop());
    this._stream = null;
  }

  get stream() {
    return this._stream;
  }
}
