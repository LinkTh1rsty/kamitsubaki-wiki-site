export const DEFAULT_PRESENCE_TIMING = Object.freeze({ heartbeatSeconds: 30, presenceTimeoutSeconds: 90 });

// Presence rows are retained for seven days. The online window must fit inside it.
export const PRESENCE_RETENTION_SECONDS = 7 * 24 * 60 * 60;

export function isValidPresenceTiming(heartbeatSeconds, presenceTimeoutSeconds) {
  return Number.isSafeInteger(heartbeatSeconds) && heartbeatSeconds > 0 &&
    Number.isSafeInteger(presenceTimeoutSeconds) && presenceTimeoutSeconds >= 2 * heartbeatSeconds &&
    presenceTimeoutSeconds <= PRESENCE_RETENTION_SECONDS;
}
