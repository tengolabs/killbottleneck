// OAuth 2.1 server pro MCP konektory (claude.ai web a další OAuth MCP klienti).
// Minimální, ale POCTIVÁ implementace dle MCP Authorization spec:
//   discovery (RFC 8414 + protected resource metadata) → dynamic client
//   registration (RFC 7591, public client bez secretu) → authorization code
//   s POVINNÝM PKCE S256 → token endpoint.
// Access token = záznam v EXISTUJÍCÍ kolekci api_keys (kb_user_…): platí stejný
// apiKeyAuth (scope, rate-limit, audit) a revokace v UI „API klíče" — OAuth
// nepřidává druhý druh tokenů.
// Refresh tokens (22 Dec 2026): issued with every access token, single use (rotated on each
// refresh), tied to that access token's api_keys record — deleting the key in the app revokes
// the refresh token as well. POST /oauth/revoke (RFC 7009) lets the client end the connection.
//
// Všechna logika v modulu (require) — PB JSVM nevidí top-level proměnné
// souborů s routerAdd (viz mcp.pb.js).

const KOD_TTL_MS = 5 * 60 * 1000;      // authorization code platí 5 minut, jednorázově
const TOKEN_DNY = 90;                   // expirace vydaného API klíče
const MAX_KLIENTU = 200;                // strop registrací (nejstarší se uklidí)
const REFRESH_DNY = 180;                // refresh token lifetime; every use issues a fresh one
// PocketBase keeps a date field as "2026-12-25 11:49:27.004Z" — a space, not the "T" of toISOString() — and a filter or
// raw SQL compares the two as plain strings. With the "T" every code that expires later the same UTC day came out as
// expired, so one person's approval deleted the still valid codes of everybody else (security review, 25 Dec 2026).
function pbDate(d) { return d.toISOString().replace("T", " "); }

function zaklad(e) {
  // absolutní adresa instance: KB_PUBLIC_URL (hosted ji má vždy) → nastavení PB
  // (ale localhost = nenastaveno) → z požadavku (self-host bez configu). Jedna
  // funkce pro metadata, WWW-Authenticate i /agent-setup.md — všechno musí říkat
  // TUTÉŽ adresu, jinak MCP SDK odmítne „resource" jako cizí.
  // Vlastní doména hostované instance (dvě adresy) je uvnitř — od 4. 11. 2026 tam,
  // ne tady, ať 401 z /mcp a /agent-setup.md říkají totéž co discovery (S3-09).
  const { publicBaseUrlFromRequest } = require(`${__hooks}/helpers.js`);
  return publicBaseUrlFromRequest($app, e);
}

function cors(e) {
  // OAuth endpointy volají i browser-based MCP klienti (inspector); žádné
  // cookies se nepoužívají (Bearer + PKCE), takže hvězdička je bezpečná
  e.response.header().set("Access-Control-Allow-Origin", "*");
  e.response.header().set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  e.response.header().set("Access-Control-Allow-Headers", "Authorization, Content-Type, mcp-protocol-version");
}

// hex (výstup $security.sha256) → base64url pro porovnání PKCE S256
function hexToB64url(hex) {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  const bytes = [];
  for (let i = 0; i < hex.length; i += 2) bytes.push(parseInt(hex.slice(i, i + 2), 16));
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2];
    out += abc[b0 >> 2];
    out += abc[((b0 & 3) << 4) | ((b1 === undefined ? 0 : b1) >> 4)];
    out += b1 === undefined ? "=" : abc[((b1 & 15) << 2) | ((b2 === undefined ? 0 : b2) >> 6)];
    out += b2 === undefined ? "=" : abc[b2 & 63];
  }
  return out.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Soukromá URI schémata editorů s MCP klientem (RFC 8252 §7.1): Cursor registruje
// cursor://anysphere.cursor-retrieval/oauth/…/callback, VS Code vscode://…, Windsurf
// windsurf://…. Bez nich registrace spadne na 400 a OAuth v Cursoru nejde vůbec
// (zbyl by jen klíč v configu). PKCE je povinné, takže zachycení kódu cizí appkou
// se stejným schématem nic nevydá. Hvězdička NE: javascript:, data:, file: zůstávají venku.
const SOUKROMA_SCHEMATA = ["cursor", "cursor-insiders", "vscode", "vscode-insiders", "windsurf"];

