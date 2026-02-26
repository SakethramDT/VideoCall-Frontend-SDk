// src/room/RoomController.js

import { SDKEvents } from "../events/SDKEvents.js";
import { ParticipantStore } from "./ParticipantStore.js";

export class RoomController {
  constructor({ eventBus, store }) {
    this._events = eventBus;
    this._store = store;
    this._participants = new ParticipantStore();
    this._roomSet = false;

    this._bind();
  }

  _emitAlias(sourceEvent, targetEvent, payload) {
    // Avoid infinite loops when source and target names are identical.
    if (!targetEvent || sourceEvent === targetEvent) return;
    this._events.emit(targetEvent, payload);
  }

  _bind() {
    /* ---------- signaling ---------- */

    this._events.on("signal:room-joined", ({ roomId }) => {
      if (this._roomSet) return;
      this._roomSet = true;

      this._store.setRoom({ id: roomId });
      this._emitAlias("signal:room-joined", SDKEvents.ROOM_JOINED, { roomId });
    });

    this._events.on("room-left", () => {
      this._roomSet = false;
      this._participants.clear();
      this._emitAlias("room-left", SDKEvents.ROOM_LEFT);
    });

    this._events.on("participant-joined", (payload) => {
      this._participants.addParticipant(payload.id, payload);
      this._emitAlias("participant-joined", SDKEvents.PARTICIPANT_JOINED, payload);
    });

    this._events.on("participant-left", (payload) => {
      const participantId = payload?.participantId || payload?.id;
      if (!participantId) return;
      this._participants.removeParticipant(participantId);
      this._emitAlias("participant-left", SDKEvents.PARTICIPANT_LEFT, payload);
    });

    /* ---------- webrtc ---------- */

    this._events.on("webrtc-track", ({ participantId, track, stream }) => {
      if (!this._participants.hasParticipant(participantId)) {
        this._participants.addParticipant(participantId, { participantId });
      }
      this._participants.addTrack(participantId, track, stream);
      this._emitAlias("webrtc-track", SDKEvents.TRACK_ADDED, {
        participantId,
        track,
        stream,
      });
    });

    /* ---------- screen share ---------- */

    this._events.on("screen-share-started", (stream) => {
      this._emitAlias("screen-share-started", SDKEvents.SCREEN_SHARE_STARTED, stream);
    });

    this._events.on("screen-share-stopped", () => {
      this._emitAlias("screen-share-stopped", SDKEvents.SCREEN_SHARE_STOPPED);
    });

    /* ---------- errors ---------- */

    this._events.on("error", (err) => {
      this._emitAlias("error", SDKEvents.ERROR, err);
    });
  }

  getParticipants() {
    return this._participants.getAllParticipants();
  }
}
