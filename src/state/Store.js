// src/state/Store.js

export class Store {
  constructor() {
    this._state = {
      connectionState: "idle", // idle | connecting | connected | reconnecting | closed
      room: null,
      peerId: null,
      iceServers: [],
      participants: new Map(),
      localMedia: {
        audioEnabled: false,
        videoEnabled: false,
        screenEnabled: false,
      },
    };
  }

  /* ---------- getters ---------- */

  get connectionState() {
    return this._state.connectionState;
  }

  get room() {
    return this._state.room;
  }

  get participants() {
    return new Map(this._state.participants);
  }

  get peerId() {
    return this._state.peerId;
  }

  get iceServers() {
    return [...this._state.iceServers];
  }

  get localMedia() {
    return { ...this._state.localMedia };
  }

  /* ---------- mutations ---------- */

  setConnectionState(state) {
    this._state.connectionState = state;
  }

  setRoom(room) {
    this._state.room = room;
  }

  setPeerId(peerId) {
    this._state.peerId = peerId;
  }

  setIceServers(iceServers = []) {
    this._state.iceServers = Array.isArray(iceServers) ? [...iceServers] : [];
  }

  addParticipant(id, data) {
    this._state.participants.set(id, { ...data });
  }

  removeParticipant(id) {
    this._state.participants.delete(id);
  }

  updateParticipant(id, patch) {
    const existing = this._state.participants.get(id);
    if (!existing) return;
    this._state.participants.set(id, {
      ...existing,
      ...patch,
    });
  }

  setLocalMediaState(patch) {
    this._state.localMedia = {
      ...this._state.localMedia,
      ...patch,
    };
  }

  reset() {
    this._state.connectionState = "idle";
    this._state.room = null;
    this._state.peerId = null;
    this._state.iceServers = [];
    this._state.participants.clear();
    this._state.localMedia = {
      audioEnabled: false,
      videoEnabled: false,
      screenEnabled: false,
    };
  }
}