function redirectUriOk(u) {
  // https kamkoli; http JEN na loopback (mcp-remote, vývoj, Claude Code) — OAuth 2.1
  if (/^https:\/\/[^\s]+$/.test(u)) return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/[^\s]*)?$/.test(u)) return true;
  const m = /^([a-z][a-z0-9+.-]*):\/\/[^\s]+$/i.exec(u);
  return !!m && SOUKROMA_SCHEMATA.includes(m[1].toLowerCase());
}

// Which set of tools a connection gets (owner's decision, 23 Dec 2026). An agent that signs in FROM
// THE WEB — an https callback: ChatGPT, Grok, Muse, Claude in the browser — is a personal assistant:
// "personal" = tasks, projects, the calendar and people, without pages, rules, managing calendars
// and images. A tool on the person's own computer (a loopback address or an editor's own scheme:
// Claude Code, Codex, Cursor) keeps everything: "". The address /mcp is the same for both; the
// profile is stored on the api_keys record and enforced in apiKeyAuth and in /mcp.
function profileForRedirect(u) {
  return /^https:\/\//i.test(String(u || "")) ? "personal" : "";
}

// Sedí požadovaná redirect_uri na některou REGISTROVANOU? Přesná shoda, s jedinou
// výjimkou podle RFC 8252 §7.3: u loopback adres (http://localhost|127.0.0.1|[::1])
// se PORT nebere v úvahu — Claude Code si při každém přihlášení otevře náhodný port
// a při dalším přihlášení (po 90 dnech, po /mcp → reconnect) použije uloženou
// registraci (client_id) → bez výjimky „invalid_redirect_uri" (nález 10. 10. 2026).
// Schéma, host i CESTA musí sedět dál; cizí host nikdy.
function redirectUriRegistered(registered, requested) {
  const req = String(requested || "");
  if (!req) return false;
  if (registered.includes(req)) return true;
  const loop = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(\/.*)?$/;
  const r = loop.exec(req);
  if (!r) return false;
  return registered.some((u) => {
    const g = loop.exec(String(u));
    return !!g && g[1] === r[1] && (g[2] || "/") === (r[2] || "/");
  });
}

