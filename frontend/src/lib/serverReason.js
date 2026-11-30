// Why the server refused, in the person's language — or '' when it did not say.
// Only a sentence WE wrote goes to the screen. Our routes (/api/kb/…) answer in `error`; our
// PocketBase hooks answer in `message` on a collection route — the same field PocketBase uses
// for its own English ("Failed to create record.", "Request entity too large.", "Conflict.").
// So a `message` passes only when it comes from a collection or one of our routes AND is not a
// sentence PocketBase / the HTTP layer writes itself; anything else (a proxy's page, an answer
// that is not our shape) says nothing and the caller shows the sentence for the status
// (findings F4-07, analysis 5 wave 1: the real 413 went through in English).
const PB_OWN = /^(Failed to |Something went wrong|An error occurred|The (request|authorized|collection is not)|Only superusers|You are not allowed to perform|(Invalid|Missing) or |Invalid (login|filter|batch|query|token)|Missing (auth|collection|required)|Batch )|^(Bad Request|Unauthorized|Forbidden|Not Found|Conflict|(Request Entity|Payload) Too Large|Too Many Requests|Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout)\.?$/i;

export function serverReason(err) {
  const r = err?.response;
  if (!r || typeof r !== 'object') return '';
  const own = typeof r.error === 'string' && r.error; // only our routes answer in `error`
  const m = own || r.data?.setup_code?.message || r.message;
  if (typeof m !== 'string' || !m || PB_OWN.test(m)) return '';
  // `url` is set by the SDK; a `message` from elsewhere (files, batch, realtime) is never ours
  return own || !err.url || /\/api\/(collections|kb)\//.test(err.url) ? m : '';
}

// What kind of failure it was — the three cases a person can act on differently:
//   'offline'  no answer at all (connection down, server unreachable, request cut off)
//   'server'   the server failed or is overloaded (5xx, 408, 429) — trying later helps
//   'refused'  the server answered "no" (4xx) — trying again does not help
export function failureKind(err) {
  const status = Number(err?.status) || 0;
  if (!status) return 'offline';
  if (status >= 500 || status === 408 || status === 429) return 'server';
  return 'refused';
}

// statuses with a sentence of their own in the catalogue (common:failure.<status>; 5xx share 500)
const OWN_SENTENCE = [400, 403, 404, 409, 413, 429];

// THE one place that turns a failed request into a sentence for the screen (analysis 5, x1-1/x1-3):
// the sentence our own server wrote (already in the person's language) is kept as it is;
// otherwise the status decides. Never empty, never PocketBase's English.
// `translate` = i18next.t (passed in so that this file stays free of imports and testable);
// without it only a general English sentence comes out.
export function failureReason(err, translate) {
  const own = serverReason(err);
  if (own) return own;
  const status = Number(err?.status) || 0;
  const key = !status ? 'common:misc.serverUnreachable'
    : status === 401 ? 'errors:auth.sessionEnded'
      : OWN_SENTENCE.includes(status) ? `common:failure.${status}`
        : status >= 500 ? 'common:failure.500' : 'common:misc.requestFailed';
  const text = translate ? translate(key) : '';
  // a catalogue that is not loaded yet gives the key back — then the general sentence
  return text && !key.endsWith(text) ? text : 'The request failed. Please try again.';
}
