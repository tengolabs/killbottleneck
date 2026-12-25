// OAuth routy pro MCP konektory (claude.ai web aj.) — logika v oauth-lib.js
// (require; PB JSVM nevidí top-level proměnné souborů s routerAdd, viz mcp.pb.js).
// GET /oauth/authorize NENÍ tady: je to frontendová stránka (consent) — SPA
// fallback ji obslouží sám; schválení pak volá POST /api/kb/oauth/approve.

routerAdd("GET", "/.well-known/oauth-protected-resource", (e) => {
  const lib = require(`${__hooks}/oauth-lib.js`);
  return lib.metadataProtectedResource(e);
});
// RFC 8414 varianta s cestou zdroje (/mcp) — někteří klienti ji zkouší první
routerAdd("GET", "/.well-known/oauth-protected-resource/mcp", (e) => {
  const lib = require(`${__hooks}/oauth-lib.js`);
  return lib.metadataProtectedResource(e);
});
routerAdd("GET", "/.well-known/oauth-authorization-server", (e) => {
  const lib = require(`${__hooks}/oauth-lib.js`);
  return lib.metadataAuthServer(e);
});
routerAdd("GET", "/.well-known/oauth-authorization-server/mcp", (e) => {
  const lib = require(`${__hooks}/oauth-lib.js`);
  return lib.metadataAuthServer(e);
});

// These three answer anybody, signed in or not, and each reads its whole body into memory. Without a limit of their
// own the default of 32 MB applied: one request of 30 MB took down an instance with 512 MB of memory (security review,
// 25 Dec 2026). What they take is a few hundred bytes — a registration with its redirect addresses the most.
routerAdd("POST", "/oauth/register", (e) => {
  const lib = require(`${__hooks}/oauth-lib.js`);
  return lib.register(e);
}, $apis.bodyLimit(64 * 1024));
routerAdd("GET", "/oauth/client-info", (e) => {
  const lib = require(`${__hooks}/oauth-lib.js`);
  return lib.clientInfo(e);
});
routerAdd("POST", "/oauth/token", (e) => {
  const lib = require(`${__hooks}/oauth-lib.js`);
  return lib.token(e);
}, $apis.bodyLimit(64 * 1024));
routerAdd("POST", "/oauth/revoke", (e) => {
  const lib = require(`${__hooks}/oauth-lib.js`);
  return lib.revoke(e);
}, $apis.bodyLimit(64 * 1024));

// preflight pro browser-based MCP klienty (inspector apod.)
for (const cesta of ["/oauth/register", "/oauth/token", "/oauth/revoke", "/oauth/client-info", "/mcp",
  "/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp",
  "/.well-known/oauth-authorization-server", "/.well-known/oauth-authorization-server/mcp"]) {
  routerAdd("OPTIONS", cesta, (e) => {
    const lib = require(`${__hooks}/oauth-lib.js`);
    return lib.options(e);
  });
}

// schválení consentu — jediná autentizovaná routa (přihlášený uživatel v aplikaci)
routerAdd("POST", "/api/kb/oauth/approve", (e) => {
  const lib = require(`${__hooks}/oauth-lib.js`);
  return lib.approve(e);
}, $apis.requireAuth(), $apis.bodyLimit(64 * 1024));