// ---------- discovery ----------
function metadataProtectedResource(e) {
  cors(e);
  const base = zaklad(e);
  return e.json(200, {
    resource: base + "/mcp",
    authorization_servers: [base],
    bearer_methods_supported: ["header"],
    scopes_supported: ["read", "read_write", "offline_access"],
    resource_name: "killBottleneck MCP",
    resource_documentation: base + "/agent-setup.md",
  });
}
function metadataAuthServer(e) {
  cors(e);
  const base = zaklad(e);
  return e.json(200, {
    issuer: base,
    authorization_endpoint: base + "/oauth/authorize",
    token_endpoint: base + "/oauth/token",
    registration_endpoint: base + "/oauth/register",
    response_types_supported: ["code"],
    revocation_endpoint: base + "/oauth/revoke",
    revocation_endpoint_auth_methods_supported: ["none"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    // offline_access is accepted and ignored: a refresh token is issued every time
    scopes_supported: ["read", "read_write", "offline_access"],
    // RFC 9207: the redirect back carries iss = issuer (mix-up defence; ChatGPT picks its
    // single shared callback only for servers that send it)
    authorization_response_iss_parameter_supported: true,
  });
}

// ---------- dynamic client registration (RFC 7591) ----------
function register(e) {
  cors(e);
  // brzda: registrace je bez přihlášení (spec) → levný IP limit jako u registrací účtů
  const store = $app.store();
  let ip = "?";
  try { ip = e.realIP(); } catch (err) { /* společný kbelík */ }
  const bucket = Math.floor(Date.now() / 600000);
  const rlKey = "oarl:" + ip;
  const prev = String(store.get(rlKey) || "").split(":");
  const used = Number(prev[0]) === bucket ? Number(prev[1]) || 0 : 0;
  if (used >= 20) return e.json(429, { error: "invalid_client_metadata", error_description: "Too many registrations, try later." });
  store.set(rlKey, bucket + ":" + (used + 1));

  const info = e.requestInfo().body || {};
  const uris = Array.isArray(info.redirect_uris) ? info.redirect_uris.map(String) : [];
  if (!uris.length || uris.length > 10 || !uris.every(redirectUriOk)) {
    return e.json(400, { error: "invalid_redirect_uri", error_description: "redirect_uris must be https:// URLs, http://localhost (any port) or an editor scheme (cursor://, vscode://, windsurf://)." });
  }
  const name = String(info.client_name || "").slice(0, 200);

  // úklid: maž jen NIKDY NEPOUŽITÉ registrace (mrtvé pokusy), nejstarší první.
  // ⚠️ Řadit podle last_used='', ne created bez filtru — jinak by záplava
  // registrací (limit je jen per-IP) vytlačila client_id živého konektoru
  // (claude.ai) a tomu by se rozbilo připojení. Použitý klient (má last_used)
  // se nikdy nesmaže.
  try {
    const nepouzite = $app.findRecordsByFilter("oauth_clients", "last_used = ''", "created", MAX_KLIENTU + 20, 0, {});
    for (let i = 0; i < nepouzite.length - (MAX_KLIENTU - 1); i++) $app.delete(nepouzite[i]);
  } catch (err) { /* úklid je bonus */ }

  const cid = "kbc_" + $security.randomString(24);
  const rec = new Record($app.findCollectionByNameOrId("oauth_clients"));
  rec.set("client_id", cid);
  rec.set("client_name", name);
  rec.set("redirect_uris", JSON.stringify(uris));
  $app.save(rec);
  return e.json(201, {
    client_id: cid,
    client_name: name,
    redirect_uris: uris,
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
  });
}

// ---------- consent pomůcky ----------
function najdiKlienta(clientId) {
  try {
    return $app.findFirstRecordByFilter("oauth_clients", "client_id = {:c}", { c: String(clientId || "") });
  } catch (err) { return null; }
}
function klientoveUri(rec) {
  try { return JSON.parse(rec.getString("redirect_uris")) || []; } catch (err) { return []; }
}

// veřejné info pro consent obrazovku. Kromě jména vrací i redirect_uris —
// consent MUSÍ ukázat, KAM se přístup předává: client_name si útočník při
// otevřené registraci zadá jakékoli („Claude by Anthropic"), takže sám o sobě
// nic nedokazuje; doména redirect_uri je to jediné, co uživatel může posoudit.
function clientInfo(e) {
  cors(e);
  const q = e.request.url.query();
  const rec = najdiKlienta(q.get("client_id"));
  if (!rec) return e.json(404, { error: "unknown_client" });
  // consent posílá i redirect_uri z adresy: verdikt „sedí na registraci" dává
  // SERVER (vč. loopback výjimky na port), frontend ho jen převezme — jedna logika
  const chce = q.get("redirect_uri") || "";
  return e.json(200, {
    client_name: rec.getString("client_name") || "",
    redirect_uris: klientoveUri(rec),
    redirect_ok: chce ? redirectUriRegistered(klientoveUri(rec), chce) : null,
    // the consent page says what this app will reach ("personal" = the narrower set)
    profile: chce ? profileForRedirect(chce) : null,
    // the administrator's switch: the consent page of a signed-in member says so before they click
    blocked_notice: blockedNotice(e),
  });
}

// "" when the signed-in person may connect an agent, otherwise the sentence to show them
// (the administrator has turned agents off for members — helpers.js agentsForMembers)
function blockedNotice(e) {
  try {
    if (!e.auth || e.auth.collection().name !== "users") return "";
    if (require(`${__hooks}/helpers.js`).agentsAllowedFor($app, e.auth)) return "";
    const { t, userLang } = require(`${__hooks}/i18n.js`);
    return t(userLang(e.auth), "err.agentsOffNew");
  } catch (err) { return ""; }
}

// přihlášený uživatel schválil přístup → vydat authorization code
function approve(e) {
  // the administrator's switch comes first: a member connects nothing while agents are off
  const notice = blockedNotice(e);
  if (notice) return e.json(403, { error: "access_denied", error_description: notice });
  const info = e.requestInfo().body || {};
  const rec = najdiKlienta(info.client_id);
  if (!rec) return e.json(400, { error: "unknown_client" });
  const redirect = String(info.redirect_uri || "");
  if (!redirectUriRegistered(klientoveUri(rec), redirect)) {
    // NIKDY nepřesměrovat na neregistrovanou adresu — kód by odtekl útočníkovi
    return e.json(400, { error: "invalid_redirect_uri" });
  }
  if (String(info.code_challenge_method || "S256") !== "S256") {
    return e.json(400, { error: "invalid_request", error_description: "Only PKCE S256 is supported." });
  }
  const challenge = String(info.code_challenge || "");
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(challenge)) {
    return e.json(400, { error: "invalid_request", error_description: "Missing/invalid code_challenge (PKCE is required)." });
  }
  // scope: přísný whitelist. Cokoli mimo read/read_write je 400 (fail-closed) —
  // ne tichý povyšovací default na read_write. Frontend posílá volbu uživatele,
  // ta je autoritativní; neznámá hodnota = chyba klienta.
  const scope = info.scope;
  if (scope !== "read" && scope !== "read_write") {
    return e.json(400, { error: "invalid_scope", error_description: "scope must be 'read' or 'read_write'." });
  }

  // opportunistický úklid vypršelých, nikdy nevyměněných kódů (tabulka neroste)
  try {
    const mrtve = $app.findRecordsByFilter("oauth_codes", "expires_at < {:t}", "", 50, 0, { t: pbDate(new Date()) });
    for (const c of mrtve) $app.delete(c);
  } catch (err) { /* úklid je bonus */ }
  try {
    $app.db().newQuery("DELETE FROM oauth_refresh WHERE expires_at < {:t}").bind({ t: pbDate(new Date()) }).execute();
  } catch (err) { /* tidy-up only */ }

  const kod = "kbac_" + $security.randomString(40);
  const codeRec = new Record($app.findCollectionByNameOrId("oauth_codes"));
  codeRec.set("code_hash", $security.sha256(kod));
  codeRec.set("client_id", rec.getString("client_id"));
  codeRec.set("user", e.auth.id);
  codeRec.set("scope", scope);
  codeRec.set("code_challenge", challenge);
  codeRec.set("redirect_uri", redirect);
  codeRec.set("expires_at", new Date(Date.now() + KOD_TTL_MS).toISOString());
  $app.save(codeRec);
  rec.set("last_used", new Date().toISOString());
  $app.save(rec);

  const oddelovac = redirect.includes("?") ? "&" : "?";
  const state = info.state !== undefined && info.state !== null ? String(info.state) : "";
  return e.json(200, {
    redirect: redirect + oddelovac + "code=" + encodeURIComponent(kod)
      + (state ? "&state=" + encodeURIComponent(state) : "")
      + "&iss=" + encodeURIComponent(zaklad(e)),
  });
}

