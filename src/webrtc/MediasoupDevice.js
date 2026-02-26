import { Device } from "mediasoup-client";

export class MediasoupDevice {
  constructor() {
    this._device = new Device();
  }

  async load({routerRtpCapabilities}) {
    if (this._device.loaded) return;
    await this._device.load({ routerRtpCapabilities });
  }

  get rtpCapabilities() {
    return this._device.rtpCapabilities;
  }

  canProduce(kind) {
    return this._device.canProduce(kind);
  }

  createSendTransport(params) {
    return this._device.createSendTransport(params);
  }

  createRecvTransport(params) {
    return this._device.createRecvTransport(params);
  }
}
