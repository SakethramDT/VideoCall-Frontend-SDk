import { createSDKConfig } from "./SDKConfig.js";
import { SDKContext } from "./SDKContext.js";
import { SignalingClient } from "../signaling/SignalingClient.js";
import { SignalRouter } from "../signaling/SignalRouter.js";
import { TrackManager } from "../webrtc/TrackManager.js";
import { MediasoupDevice } from "../webrtc/MediasoupDevice.js";
import { ScreenShare } from "../webrtc/ScreenShare.js";
import { RoomController } from "../room/RoomController.js";
import { SDKEvents } from "../events/SDKEvents.js";
import { ReconnectManager } from "../recovery/ReconnectManager.js";
import { IceRestart } from "../recovery/IceRestart.js";

export class VideoSDK {
  constructor(userConfig) {
    this._config = createSDKConfig(userConfig);
    this._context = new SDKContext(this._config);

    this._signaling = null;
    this._signalRouter = null;

    this._initialized = false;
    this._destroyed = false;
    this._joined = false;
    this._cameraStream = null;
    this._screenStream = null;
  }

  /* =========================================================
   * LIFECYCLE
   * ========================================================= */

  async init() {
    this._ensureAlive();
    if (this._initialized) return;

    this._signaling = new SignalingClient({
      wsUrl: this._config.wsUrl,
      token: this._config.token,
      eventBus: this._context.events,
      debug: this._config.debug,
    });

    this._context.signaling = this._signaling;

    this._context.webrtc = {
      device: new MediasoupDevice(),
      transports: {},
      tracks: new TrackManager({
        eventBus: this._context.events,
      }),
      screen: new ScreenShare(),
    };

    this._roomController = new RoomController({
      eventBus: this._context.events,
      store: this._context.store,
    });

    this._iceRestart = new IceRestart({
      signaling: this._signaling,
      store: this._context.store,
      eventBus: this._context.events,
    });

    this._reconnectManager = new ReconnectManager({
      signaling: this._signaling,
      webrtc: this._context.webrtc,
      store: this._context.store,
      eventBus: this._context.events,
    });

    this._context.events.on("signaling-disconnected", (payload) => {
      this._reconnectManager.handleDisconnect(payload);
    });

    this._signalRouter = new SignalRouter({
      eventBus: this._context.events,
      store: this._context.store,
      webrtc: this._context.webrtc,
      signaling: this._signaling,
    });

    this._context.events.on("media-produce-ready", () => {
      this._context.events.emit("sdk:media-produce-ready");
    });

    this._context.events.emit(SDKEvents.CONNECTING);

    this._signaling.connect();
    await this._signaling.whenConnected();

    this._context.store.setConnectionState("connected");
    this._context.events.emit(SDKEvents.CONNECTED);

    this._initialized = true;
  }

  destroy() {
    if (this._destroyed) return;

    this._joined = false;
    this._initialized = false;
    this._stopStream(this._cameraStream);
    this._stopStream(this._screenStream);
    this._cameraStream = null;
    this._screenStream = null;

    this._reconnectManager?.destroy?.();
    this._iceRestart?.destroy?.();

    this._signaling?.close({ emitDisconnectedEvent: false });
    this._signaling = null;
    this._signalRouter = null;

    this._context.dispose();

    this._destroyed = true;
  }

  /* =========================================================
   * ROOM
   * ========================================================= */

  async joinRoom(roomId, { peerId }) {
    this._ensureReady();

    if (!roomId || typeof roomId !== "string") {
      throw new Error("roomId (string) is required");
    }

    if (!peerId || typeof peerId !== "string") {
      throw new Error("peerId (string) is required");
    }

    this.roomId = roomId;
    this.peerId = peerId;
    this._context.store.setPeerId(peerId);

    const res = await fetch(
      `${this._config.apiBaseUrl}/v1/ice/credentials?room_id=${encodeURIComponent(roomId)}`,
      {
        headers: {
          Authorization: `Bearer ${this._config.token}`,
          "X-Tenant-Id": this._config.tenantId,
          "ngrok-skip-browser-warning": "true",
        },
      }
    );

    if (!res.ok) {
      throw new Error(`Failed to fetch ICE servers (${res.status})`);
    }

    const data = await res.json();
    const iceServers = Array.isArray(data?.iceServers) ? data.iceServers : [];

    this._context.store.setIceServers(iceServers);

    if (this._joined) {
      console.warn("[VideoSDK] joinRoom ignored (already joined)");
      return;
    }

    this._joined = true;

    console.log("[VideoSDK] JOIN ->", roomId, peerId);

    this._signaling.send("join", {
      roomId,
      peerId,
      iceServers,
    });
  }

  async leaveRoom() {
    if (!this._initialized) return;

    await this.media.stopScreenShare();

    this._joined = false;
    this._context.store.setIceServers([]);
    this._context.store.setConnectionState("closed");

    this._signaling?.close({ emitDisconnectedEvent: false });
  }

  /* =========================================================
   * MEDIA
   * ========================================================= */

