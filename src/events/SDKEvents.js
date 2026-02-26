// src/events/SDKEvents.js

export const SDKEvents = Object.freeze({
  // lifecycle
  CONNECTING: "connecting",
  CONNECTED: "connected",
  DISCONNECTED: "disconnected",

  // room
  ROOM_JOINED: "room-joined",
  ROOM_LEFT: "room-left",

  // participants
  PARTICIPANT_JOINED: "participant-joined",
  PARTICIPANT_LEFT: "participant-left",

  // media
  TRACK_ADDED: "track-added",
  TRACK_REMOVED: "track-removed",
  LOCAL_STREAM: "local-stream",

  // screen
  SCREEN_SHARE_STARTED: "screen-share-started",
  SCREEN_SHARE_STOPPED: "screen-share-stopped",

  // errors
  ERROR: "error",

  // chat
  CHAT_MESSAGE: "chat-message",
  CHAT_ACK: "chat-ack",
  CHAT_ERROR: "chat-error",
  CHAT_READ: "chat-read",
});
