// src/core/SDKConfig.js

export function createSDKConfig(input) {
  if (!input || typeof input !== "object") {
    throw new TypeError("VideoSDK config must be an object");
  }

  const {
    apiBaseUrl,
    wsUrl,
    token,
    tenantId = "local-tenant",
    debug = false,
  } = input;

  if (!apiBaseUrl || typeof apiBaseUrl !== "string") {
    throw new Error("apiBaseUrl (string) is required");
  }

  if (!wsUrl || typeof wsUrl !== "string") {
    throw new Error("wsUrl (string) is required");
  }

  if (!token || typeof token !== "string") {
    throw new Error("token (string) is required");
  }

  if (!tenantId || typeof tenantId !== "string") {
    throw new Error("tenantId (string) is required");
  }

  const config = {
    apiBaseUrl,
    wsUrl,
    token,
    tenantId,
    debug: Boolean(debug),
  };

  return Object.freeze(config);
}
