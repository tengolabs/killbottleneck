// Public demo mode (KB_DEMO=1, 21 Nov 2026).
//
// A hosted demo instance that anyone opens from the website with one click — no sign-up,
// no password. Every visitor is signed in as the same seeded account (KB_DEMO_EMAIL) and
// the instance is rebuilt from scratch every night and after every release
// (cloud/ukazka/ukazka-reset.sh), so ordinary changes are allowed: visitors may edit maps,
// calendars, the org structure, rules, use the assistant and images.
//
// Locked are only the things that would harm someone OUTSIDE the demo, or lock the other
// visitors out until the nightly reset:
//   1. outgoing e-mail (invites and shares would turn the demo into a spam relay),
//   2. accounts: passwords, e-mail addresses, roles, creating and deleting users,
//   3. public sharing (a public map or page would host anything on our domain),
//   4. outgoing calls to addresses a visitor chooses (agent webhooks, own AI provider,
//      custom domain checks), new API keys and OAuth clients.
// Two layers: a router middleware answers the common routes early with a friendly message,
// record hooks below it are the backstop for paths that write directly (the assistant's tools).
//
// Without KB_DEMO=1 nothing here changes the behaviour of an instance.

function isDemo() {
  const { env } = require(`${__hooks}/helpers.js`);
  return String(env("DEMO") || "").trim() === "1";
}

function demoEmail() {
  const { env } = require(`${__hooks}/helpers.js`);
  return String(env("DEMO_EMAIL") || "").trim().toLowerCase();
}

// Routes refused in demo mode. Paths are matched after the /api/kb or /api/flowmap prefix.
const BLOCKED_KB = [
  ["POST", /^\/invite$/],
  ["POST", /^\/reset-user-password$/],
  ["POST", /^\/api-keys(\/rotate)?$/],
  ["POST", /^\/ai-agents\/save$/],
  ["POST", /^\/ai-vlastni(\/test)?$/],
  ["POST", /^\/ai-settings$/],
  ["POST", /^\/ai-kredity\/nastaveni$/],
  ["POST", /^\/custom-domain\/(check|records|remove)$/],
  ["POST", /^\/billing$/],
  ["POST", /^\/order-transfer$/],
  ["POST", /^\/chat\/stranka\/sdilet$/],
  ["POST", /^\/v1\/pages\/[^/]+\/share$/],
  ["POST", /^\/oauth\/approve$/],
];

// Fields of `users` a visitor must not change through the records API.
const USER_FIELDS = ["email", "password", "passwordConfirm", "oldPassword", "role", "verified", "emailVisibility"];

// Returns true when the request must be refused. `bodyFn` returns the parsed request body;
// it is called only for the few routes that need it (parsing an upload is not free).
function blockedRequest(method, path, bodyFn) {
  method = String(method || "").toUpperCase();
  path = String(path || "");
  let parsed = null;
  const body = () => { if (parsed === null) { try { parsed = (bodyFn && bodyFn()) || {}; } catch (_) { parsed = {}; } } return parsed; };
  const kb = path.match(/^\/api\/(?:kb|flowmap)(\/.*)$/);
  if (kb) {
    const rest = kb[1];
    if (BLOCKED_KB.some((b) => b[0] === method && b[1].test(rest))) return true;
    // map sharing dialog: making a map public is refused, sharing with a colleague is not
    if (method === "POST" && rest === "/share" && body().action === "toggle_public") return true;
    return false;
  }
  if (/^\/(oauth\/(register|token))$/.test(path) && method === "POST") return true;
  const users = path.match(/^\/api\/collections\/(users|_pb_users_auth_)\/(.*)$/);
  if (users) {
    const rest = users[2];
    // password reset, e-mail change, verification, OTP — all send mail or change the login
    if (/^(request|confirm)-/.test(rest)) return true;
    if (/^impersonate\//.test(rest)) return true;
    if (rest === "records" && method === "POST") return true;
    if (/^records\/[^/]+$/.test(rest)) {
      if (method === "DELETE") return true;
      if (method === "PATCH" && USER_FIELDS.some((f) => Object.prototype.hasOwnProperty.call(body(), f))) return true;
    }
    return false;
  }
  const maps = path.match(/^\/api\/collections\/goalmaps\/records(\/[^/]+)?$/);
  if (maps && (method === "PATCH" || method === "POST") && body().is_public === true) return true;
  return false;
}

// Record-level backstop. Returns an error message key, or "" when the write may pass.
// `rec` is the record being saved, `kind` is "create" | "update" | "delete".
function blockedRecord(rec, kind) {
  const name = rec.collection().name;
  const was = kind === "update" ? rec.original() : null;
  const changed = (f) => was && String(was.get(f)) !== String(rec.get(f));
  switch (name) {
    case "users":
      if (kind !== "update") return "err.demoLocked";
      // tokenKey changes together with the password (and on "sign out everywhere")
      if (["email", "role", "verified", "tokenKey"].some(changed)) return "err.demoLocked";
      return "";
    case "goalmaps":
      return rec.getBool("is_public") && (kind === "create" || !was.getBool("is_public")) ? "err.demoLocked" : "";
    case "ai_pages":
      return rec.getString("share_token") && (kind === "create" || !was.getString("share_token")) ? "err.demoLocked" : "";
    case "ai_agents":
      if (kind === "create") return "err.demoLocked";
      return kind === "update" && changed("webhook_url") ? "err.demoLocked" : "";
    case "brain_tests":
      // the tests' routes store nothing in the demo (one account for every visitor); this catches any other path
      return kind === "delete" ? "" : "err.demoLocked";
    case "api_keys":
    case "oauth_clients":
    case "oauth_codes":
    case "ai_vlastni":
      return kind === "delete" ? "" : "err.demoLocked";
    default:
      return "";
  }
}

// Message in the language of the demo account (record hooks have no request to read it from).
function demoLockedMessage(app) {
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  let lang = "en";
  try { lang = userLang(app.findAuthRecordByEmail("users", demoEmail())); } catch (_) { /* no account → English */ }
  return t(lang, "err.demoLocked");
}

// One click from the website: sign the visitor in as the shared demo account.
function demoEnter(e) {
  if (!isDemo()) return e.json(404, { error: "Not found." });
  const { minuteLimitHit } = require(`${__hooks}/helpers.js`);
  if (minuteLimitHit($app.store(), "demoenter:" + e.realIP(), 20)) return e.json(429, { error: "Too many requests" });
  let user = null;
  try { user = $app.findAuthRecordByEmail("users", demoEmail()); } catch (_) { user = null; }
  if (!user) {
    $app.logger().warn("demo_enter: demo account missing", "email", demoEmail());
    return e.json(503, { error: "The demo is being prepared, try again in a minute." });
  }
  // counted by the daily usage report (cloud/ukazka): one line per entry, no IP stored
  $app.logger().info("demo_enter");
  return $apis.recordAuthResponse(e, user, "demo", null);
}

const RECORD_COLLECTIONS = ["users", "goalmaps", "ai_pages", "ai_agents", "api_keys", "oauth_clients", "oauth_codes", "ai_vlastni", "brain_tests"];

module.exports = { isDemo, demoEmail, demoEnter, demoLockedMessage, blockedRequest, blockedRecord, RECORD_COLLECTIONS, USER_FIELDS };