// ---------- token endpoint ----------
function token(e) {
  cors(e);
  // RFC 6749 §5.1: odpověď s tokenem se nesmí cachovat (ani v proxy po cestě)
  e.response.header().set("Cache-Control", "no-store");
  e.response.header().set("Pragma", "no-cache");
  const info = e.requestInfo().body || {}; // PB parsuje i application/x-www-form-urlencoded
  if (String(info.grant_type || "") === "refresh_token") return refresh(e, info);
  if (String(info.grant_type || "") !== "authorization_code") {
    return e.json(400, { error: "unsupported_grant_type" });
  }
  let codeRec;
  try {
    codeRec = $app.findFirstRecordByFilter("oauth_codes", "code_hash = {:h}", { h: $security.sha256(String(info.code || "")) });
  } catch (err) {
    return e.json(400, { error: "invalid_grant", error_description: "Unknown or already used code." });
  }
  // jednorázovost: kód smazat HNED, ať ho nejde zkoušet opakovaně
  const platnost = Date.parse(codeRec.getString("expires_at") || 0);
  const clientId = codeRec.getString("client_id");
  const userId = codeRec.getString("user");
  const scope = codeRec.getString("scope") || "read_write";
  const challenge = codeRec.getString("code_challenge");
  const redirect = codeRec.getString("redirect_uri");
  $app.delete(codeRec);

  if (!(platnost > Date.now())) return e.json(400, { error: "invalid_grant", error_description: "Code expired." });
  if (String(info.client_id || "") !== clientId) return e.json(400, { error: "invalid_grant", error_description: "client_id mismatch." });
  if (String(info.redirect_uri || "") !== redirect) return e.json(400, { error: "invalid_grant", error_description: "redirect_uri mismatch." });
  const verifier = String(info.code_verifier || "");
  if (!verifier || hexToB64url($security.sha256(verifier)) !== challenge) {
    return e.json(400, { error: "invalid_grant", error_description: "PKCE verification failed." });
  }

  let user;
  try { user = $app.findRecordById("users", userId); } catch (err) {
    return e.json(400, { error: "invalid_grant", error_description: "User no longer exists." });
  }

  // Expirované klíče (z dřívějších připojení) nikdo nemazal → po 20 připojeních
  // „too many API keys" (nález S9-06). Úklid vlastních expirovaných PŘED stropem.
  try {
    // …but NOT a key whose refresh token is still alive: the client renews exactly when the access
    // token has expired, and refresh() needs the record to tell "expired" from "revoked in the app"
    $app.db().newQuery("DELETE FROM api_keys WHERE owner = {:o} AND expires_at != '' AND expires_at < {:now}"
      + " AND id NOT IN (SELECT key FROM oauth_refresh WHERE expires_at > {:alive})")
      // api_keys.expires_at is a text field holding an ISO date, oauth_refresh.expires_at is a date field (pbDate)
      .bind({ o: user.id, now: new Date().toISOString(), alive: pbDate(new Date()) }).execute();
  } catch (err) { /* úklid je bonus */ }
  // A new sign-in REPLACES the earlier connection of the same client for this person. A client
  // registration stands for one installation (RFC 7591), and ChatGPT's "Reconnect" as well as
  // Claude Code's re-auth keep their client_id — so the tokens that end here are the ones the client
  // has just thrown away. Without this every reconnect left one more live line "OAuth: ChatGPT"
  // behind, also a read_write one after the person reconnected as Read only (live test 23 Dec 2026).
  // Before the cap below: a reconnect must not fail on "too many keys" because of its own past.
  endEarlierConnections(user.id, clientId);
  // strop 20 klíčů na účet platí i tady — poctivá chyba místo tichého mazání
  const existing = $app.findRecordsByFilter("api_keys", "owner = {:o}", "", 21, 0, { o: user.id });
  if (existing.length >= 20) {
    return e.json(400, { error: "invalid_grant", error_description: "Account has too many API keys — remove some in the app (user menu → My account → Connected apps, or API keys) and reconnect." });
  }

  const klient = najdiKlienta(clientId);
  const jmeno = (klient && klient.getString("client_name")) || "MCP client";
  return e.json(200, vydej(user.id, clientId, scope, ("OAuth: " + jmeno).slice(0, 100), null, profileForRedirect(redirect)));
}

