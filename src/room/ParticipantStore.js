// src/room/ParticipantStore.js

/**
 * Internal participant state store.
 * 
 * Responsibilities:
 * - Maintain authoritative participant list
 * - Map tracks → participants
 * - Prevent duplicates
 * - Allow safe reads (no mutation leaks)
 *
 * This store is INTERNAL to the SDK.
 * UI / apps must never mutate this directly.
 */
export class ParticipantStore {
  constructor() {
    /**
     * Map<participantId, Participant>
     */
    this._participants = new Map();
  }

  /* ------------------------------------------------------------------
   * Participant lifecycle
   * ------------------------------------------------------------------ */

  addParticipant(participantId, meta = {}) {
    if (!participantId) return;

    if (this._participants.has(participantId)) {
      return; // idempotent
    }

    this._participants.set(participantId, {
      id: participantId,
      tracks: new Map(),   // Map<trackId, { track, stream }>
      meta: { ...meta }
    });
  }

  removeParticipant(participantId) {
    if (!participantId) return;
    this._participants.delete(participantId);
  }

  hasParticipant(participantId) {
    return this._participants.has(participantId);
  }

  /* ------------------------------------------------------------------
   * Track management
   * ------------------------------------------------------------------ */

  addTrack(participantId, track, stream) {
    if (!participantId || !track) return;

    const participant = this._participants.get(participantId);
    if (!participant) return;

    participant.tracks.set(track.id, {
      track,
      stream
    });
  }

  removeTrack(participantId, trackId) {
    if (!participantId || !trackId) return;

    const participant = this._participants.get(participantId);
    if (!participant) return;

    participant.tracks.delete(trackId);
  }

  clearTracks(participantId) {
    const participant = this._participants.get(participantId);
    if (!participant) return;

    participant.tracks.clear();
  }

  /* ------------------------------------------------------------------
   * Metadata updates (future-proof)
   * ------------------------------------------------------------------ */

  updateParticipantMeta(participantId, patch = {}) {
    const participant = this._participants.get(participantId);
    if (!participant) return;

    participant.meta = {
      ...participant.meta,
      ...patch
    };
  }

  /* ------------------------------------------------------------------
   * Safe read APIs (NO mutation exposure)
   * ------------------------------------------------------------------ */

  getParticipant(participantId) {
    const participant = this._participants.get(participantId);
    if (!participant) return null;

    return {
      id: participant.id,
      meta: { ...participant.meta },
      tracks: Array.from(participant.tracks.values()).map((t) => ({
        track: t.track,
        stream: t.stream
      }))
    };
  }

  getAllParticipants() {
    return Array.from(this._participants.values()).map((participant) => ({
      id: participant.id,
      meta: { ...participant.meta },
      tracks: Array.from(participant.tracks.values()).map((t) => ({
        track: t.track,
        stream: t.stream
      }))
    }));
  }

  getParticipantCount() {
    return this._participants.size;
  }

  /* ------------------------------------------------------------------
   * Reset (room leave / reconnect)
   * ------------------------------------------------------------------ */

  clear() {
    this._participants.clear();
  }
}
