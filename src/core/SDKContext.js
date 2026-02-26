// src/core/SDKContext.js

import { EventBus } from "../events/EventBus.js";
import { Store } from "../state/Store.js";

export class SDKContext {
  constructor(config) {
    this.config = config;
    this.events = new EventBus();
    this.store = new Store();

    
    this.signaling = null;
    this.webrtc = null;
    
  }

  dispose() {
    this.events.clear();
    this.store.reset();
  }
}