// Ends every connection this client holds for this user: the api_keys records (only those made
// through OAuth — a hand-made key is managed in the app) and their refresh tokens. Other clients of
// the same person and the same client of other people are not touched. Returns how many ended.
function endEarlierConnections(userId, clientId) {
  let n = 0;
  try {
    const old = $app.findRecordsByFilter("oauth_refresh", "user = {:u} && client_id = {:c}", "", 500, 0, { u: userId, c: clientId });
    const keys = {};
    for (const r of old) keys[r.getString("key")] = true;
    $app.db().newQuery("DELETE FROM oauth_refresh WHERE user = {:u} AND client_id = {:c}").bind({ u: userId, c: clientId }).execute();
    for (const id of Object.keys(keys)) {
      try {
        const k = $app.findRecordById("api_keys", id);
        if (k.getString("owner") === userId && k.getString("label").indexOf("OAuth: ") === 0) { $app.delete(k); n++; }
      } catch (err) { /* removed in the app earlier */ }
    }
  } catch (err) {
    // the new connection is issued anyway; the old one then ends by its own expiry
    try { $app.logger().warn("oauth: earlier connections not ended", "error", String(err)); } catch (_) { /* no logger */ }
  }
  return n;
}

// one access token (api_keys record) + one refresh token. `keyRec` = the record to re-use on
// refresh (same id, label, use_count → the connection stays ONE line in "API keys").
function vydej(userId, clientId, scope, label, keyRec, profile) {
  const accessToken = "kb_user_" + $security.randomString(40);
  const rec = keyRec || new Record($app.findCollectionByNameOrId("api_keys"));
  if (!keyRec) {
    rec.set("owner", userId);
    rec.set("label", label);
    rec.set("use_count", 0);
    // a refresh re-uses the record, so the profile chosen at sign-in stays with the connection
    rec.set("profile", profile || "");
  }
  rec.set("token_hash", $security.sha256(accessToken));
  rec.set("scope", scope);
  rec.set("expires_at", new Date(Date.now() + TOKEN_DNY * 24 * 3600 * 1000).toISOString());
  $app.save(rec);

  const refreshToken = "kbrt_" + $security.randomString(48);
  const rr = new Record($app.findCollectionByNameOrId("oauth_refresh"));
  rr.set("token_hash", $security.sha256(refreshToken));
  rr.set("client_id", clientId);
  rr.set("user", userId);
  rr.set("scope", scope);
  rr.set("key", rec.id);
  rr.set("expires_at", new Date(Date.now() + REFRESH_DNY * 24 * 3600 * 1000).toISOString());
  $app.save(rr);

  return {
    access_token: accessToken,
    token_type: "Bearer",
    scope: scope,
    expires_in: TOKEN_DNY * 24 * 3600,
    refresh_token: refreshToken,
  };
}

