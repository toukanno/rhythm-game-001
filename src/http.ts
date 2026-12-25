/**
 * Small fetch helpers.
 *
 * `fetch` only rejects on network failure, not on HTTP error statuses, so
 * a 404/500 response would otherwise be fed to `resp.json()` /
 * `decodeAudioData()` and surface as a confusing parse error (or, worse,
 * be silently swallowed). These helpers turn HTTP errors into thrown
 * Errors that callers can show to the user (issue #10).
 */

export function ensureOk(resp: Response, url: string): Response {
  if (!resp.ok) {
    throw new Error(`読み込みに失敗しました (HTTP ${resp.status}): ${url}`);
  }
  return resp;
}

export async function fetchJson<T>(url: string): Promise<T> {
  const resp = ensureOk(await fetch(url), url);
  return (await resp.json()) as T;
}