  get media() {
    const context = this._context;
    const sdk = this;

    return {
      async enableCamera({
        audio = true,
        video = true,
        videoEncodings,
        videoCodecOptions,
      } = {}) {
        console.log("[Media] enableCamera()");

        await sdk._waitForSendTransport(context);

        const stream = await navigator.mediaDevices.getUserMedia({ audio, video });
        sdk._cameraStream = stream;

        for (const track of stream.getTracks()) {
          context.events.emit("local-track-added", {
            track,
            source: track.kind === "video" ? "camera" : "microphone",
            encodings: track.kind === "video" ? videoEncodings : undefined,
            codecOptions: track.kind === "video" ? videoCodecOptions : undefined,
          });
        }

        context.store.setLocalMediaState({
          audioEnabled: Boolean(stream.getAudioTracks().length),
          videoEnabled: Boolean(stream.getVideoTracks().length),
        });

        return stream;
      },

      async startScreenShare({
        video = true,
        audio = false,
        videoEncodings = [{ maxBitrate: 1_500_000, maxFramerate: 30, scaleResolutionDownBy: 1 }],
        videoCodecOptions = { videoGoogleStartBitrate: 1000 },
      } = {}) {
        console.log("[Media] startScreenShare()");

        if (sdk._screenStream) {
          return sdk._screenStream;
        }

        await sdk._waitForSendTransport(context);

        const stream = await context.webrtc.screen.start({ video, audio });
        sdk._screenStream = stream;

        for (const track of stream.getTracks()) {
          context.events.emit("local-track-added", {
            track,
            source: "screen",
            appData: { source: "screen" },
            encodings: track.kind === "video" ? videoEncodings : undefined,
            codecOptions: track.kind === "video" ? videoCodecOptions : undefined,
          });

          track.addEventListener(
            "ended",
            () => {
              context.events.emit("local-track-removed", {
                trackId: track.id,
                kind: track.kind,
                source: "screen",
              });

              const liveTracks = stream
                .getTracks()
                .filter((item) => item.readyState === "live");

              if (!liveTracks.length) {
                sdk._screenStream = null;
                context.store.setLocalMediaState({ screenEnabled: false });
                context.events.emit("screen-share-stopped");
              }
            },
            { once: true }
          );
        }

        context.store.setLocalMediaState({ screenEnabled: true });
        context.events.emit("screen-share-started", stream);
        return stream;
      },

      async stopScreenShare() {
        if (!sdk._screenStream) return;

        console.log("[Media] stopScreenShare()");
        const stream = sdk._screenStream;
        sdk._screenStream = null;

        for (const track of stream.getTracks()) {
          context.events.emit("local-track-removed", {
            trackId: track.id,
            kind: track.kind,
            source: "screen",
          });
        }

        context.webrtc.screen.stop();
        sdk._stopStream(stream);
        context.store.setLocalMediaState({ screenEnabled: false });
        context.events.emit("screen-share-stopped");
      },
    };
  }

  /* =========================================================
   * CHAT
   * ========================================================= */

  get chat() {
    const sdk = this;
    const context = this._context;

    return {
      async sendMessage({
        text,
        clientMessageId,
        metadata = {},
        senderName,
      }) {
        sdk._ensureReady();
        if (!sdk._joined) {
          throw new Error("Join a room before sending chat messages");
        }

        const payload = {
          roomId: sdk.roomId,
          text,
          clientMessageId,
          metadata,
          senderName,
        };
        sdk._signalRouter?.sendChat(payload);
      },

      async markRead({ lastReadMessageId, readAt } = {}) {
        sdk._ensureReady();
        if (!sdk._joined) return;
        sdk._signalRouter?.sendChatRead({
          roomId: sdk.roomId,
          lastReadMessageId,
          readAt: readAt || new Date().toISOString(),
        });
      },

      async fetchHistory({ roomId, before, limit = 50 } = {}) {
        sdk._ensureReady();
        const targetRoomId = roomId || sdk.roomId;
        if (!targetRoomId) return [];

        const query = new URLSearchParams();
        if (before) query.set("before", before);
        if (limit) query.set("limit", String(limit));

        const url = `${context.config.apiBaseUrl}/v1/chat/rooms/${encodeURIComponent(
          targetRoomId
        )}/messages${query.toString() ? `?${query.toString()}` : ""}`;

        const response = await fetch(url, {
          headers: {
            Authorization: `Bearer ${context.config.token}`,
            "X-Tenant-Id": context.config.tenantId,
            "ngrok-skip-browser-warning": "true",
          },
        });
        if (!response.ok) {
          throw new Error(`Failed to fetch chat history (${response.status})`);
        }
        const data = await response.json();
        return Array.isArray(data?.items) ? data.items : [];
      },
    };
  }

  /* =========================================================
   * PARTICIPANTS
   * ========================================================= */

  get participants() {
    this._ensureReady();
    return this._roomController.getParticipants();
  }

  /* =========================================================
   * EVENTS
   * ========================================================= */

  on(event, handler) {
    return this._context.events.on(event, handler);
  }

  off(event, handler) {
    this._context.events.off(event, handler);
  }

  /* =========================================================
   * GUARDS
   * ========================================================= */

  _ensureAlive() {
    if (this._destroyed) {
      throw new Error("VideoSDK instance is destroyed");
    }
  }

  _ensureReady() {
    this._ensureAlive();
    if (!this._initialized) {
      throw new Error("VideoSDK.init() must be called first");
    }
  }

  async _waitForSendTransport(context) {
    if (context.webrtc.transports.send) return;

    await new Promise((resolve) => {
      const off = context.events.on("send-transport-ready", () => {
        off();
        resolve();
      });
    });
  }

  _stopStream(stream) {
    if (!stream) return;
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {
      }
    }
  }
}
