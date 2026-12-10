// Public demo mode — wiring (logic and the reasoning live in demo.js).
// PB JSVM handlers run in their own VM and do not see top-level variables → require inside.

routerAdd("POST", "/api/kb/demo/enter", (e) => require(`${__hooks}/demo.js`).demoEnter(e));

// Layer 1: refuse locked routes early, with a message the app shows as a toast.
routerUse((e) => {
  const D = require(`${__hooks}/demo.js`);
  if (!D.isDemo()) return e.next();
  const blocked = D.blockedRequest(e.request.method, e.request.url.path, () => e.requestInfo().body);
  if (!blocked) return e.next();
  const { t, userLang, requestLang } = require(`${__hooks}/i18n.js`);
  const msg = t(e.auth ? userLang(e.auth) : requestLang(e), "err.demoLocked");
  return e.json(403, { error: msg, message: msg, demo_locked: true });
});

// Layer 2: record hooks — the backstop for writes that do not come through a locked route
// (the assistant's tools call the same helpers directly).
onRecordCreate((e) => {
  const D = require(`${__hooks}/demo.js`);
  if (D.isDemo() && D.blockedRecord(e.record, "create")) throw new ForbiddenError(D.demoLockedMessage($app));
  e.next();
}, "users", "goalmaps", "ai_pages", "ai_agents", "api_keys", "oauth_clients", "oauth_codes", "ai_vlastni", "brain_tests");

onRecordUpdate((e) => {
  const D = require(`${__hooks}/demo.js`);
  if (D.isDemo() && D.blockedRecord(e.record, "update")) throw new ForbiddenError(D.demoLockedMessage($app));
  e.next();
}, "users", "goalmaps", "ai_pages", "ai_agents", "api_keys", "oauth_clients", "oauth_codes", "ai_vlastni", "brain_tests");

onRecordDelete((e) => {
  const D = require(`${__hooks}/demo.js`);
  if (D.isDemo() && D.blockedRecord(e.record, "delete")) throw new ForbiddenError(D.demoLockedMessage($app));
  e.next();
}, "users");

// Lock 1: no outgoing e-mail at all. Not calling e.next() skips the send without an error,
// so features that mail (invites, shares, summaries) still finish for the visitor.
onMailerSend((e) => {
  const D = require(`${__hooks}/demo.js`);
  if (D.isDemo()) {
    $app.logger().info("demo: e-mail not sent", "subject", String((e.message && e.message.subject) || ""));
    return;
  }
  e.next();
});
