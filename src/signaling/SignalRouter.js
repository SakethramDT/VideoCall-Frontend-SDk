export class SignalRouter {
  constructor({ eventBus, store, webrtc, signaling }) {
    this.e = eventBus;
    this.store = store;
    this.webrtc = webrtc;
    this.signaling = signaling;

    this.pendingProducers = [];
    this.consumedProducers = new Set();

    this.remoteStreams = new Map(); // peerId -> MediaStream
    this.producerMetaMap = new Map(); // producerId -> { peerId, kind, source }
    this.remoteConsumers = new Map(); // consumerId -> Consumer
    this.localProducersByTrackId = new Map(); // trackId -> Producer

    this.deviceLoaded = false;
    this.sendTransportReady = false;
    this.produceReadyEmitted = false;

    this.bind();
    console.log("[SignalRouter] initialized");
  }

  bind() {
    /* ================= ROOM ================= */

    this.e.on("signal:room-joined", ({ roomId }) => {
      console.log("[ROOM] joined", roomId);
      this.store.setRoom({ id: roomId });
    });

    this.e.on("signaling-disconnected", () => {
      console.warn("[SignalRouter] signaling disconnected");
      this.deviceLoaded = false;
      this.sendTransportReady = false;
      this.produceReadyEmitted = false;
      this.pendingProducers = [];
      this.consumedProducers.clear();
      this.remoteStreams.clear();
      this.producerMetaMap.clear();
      for (const consumer of this.remoteConsumers.values()) {
        try {
          consumer.close();
        } catch {
          // ignore
        }
      }
      this.remoteConsumers.clear();
      for (const producer of this.localProducersByTrackId.values()) {
        try {
          producer.close();
        } catch {
          // ignore
        }
      }
      this.localProducersByTrackId.clear();
    });

    /* ================= RTP CAPS ================= */

    this.e.on("signal:router-rtp-capabilities", async ({ rtpCapabilities }) => {
      console.log("[RTP] loading device");
      await this.webrtc.device.load({ routerRtpCapabilities: rtpCapabilities });

      this.deviceLoaded = true;

      this.signaling.send("client-rtp-capabilities", {
        rtpCapabilities: this.webrtc.device.rtpCapabilities,
      });

      this.maybeProduce();
    });

    /* ================= TRANSPORTS ================= */

    this.e.on("signal:create-transport", async ({ direction, transportOptions }) => {
      console.log("[TRANSPORT] create", direction);

      const iceServers = this.store.iceServers;

      const candidates = (transportOptions?.iceCandidates || []).map((c) => {
        const ip = c.address || c.ip || "unknown";
        return `${ip}:${c.port}/${c.protocol}`;
      });
      if (candidates.length) {
        console.log(`[ICE] ${direction} candidates:`, candidates);
      }

      if (!iceServers || !iceServers.length) {
        console.warn("[ICE] No ICE servers provided");
      } else {
        console.log("[ICE] Using ICE servers:", iceServers);
      }

      const mergedOptions = {
        ...transportOptions,
        iceServers,
        iceTransportPolicy: "all",
      };

      const transport =
        direction === "send"
          ? this.webrtc.device.createSendTransport(mergedOptions)
          : this.webrtc.device.createRecvTransport(mergedOptions);

      transport.on("connectionstatechange", (state) => {
        console.log(`[TRANSPORT:${direction}] connectionstatechange ->`, state);
      });

      /* ---- DTLS CONNECT ---- */
      transport.on("connect", async ({ dtlsParameters }, cb, eb) => {
        const handler = ({ transportId }) => {
          if (transportId !== transport.id) return;
          this.e.off("signal:transport-connected", handler);
          cb();
        };

        this.e.on("signal:transport-connected", handler);

        try {
          this.signaling.send("connect-transport", {
            roomId: this.store.room.id,
            peerId: this.store.peerId,
            transportId: transport.id,
            dtlsParameters,
          });
        } catch (err) {
          eb(err);
        }
      });

      /* ---- PRODUCE ---- */
      if (direction === "send") {
        transport.on("produce", async ({ kind, rtpParameters, appData }, cb, eb) => {
          const handler = ({ producerId }) => {
            this.e.off("signal:produced", handler);
            cb({ id: producerId });
          };

          this.e.on("signal:produced", handler);

          try {
            this.signaling.send("produce", {
              transportId: transport.id,
              kind,
              rtpParameters,
              appData,
            });
          } catch (err) {
            eb(err);
          }
        });

        this.webrtc.transports.send = transport;
        this.sendTransportReady = true;
        this.e.emit("send-transport-ready");
        this.maybeProduce();
      }

      /* ---- RECV READY ---- */
      if (direction === "recv") {
        this.webrtc.transports.recv = transport;

        for (const producer of this.pendingProducers) {
          this.consumeProducer(producer);
        }
        this.pendingProducers = [];
      }
    });

    /* ================= LOCAL MEDIA ================= */

    this.e.on("local-track-added", ({ track, encodings, codecOptions, source, appData }) => {
      console.log("[LOCAL TRACK]", track.kind, track.id);
      if (!this.webrtc.transports.send) {
        console.warn("[PRODUCE] send transport not ready, skipping track", track.id);
        return;
      }

      const resolvedSource =
        source ||
        appData?.source ||
        (track.kind === "video" ? "camera" : "microphone");

      const videoEncodings =
        Array.isArray(encodings) && encodings.length
          ? encodings
          : [{ maxBitrate: 2_500_000, maxFramerate: 30, scaleResolutionDownBy: 1 }];

      const videoCodecOptions =
        codecOptions && typeof codecOptions === "object"
          ? codecOptions
          : { videoGoogleStartBitrate: 1500 };

      this.webrtc.transports.send
      .produce({
        track,
        appData: {
          ...appData,
          source: resolvedSource,
        },
        encodings:
          track.kind === "video"
            ? videoEncodings
            : undefined,
        codecOptions:
          track.kind === "video"
            ? videoCodecOptions
            : undefined,
      })
      .then((producer) => {
        this.localProducersByTrackId.set(track.id, producer);

        producer.on("transportclose", () => {
          this.localProducersByTrackId.delete(track.id);
        });
        producer.on("close", () => {
          this.localProducersByTrackId.delete(track.id);
        });

        track.addEventListener(
          "ended",
          () => {
            this.closeProducerByTrackId(track.id);
            this.e.emit("local-track-ended", {
              trackId: track.id,
              kind: track.kind,
              source: resolvedSource,
            });
          },
          { once: true }
        );
      })
      .catch((err) => {
        console.error("[PRODUCE] failed", err);
      });
    });

    this.e.on("local-track-removed", ({ trackId, source, kind }) => {
      if (trackId) {
        this.closeProducerByTrackId(trackId);
        return;
      }

      const trackIdsToClose = [];
      for (const [id, producer] of this.localProducersByTrackId.entries()) {
        const producerSource = producer?.appData?.source;
        const sourceMatches = !source || source === producerSource;
        const kindMatches = !kind || kind === producer.kind;
        if (sourceMatches && kindMatches) {
          trackIdsToClose.push(id);
        }
      }

      for (const id of trackIdsToClose) {
        this.closeProducerByTrackId(id);
      }
    });

    /* ================= REMOTE PRODUCERS ================= */

    this.e.on("signal:new-producer", (meta) => {
      console.log("[NEW PRODUCER]", meta);

      this.producerMetaMap.set(meta.producerId, {
        peerId: meta.peerId,
        kind: meta.kind,
        source:
          meta?.source ||
          meta?.appData?.source ||
          (meta.kind === "video" ? "camera" : "microphone"),
      });

      if (!this.webrtc.transports.recv) {
        this.pendingProducers.push(meta);
        return;
      }

      this.consumeProducer(meta);
    });

    this.e.on("signal:producer-closed", ({ producerId, peerId, source, kind }) => {
      if (!producerId) return;

      const producerMeta = this.producerMetaMap.get(producerId);
      const resolvedPeerId = peerId || producerMeta?.peerId;
      const resolvedSource =
        source ||
        producerMeta?.source ||
        (kind === "video" ? "camera" : "microphone");

      this.producerMetaMap.delete(producerId);
      this.consumedProducers.delete(producerId);
      this.pendingProducers = this.pendingProducers.filter(
        (producer) => producer?.producerId !== producerId
      );

      if (resolvedPeerId) {
        this.e.emit("webrtc-track-ended", {
          participantId: resolvedPeerId,
          source: resolvedSource,
          producerId,
        });
      }
    });

    this.e.on("signal:peer-left", ({ peerId }) => {
      this.remoteStreams.delete(peerId);

      for (const [producerId, producerMeta] of this.producerMetaMap.entries()) {
        if (producerMeta?.peerId === peerId) {
          this.producerMetaMap.delete(producerId);
          this.consumedProducers.delete(producerId);
        }
      }

      this.e.emit("participant-left", {
        id: peerId,
        participantId: peerId,
      });
    });

    /* ================= CHAT ================= */

    this.e.on("signal:chat:new", (payload) => {
      this.e.emit("chat-message", payload);
    });

    this.e.on("signal:chat:ack", (payload) => {
      this.e.emit("chat-ack", payload);
    });

    this.e.on("signal:chat:error", (payload) => {
      this.e.emit("chat-error", payload);
    });

    this.e.on("signal:chat:read", (payload) => {
      this.e.emit("chat-read", payload);
    });

    /* ================= CONSUME ================= */

    this.e.on("signal:consume", async ({ consumerOptions }) => {
      console.log("[CONSUME OPTIONS]", consumerOptions);
      try {
        const producerMeta = this.producerMetaMap.get(consumerOptions.producerId);
        const peerId = producerMeta?.peerId || consumerOptions?.appData?.peerId;
        if (!peerId) {
          console.warn("Missing peerId for producer", consumerOptions.producerId);
          return;
        }

        const source =
          producerMeta?.source ||
          consumerOptions?.appData?.source ||
          (consumerOptions?.kind === "video" ? "camera" : "microphone");

        const consumer = await this.webrtc.transports.recv.consume(
          consumerOptions
        );
        this.remoteConsumers.set(consumer.id, consumer);
        const trackId = consumer.track?.id;

        let trackEndedEmitted = false;
        const emitTrackEnded = () => {
          if (trackEndedEmitted) return;
          trackEndedEmitted = true;
          this.e.emit("webrtc-track-ended", {
            participantId: peerId,
            trackId,
            source,
            consumerId: consumer.id,
            producerId: consumerOptions.producerId,
          });
        };

        consumer.on("transportclose", () => {
          this.remoteConsumers.delete(consumer.id);
          emitTrackEnded();
        });
        consumer.on("trackended", () => {
          console.warn("[REMOTE TRACK ENDED]", consumer.id, consumer.track?.kind);
          this.remoteConsumers.delete(consumer.id);
          emitTrackEnded();
        });
        consumer.on("producerclose", () => {
          this.remoteConsumers.delete(consumer.id);
          this.consumedProducers.delete(consumerOptions.producerId);
          this.producerMetaMap.delete(consumerOptions.producerId);
          emitTrackEnded();
        });

        let stream = this.remoteStreams.get(peerId);
        if (!stream) stream = new MediaStream();

        stream.addTrack(consumer.track);
        this.remoteStreams.set(peerId, stream);

        this.signaling.send("resume-consumer", { consumerId: consumer.id });

        console.log(
          "[REMOTE STREAM]",
          peerId,
          stream.getTracks().map((t) => `${t.kind}:${t.readyState}`)
        );

        this.e.emit("webrtc-track", {
          participantId: peerId,
          track: consumer.track,
          stream,
          consumerId: consumer.id,
          source,
          producerId: consumerOptions.producerId,
        });
      } catch (err) {
        console.error("[CONSUME] failed", err);
        this.consumedProducers.delete(consumerOptions?.producerId);
      }
    });
  }

  /* ================= HELPERS ================= */

  maybeProduce() {
    if (this.deviceLoaded && this.sendTransportReady && !this.produceReadyEmitted) {
      this.produceReadyEmitted = true;
      console.log("[MEDIA] ready to start camera");
      this.e.emit("media-produce-ready");
    }
  }

  consumeProducer({ producerId, peerId }) {
    const resolvedPeerId = peerId || this.producerMetaMap.get(producerId)?.peerId;
    if (resolvedPeerId === this.store.peerId) return;
    if (this.consumedProducers.has(producerId)) return;
    if (!this.signaling.isConnected()) return;

    this.signaling.send("consume", {
      producerId,
      transportId: this.webrtc.transports.recv.id,
      rtpCapabilities: this.webrtc.device.rtpCapabilities,
    });
    this.consumedProducers.add(producerId);
  }

  closeProducerByTrackId(trackId) {
    const producer = this.localProducersByTrackId.get(trackId);
    if (!producer) return;

    const source =
      producer?.appData?.source ||
      (producer?.kind === "video" ? "camera" : "microphone");

    this.signaling.send("close-producer", {
      producerId: producer.id,
      source,
      kind: producer.kind,
    });

    try {
      producer.close();
    } catch {
      // ignore
    }
    this.localProducersByTrackId.delete(trackId);
  }

  sendChat(payload) {
    this.signaling.send("chat:send", payload);
  }

  sendChatRead(payload) {
    this.signaling.send("chat:read", payload);
  }
}
