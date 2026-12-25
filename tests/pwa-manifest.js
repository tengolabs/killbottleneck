// The icon on a phone's home screen (the installed web app) opens the level of the account (24 Dec 2026, Richard:
// "6. ok"). The manifest used to send it to /lite, so an Everyday or Expert account always started in Focus from
// the icon (/lite never forwards an Everyday account). Now it starts at "/", where HomeOrLite (App.jsx) picks the
// level: Focus switched on on the device, the account's choice, or the old rule for an account that never chose.
// Mutation check: put "start_url": "/lite" back → red.
const fs = require('fs');
const path = require('path');
const { expect, finish } = require('./_harness');
const P = path.resolve(__dirname, '..');

const raw = fs.readFileSync(path.join(P, 'frontend/public/manifest.webmanifest'), 'utf8');
let m = null;
try { m = JSON.parse(raw); } catch (e) { /* reported below */ }
expect(!!m, 'manifest.webmanifest is valid JSON');
expect(!!m && m.start_url === '/', `the home-screen icon starts at "/", where the level is picked (start_url ${m && JSON.stringify(m.start_url)})`);
expect(!!m && m.scope === '/', `the installed app covers the whole app, every level (scope ${m && JSON.stringify(m.scope)})`);

const app = fs.readFileSync(path.join(P, 'frontend/src/App.jsx'), 'utf8');
expect(/<Route\s+path="\/"\s+element=\{<HomeOrLite\s*\/>\}/.test(app),
  'the "/" route goes through HomeOrLite, which sends the person to their level');

finish();