// ---------- refresh_token grant ----------
// Single use: the presented token is deleted first, then a new pair is issued INTO THE SAME
// api_keys record (the old access token stops working at that moment). Fails when the token is
// unknown/used/expired, belongs to another client, the user is gone, or the key was deleted in
// the app — that last case is how a person revokes an agent.
function refresh(e, info) {
  const spatne = (popis) => e.json(400, { error: "invalid_grant", error_description: popis });
  let rr;
  try {
    rr = $app.findFirstRecordByFilter("oauth_refresh", "token_hash = {:h}", { h: $security.sha256(String(info.refresh_token || "")) });
  } catch (err) { return spatne("Unknown or already used refresh token."); }
  const platnost = Date.parse(rr.getString("expires_at") || 0);
  const clientId = rr.getString("client_id");
  const userId = rr.getString("user");
  const puvodni = rr.getString("scope") || "read";
  const keyId = rr.getString("key");
  // expired or presented by another client: the token is burnt (nothing to guess again)
  if (!(platnost > Date.now())) { $app.delete(rr); return spatne("Refresh token expired."); }
  if (String(info.client_id || "") !== clientId) { $app.delete(rr); return spatne("client_id mismatch."); }
  // a narrower scope may be asked for, never a wider one (RFC 6749 §6); offline_access is ignored
  let scope = puvodni;
  const chce = String(info.scope || "").split(/\s+/).filter((x) => x && x !== "offline_access");
  if (chce.length) {
    if (chce.length === 1 && chce[0] === "read") scope = "read";
    // a wrong scope is the client's slip, not an attack: the token stays usable
    else if (!(chce.indexOf("read_write") >= 0 && puvodni === "read_write")) return e.json(400, { error: "invalid_scope" });
  }
  $app.delete(rr);
  let keyRec;
  try { keyRec = $app.findRecordById("api_keys", keyId); } catch (err) {
    return spatne("The connection was removed in the app. Sign in again.");
  }
  if (keyRec.getString("owner") !== userId) return spatne("The connection was removed in the app. Sign in again.");
  try { $app.findRecordById("users", userId); } catch (err) { return spatne("User no longer exists."); }
  // older refresh tokens of the same connection (a client that asked twice) end here too
  try {
    $app.db().newQuery("DELETE FROM oauth_refresh WHERE key = {:k}").bind({ k: keyId }).execute();
  } catch (err) { /* tidy-up only */ }
  return e.json(200, vydej(userId, clientId, scope, "", keyRec));
}

// ---------- revocation (RFC 7009) ----------
// Public clients, no authentication: knowing the token is the proof. Always 200 (also for an
// unknown token), as the RFC asks. Either token ends the WHOLE connection — the access token's
// api_keys record and every refresh token tied to it.
function revoke(e) {
  cors(e);
  e.response.header().set("Cache-Control", "no-store");
  const info = e.requestInfo().body || {};
  const tok = String(info.token || "");
  let keyId = "";
  if (/^kbrt_[A-Za-z0-9]{20,80}$/.test(tok)) {
    try { keyId = $app.findFirstRecordByFilter("oauth_refresh", "token_hash = {:h}", { h: $security.sha256(tok) }).getString("key"); } catch (err) { /* unknown */ }
  } else if (/^kb_user_[A-Za-z0-9]{10,80}$/.test(tok)) {
    // only connections made through OAuth: a hand-made API key is managed in the app, not here
    try {
      const k = $app.findFirstRecordByFilter("api_keys", "token_hash = {:h}", { h: $security.sha256(tok) });
      if (k.getString("label").indexOf("OAuth: ") === 0) keyId = k.id;
    } catch (err) { /* unknown */ }
  }
  if (keyId) {
    try { $app.db().newQuery("DELETE FROM oauth_refresh WHERE key = {:k}").bind({ k: keyId }).execute(); } catch (err) { /* none */ }
    try { $app.delete($app.findRecordById("api_keys", keyId)); } catch (err) { /* already gone */ }
  }
  return e.json(200, {});
}

function options(e) {
  cors(e);
  return e.noContent(204);
}

module.exports = { metadataProtectedResource, metadataAuthServer, register, clientInfo, approve, token, revoke, options, hexToB64url, redirectUriOk, redirectUriRegistered, profileForRedirect };
