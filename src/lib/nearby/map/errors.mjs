/**
 * Structured errors for the "nearby users" map adapter layer.
 *
 * The page must be able to fall back to the list view without pretending the
 * map loaded, so every failure is surfaced as a `MapControllerError` with a
 * stable `code`:
 *   - `not_configured`  no provider has a usable key; the page should degrade
 *                        to the list and show the "map not configured" copy.
 *   - `map_unavailable` every configured provider failed (SDK load, timeout,
 *                        auth error, or all of them were already marked as
 *                        failed today). The page should degrade to the list
 *                        and offer a retry entry point.
 *
 * `sessionStorage` is never the only record: the caught cause is attached as
 * `cause` and `providersTried` / `skippedProviders` are attached for the page
 * status line and for debugging.
 */

/** @typedef {'not_configured'|'map_unavailable'} MapErrorCode */

export const MAP_ERROR_CODES = Object.freeze({
  NOT_CONFIGURED: 'not_configured',
  MAP_UNAVAILABLE: 'map_unavailable',
});

export class MapControllerError extends Error {
  /**
   * @param {MapErrorCode} code
   * @param {string} message
   * @param {{provider?:string|null, reason?:string|null, cause?:unknown,
   *          providersTried?:string[], skippedProviders?:string[]}} [details]
   */
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'MapControllerError';
    this.code = code;
    this.provider = details.provider ?? null;
    this.reason = details.reason ?? null;
    this.cause = details.cause ?? null;
    this.providersTried = Array.isArray(details.providersTried) ? [...details.providersTried] : [];
    this.skippedProviders = Array.isArray(details.skippedProviders) ? [...details.skippedProviders] : [];
  }

  toJSON() {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      provider: this.provider,
      reason: this.reason,
      providersTried: [...this.providersTried],
      skippedProviders: [...this.skippedProviders],
      cause: this.cause instanceof Error ? this.cause.message : this.cause ?? null,
    };
  }
}

export function isMapControllerError(value) {
  return value instanceof MapControllerError
    || Boolean(value && typeof value === 'object' && value.name === 'MapControllerError' && typeof value.code === 'string');
}

/**
 * Coerce an arbitrary thrown value into a structured map error.
 * @param {unknown} error
 * @param {{provider?:string|null, reason?:string|null}} [details]
 * @returns {MapControllerError}
 */
export function toMapControllerError(error, details = {}) {
  if (isMapControllerError(error)) {
    if (!error.provider && details.provider) error.provider = details.provider;
    if (!error.reason && details.reason) error.reason = details.reason;
    return /** @type {MapControllerError} */ (error);
  }
  const message = error instanceof Error ? error.message : String(error ?? 'unknown map error');
  return new MapControllerError(MAP_ERROR_CODES.MAP_UNAVAILABLE, message, {
    provider: details.provider ?? null,
    reason: details.reason ?? null,
    cause: error,
  });
}
