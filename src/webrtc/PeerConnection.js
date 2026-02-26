export class PeerConnection {
  constructor({ iceServers, eventBus }) {
    this._eventBus = eventBus;

    console.log("[ICE] servers =", iceServers);

    this._pc = new RTCPeerConnection({
      iceServers,
      bundlePolicy: "max-bundle",
      rtcpMuxPolicy: "require",
    });

    this._bindEvents();
  }

  _bindEvents() {
    this._pc.ontrack = (event) => {
      const [stream] = event.streams;
      const participantId =
        event.streams[0]?.id ||
        event.transceiver?.mid ||
        "remote";

      this._eventBus.emit("webrtc-track", {
        participantId,
        track: event.track,
        stream,
      });
    };

    this._pc.onicecandidate = (event) => {
      if (event.candidate) {
        console.log("[ICE] candidate", event.candidate.candidate);
        this._eventBus.emit("ice-candidate", event.candidate);
      }
    };

    this._pc.onicecandidateerror = (e) => {
      console.error("[ICE ERROR]", e);
    };

    this._pc.oniceconnectionstatechange = () => {
      console.log("[ICE STATE]", this._pc.iceConnectionState);
      this._eventBus.emit(
        "ice-state-changed",
        this._pc.iceConnectionState
      );
    };

    this._pc.onconnectionstatechange = () => {
      console.log("[PC STATE]", this._pc.connectionState);
    };
  }

  addTrack(track, stream) {
    this._pc.addTrack(track, stream);
  }

  async createOffer() {
    const offer = await this._pc.createOffer();
    await this._pc.setLocalDescription(offer);
    return offer;
  }

  async applyAnswer(answer) {
    await this._pc.setRemoteDescription(answer);
  }

  async applyOffer(offer) {
    await this._pc.setRemoteDescription(offer);
    const answer = await this._pc.createAnswer();
    await this._pc.setLocalDescription(answer);
    return answer;
  }

  async addIceCandidate(candidate) {
    if (!candidate) return;
    await this._pc.addIceCandidate(candidate);
  }

  close() {
    this._pc.getSenders().forEach((s) => s.track?.stop());
    this._pc.close();
  }
}
