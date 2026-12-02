// The look moves — and stands still when asked (new look, part A, 2 Dec 2026).
//
// Every other UI suite runs with motion OFF: lib/theme.js switches it off under automation, so a click never
// lands on something that is still arriving. This suite is the one place that asks for motion (kb-motion = 'on')
// and checks what the others cannot see:
//   1) motion ON  — a page change runs in a View Transition that really animates, and the new page takes
//                   clicks while the old one is still fading (only the old page is a picture — with both
//                   captured the app was deaf for 290–470 ms after every change of page); windows and lists
//                   arrive by the look's tokens, and while a window arrives, the place where a control WILL be
//                   never holds another control; Back right after a click keeps the address and the page
//                   together; the assistant column takes clicks during the change; a skipped change leaves no
//                   error; a press at the very edge of a wide button is still a click;
//   2) motion OFF — the default under automation: nothing travels, no transition is started;
//   3) the system setting "reduce motion" wins over the person's own "on";
//   4) the system setting "reduce transparency" turns the glass into solid sheets and puts out the light
//      behind the page (styles/tokens.css) — text must not depend on a blur the person switched off.
const H = require('./_harness');
const { expect, sleep } = H;

// counts the view transitions the app starts, the ones that really animate, and the ones the browser skipped
const countTransitions = () => {
  window.__vt = { started: 0, animated: 0, skipped: null };
  const orig = document.startViewTransition && document.startViewTransition.bind(document);
  if (!orig) return;
  document.startViewTransition = (cb) => {
    window.__vt.started += 1;
    const t = orig(cb);
    t.ready.then(() => { window.__vt.animated += 1; }, (e) => { window.__vt.skipped = String(e); });
    t.finished.catch(() => {});
    return t;
  };
};
const tokens = (page) => page.evaluate(() => {
  const cs = getComputedStyle(document.documentElement);
  // the build writes 120ms as .12s
  const ms = (n) => { const v = cs.getPropertyValue(n).trim(); const x = parseFloat(v) || 0; return /ms$/.test(v) ? x : Math.round(x * 1000); };
  return { off: document.documentElement.dataset.kbMotion === 'off', fast: ms('--motion-fast'), base: ms('--motion-base'), slow: ms('--motion-slow'), press: parseFloat(cs.getPropertyValue('--press-scale')) };
});
const clickButton = (page, re) => page.evaluate((r) => {
  const el = [...document.querySelectorAll('button')].find((b) => new RegExp(r).test((b.innerText || '').trim()) && b.offsetParent !== null);
  if (el) el.click();
  return !!el;
}, re);
const NEW_TASK = '^(Nový úkol|New task)$';
const toTasks = async (page) => {
  await page.click('[data-nav="tasks"]');
  await page.waitForFunction(() => window.location.pathname === '/tasks', { timeout: 10000 }).catch(() => {});
  await page.waitForSelector('button[role="combobox"]', { timeout: 10000 }).catch(() => {});
  await sleep(700);
};

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-motion' });
  await inst.register('motion@example.com', { name: 'Motion' });
  const A = await inst.login('motion@example.com');
  const { page, chyby: errors, novaStranka: newPage } = await H.browser({ viewport: { width: 1440, height: 900 } });
  const signIn = async (p, motion, { counted = true } = {}) => {
    if (counted) await p.evaluateOnNewDocument(countTransitions);
    await p.evaluateOnNewDocument((tk, m) => {
      localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tk, record: {} }));
      if (m) localStorage.setItem('kb-motion', m); else localStorage.removeItem('kb-motion');
    }, A, motion);
  };

  console.log('== motion ON (the person asked for it) ==');
  await signIn(page, 'on');
  await page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('[data-nav="tasks"]', { timeout: 15000 });
  await sleep(800);
  if (!(await page.evaluate(() => typeof document.startViewTransition === 'function'))) H.preskoceno('this Chrome has no View Transitions — the page change cannot be checked');
  let tk = await tokens(page);
  expect(!tk.off && tk.fast > 0 && tk.base >= tk.fast && tk.slow >= tk.base && tk.press < 1,
    `kb-motion = 'on' beats automation: lengths ${tk.fast} / ${tk.base} / ${tk.slow} ms, press ${tk.press}`);

  await toTasks(page);
  let vt = await page.evaluate(() => ({ ...window.__vt, path: window.location.pathname }));
  expect(vt.path === '/tasks', 'the bar leads to Tasks');
  expect(vt.started >= 1 && vt.animated >= 1 && !vt.skipped,
    `the page change ran in a view transition that animated (started ${vt.started}, animated ${vt.animated}${vt.skipped ? ', skipped: ' + vt.skipped : ''})`);
  expect(await page.evaluate(() => document.querySelectorAll('[data-app-header-obal]').length === 1), 'one top bar on the page');
  const cut = await page.evaluate(() => ({ top: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--kb-vt-top')), bar: document.querySelector('.kb-bar').getBoundingClientRect().bottom }));
  expect(cut.bar > 0 && Math.abs(cut.top - cut.bar) <= 1, `the old picture is cut off right under the top bar, so the bar is never covered (${cut.top} vs ${cut.bar} px)`);

  console.log('== while the old page is still fading, the new page already takes clicks ==');
  // The fade is slowed down ten times, so that "during the fade" is a moment a click can be aimed at.
  const slowDown = await page.createCDPSession();
  await slowDown.send('Animation.enable');
  await slowDown.send('Animation.setPlaybackRate', { playbackRate: 0.1 });
  await page.click('[data-nav="projects"]');
  await page.waitForFunction(() => window.location.pathname === '/' && window.__vt.animated >= 2, { timeout: 10000 }).catch(() => {});
  const during = await page.evaluate(() => {
    const bar = document.querySelector('.kb-bar').getBoundingClientRect();
    const onBar = document.elementFromPoint(bar.left + bar.width / 2, bar.top + bar.height / 2);
    const onPage = document.elementFromPoint(window.innerWidth / 2, (bar.bottom + window.innerHeight) / 2);
    return { active: document.documentElement.matches(':active-view-transition'), bar: !!onBar && !!onBar.closest('.kb-bar'), pageLive: !!onPage && onPage !== document.documentElement && onPage !== document.body };
  });
  expect(during.active, 'the old page is still fading (the transition is active)');
  expect(during.bar, 'under the pointer on the top bar is the bar itself, not the picture');
  expect(during.pageLive, 'under the pointer in the page is the new page, not the picture');
  // a real click on the bar, still during the fade: it must lead to Tasks
  const stillFading = await page.evaluate(() => document.documentElement.matches(':active-view-transition'));
  await page.click('[data-nav="tasks"]');
  await page.waitForFunction(() => window.location.pathname === '/tasks', { timeout: 5000 }).catch(() => {});
  expect(stillFading && (await page.evaluate(() => window.location.pathname)) === '/tasks', 'a click made while the old page was fading was not lost');
  await slowDown.send('Animation.setPlaybackRate', { playbackRate: 1 });
  await slowDown.detach();
  await page.waitForFunction(() => !document.documentElement.matches(':active-view-transition'), { timeout: 8000 }).catch(() => {});
  await page.waitForSelector('button[role="combobox"]', { timeout: 10000 }).catch(() => {});
  await sleep(700);
  // and at real speed: how long is the page deaf, and how long does the change last to the eye
  const deaf = await page.evaluate(() => new Promise((resolve) => {
    const nav = document.querySelector('[data-nav="projects"]');
    nav.addEventListener('click', () => {
      const t0 = performance.now(); let wasDeaf = false, hearsFrom = 0, ran = false;
      const poll = () => {
        const now = performance.now() - t0;
        const under = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
        const active = document.documentElement.matches(':active-view-transition');
        if (under === document.documentElement || under === null) { wasDeaf = true; hearsFrom = 0; } else if (wasDeaf && !hearsFrom) hearsFrom = now;
        if (active) ran = true;
        if ((ran && !active) || now > 3000) { resolve({ deafMs: Math.round(wasDeaf ? hearsFrom : 0), visibleMs: Math.round(ran ? now : 0) }); return; }
        setTimeout(poll, 3);
      };
      setTimeout(poll, 0);
    }, { once: true, capture: true });
    nav.click();
  }));
  expect(deaf.visibleMs > 0 && deaf.visibleMs - deaf.deafMs >= 100,
    `the page hears clicks again long before the change is over (deaf ${deaf.deafMs} ms of the ${deaf.visibleMs} ms the change lasts)`);
  await sleep(600);
  await toTasks(page);

  console.log('== Back right after a click on the bar: the address and the page stay together ==');
  // The browser calls a transition's callback LATER (it takes the picture first). A Back that came in between
  // was written at once and then overwritten by that callback: the address said Tasks, the page shown was Projects.
  const shownFor = { '/': 'projects', '/tasks': 'tasks' };
  const apart = [];
  for (const gap of [0, 20, 60]) {
    await page.evaluate((g) => { document.querySelector('[data-nav="projects"]').click(); setTimeout(() => window.history.back(), g); }, gap);
    await sleep(1300);
    const st = await page.evaluate(() => ({ path: window.location.pathname, shown: document.querySelector('[data-nav].border-primary')?.getAttribute('data-nav') || null,
      live: document.documentElement.classList.contains('kb-vt-live') }));
    if (shownFor[st.path] !== st.shown || st.live) apart.push(`${gap} ms: ${st.path} shows ${st.shown}${st.live ? ', kb-vt-live left behind' : ''}`);
    if (st.path !== '/tasks') await toTasks(page);
  }
  expect(apart.length === 0, `Back 0, 20 and 60 ms after the click: the page shown matches the address (${apart.join('; ') || 'every time'})`);

  console.log('== the assistant column takes clicks while the page changes ==');
  // It has its own picture, so that the fading page does not cover it — but in the NEW state it must not be
  // captured, or it is deaf for the whole change (it was: 0.3 s, and the click fell through to the page under it).
  if (!(await page.$('[data-testid="chat-panel"]'))) await page.click('[data-testid="chat-toggle"]').catch(() => {});
  const column = await page.waitForSelector('[data-testid="chat-panel"]', { timeout: 8000 }).catch(() => null);
  expect(!!column, 'the assistant column is open');
  if (column) {
    await sleep(800);
    await page.evaluate(() => { window.__hit = null; document.addEventListener('pointerdown', (e) => { window.__hit = !!(e.target.closest && e.target.closest('[data-testid="chat-panel"]')); }, { capture: true }); });
    const slow2 = await page.createCDPSession();
    await slow2.send('Animation.enable');
    await slow2.send('Animation.setPlaybackRate', { playbackRate: 0.1 });
    const startedBefore = await page.evaluate(() => window.__vt.animated);
    await page.click('[data-nav="projects"]');
    await page.waitForFunction((n) => window.location.pathname === '/' && window.__vt.animated > n, { timeout: 10000 }, startedBefore).catch(() => {});
    const inColumn = await page.evaluate(() => {
      const r = document.querySelector('[data-testid="chat-panel"]').getBoundingClientRect();
      const under = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { fading: document.documentElement.matches(':active-view-transition'), column: !!under && !!under.closest('[data-testid="chat-panel"]'), x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    expect(inColumn.fading && inColumn.column, `during the fade, the point in the middle of the column is the column (${JSON.stringify({ fading: inColumn.fading, column: inColumn.column })})`);
    await page.mouse.click(inColumn.x, inColumn.y);
    expect((await page.evaluate(() => window.__hit)) === true, 'and a real press there lands in the column, not on the page under it');
    await slow2.send('Animation.setPlaybackRate', { playbackRate: 1 });
    await slow2.detach();
    await page.waitForFunction(() => !document.documentElement.matches(':active-view-transition'), { timeout: 8000 }).catch(() => {});
    await page.click('[data-testid="chat-toggle"]').catch(() => {});
    await page.waitForFunction(() => !document.querySelector('[data-testid="chat-panel"]'), { timeout: 5000 }).catch(() => {});
    await sleep(500);
  }
  await toTasks(page);

  console.log('== a window arrives and leaves ==');
  expect(await clickButton(page, NEW_TASK), 'the "new task" button is there');
  await page.waitForSelector('[role="dialog"]', { timeout: 8000 }).catch(() => {});
  const arrival = await page.evaluate(() => { const d = document.querySelector('[role="dialog"]'); if (!d) return null; const cs = getComputedStyle(d); return { name: cs.animationName, ms: parseFloat(cs.animationDuration) * 1000 }; });
  expect(arrival && arrival.name === 'kb-window-in' && arrival.ms > 0, `the window arrives by the look's animation (${JSON.stringify(arrival)})`);
  await sleep(700);
  const settled = await page.evaluate(() => { const d = document.querySelector('[role="dialog"]'); if (!d) return null; const r = d.getBoundingClientRect(); return { op: getComputedStyle(d).opacity, dx: Math.round(r.left + r.width / 2 - window.innerWidth / 2) }; });
  expect(settled && settled.op === '1' && Math.abs(settled.dx) <= 2, `settled: opaque and centred (${JSON.stringify(settled)})`);
  // where each control ends up — then open again and watch those places frame by frame
  const places = await page.evaluate(() => [...document.querySelectorAll('[role="dialog"] button, [role="dialog"] input, [role="dialog"] textarea')]
    .filter((e) => e.offsetParent !== null && !e.disabled).map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; }));
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 5000 }).catch(() => {});
  expect(!(await page.$('[role="dialog"]')), 'Escape closes it and it leaves the page');
  const watched = await page.evaluate((re, places) => new Promise((resolve) => {
    const btn = [...document.querySelectorAll('button')].find((b) => new RegExp(re).test((b.innerText || '').trim()) && b.offsetParent !== null);
    const t0 = performance.now(); const out = { frames: 0, moving: 0, wrong: 0, settledMs: null };
    btn.click();
    const controls = () => [...document.querySelectorAll('[role="dialog"] button, [role="dialog"] input, [role="dialog"] textarea')].filter((e) => e.offsetParent !== null && !e.disabled);
    const tick = () => {
      const d = document.querySelector('[role="dialog"]');
      if (d) {
        out.frames += 1;
        if (d.getAnimations().some((a) => a.playState === 'running')) out.moving += 1;
        const list = controls(); let all = list.length === places.length;
        places.forEach(([x, y], i) => {
          const hit = document.elementFromPoint(x, y); const own = list[i];
          const other = list.find((c) => c !== own && (c === hit || c.contains(hit)));
          if (other) out.wrong += 1;
          if (!own || !(own === hit || own.contains(hit))) all = false;
        });
        if (all && out.settledMs === null) out.settledMs = Math.round(performance.now() - t0);
      }
      if (performance.now() - t0 < 600) requestAnimationFrame(tick); else resolve(out);
    };
    requestAnimationFrame(tick);
  }), NEW_TASK, places);
  expect(places.length >= 3 && watched.frames >= 3 && watched.moving >= 1, `watched the window arrive (${places.length} controls, ${watched.frames} frames, ${watched.moving} of them moving)`);
  expect(watched.wrong === 0, `while it arrives, the place of a control never holds ANOTHER control (${watched.wrong} wrong hits)`);
  expect(watched.settledMs !== null, `and by the end every control is under its final place (${watched.settledMs} ms after the click)`);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 5000 }).catch(() => {});

  console.log('== a list opens and closes ==');
  await page.focus('button[role="combobox"]');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.kb-pop[data-state="open"]', { timeout: 5000 }).catch(() => {});
  const menu = await page.evaluate(() => { const p = document.querySelector('.kb-pop[data-state="open"]'); if (!p) return null; const cs = getComputedStyle(p); return { name: cs.animationName, ms: parseFloat(cs.animationDuration) * 1000 }; });
  expect(menu && menu.name === 'kb-pop-in' && menu.ms > 0, `the list arrives by the look's animation (${JSON.stringify(menu)})`);
  await sleep(500);
  expect(await page.evaluate(() => { const p = document.querySelector('.kb-pop[data-state="open"]'); return !!p && getComputedStyle(p).opacity === '1'; }), 'settled: opaque');
  await page.keyboard.press('Escape');
  // the list leaves the page only when its closing animation ENDS; until then the page under it takes no clicks
  await page.waitForFunction(() => !document.querySelector('.kb-pop'), { timeout: 5000 }).catch(() => {});
  expect(await page.evaluate(() => !document.querySelector('.kb-pop') && getComputedStyle(document.body).pointerEvents !== 'none'), 'Escape closes it, it leaves the page and the page takes clicks again');

  console.log('== into a map and back ==');
  await page.click('[data-nav="projects"]');
  await page.waitForSelector('.kb-card-hover', { timeout: 10000 }).catch(() => {});
  await sleep(600);
  // the cases above skipped transitions on purpose (Back in the middle of one, a change overtaken by the next); from here on a skip is a fault again
  const before = await page.evaluate(() => { window.__vt.skipped = null; return window.__vt.started; });
  await page.click('.kb-card-hover');
  await page.waitForFunction(() => window.location.pathname.startsWith('/map/'), { timeout: 10000 }).catch(() => {});
  await page.waitForSelector('.react-flow__node', { timeout: 15000 }).catch(() => {});
  await sleep(800);
  vt = await page.evaluate(() => ({ ...window.__vt, path: window.location.pathname, nodes: document.querySelectorAll('.react-flow__node').length }));
  expect(vt.path.startsWith('/map/') && vt.nodes > 0, `a project card opens the map (${vt.nodes} nodes)`);
  expect(vt.started > before && !vt.skipped, `in a view transition (started ${vt.started}${vt.skipped ? ', skipped: ' + vt.skipped : ''})`);
  const beforeBack = vt.started;
  await page.goBack();
  await page.waitForFunction(() => window.location.pathname === '/', { timeout: 10000 }).catch(() => {});
  await sleep(600);
  vt = await page.evaluate(() => ({ ...window.__vt, path: window.location.pathname }));
  expect(vt.path === '/', 'back returns Home');
  expect(vt.started === beforeBack, 'back is NOT animated (the browser already shows its own way back; lib/KbRouter.jsx)');
  await page.close();

  console.log('== nothing of the suite in the page: a skipped change leaves no error; a press at a button\'s edge; field focus ==');
  // The counter above takes the transition's `ready` promise and so handles its rejection FOR the app — on this
  // page the app runs as in a person's browser (a change overtaken by the next one rejected `ready` unhandled).
  const p5 = await newPage();
  await signIn(p5, 'on', { counted: false });
  await p5.evaluateOnNewDocument(() => { window.__rejected = []; window.addEventListener('unhandledrejection', (e) => window.__rejected.push(String(e.reason).slice(0, 80))); });
  await p5.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  await p5.waitForSelector('[data-nav="tasks"]', { timeout: 15000 });
  await sleep(800);
  for (const gap of [0, 20, 60]) {
    await p5.evaluate((g) => { document.querySelector('[data-nav="tasks"]').click(); setTimeout(() => document.querySelector('[data-nav="projects"]').click(), g); }, gap);
    await sleep(1000);
  }
  const rejected = await p5.evaluate(() => ({ list: window.__rejected, path: window.location.pathname, shown: document.querySelector('[data-nav].border-primary')?.getAttribute('data-nav') || null }));
  expect(rejected.list.length === 0, `two changes of page 0, 20 and 60 ms apart leave no unhandled rejection (${rejected.list.join(' | ') || 'none'})`);
  expect(rejected.path === '/' && rejected.shown === 'projects', `and end on the page clicked last (${rejected.path}, shows ${rejected.shown})`);
  // the sign-in page: one wide button, one field (the form is shown to a signed-in person too)
  await p5.goto(`${inst.base}/login`, { waitUntil: 'networkidle2' });
  await p5.waitForSelector('#email', { timeout: 15000 });
  await sleep(700);
  await p5.focus('#email');
  await p5.keyboard.type('a');
  await sleep(350);
  const field = await p5.evaluate(() => {
    const probe = document.createElement('div'); document.body.appendChild(probe);
    const colour = (v) => { probe.style.color = v; return getComputedStyle(probe).color; };
    const out = { border: getComputedStyle(document.querySelector('#email')).borderTopColor, ring: colour('hsl(var(--ring))'), rest: colour('hsl(var(--input))') };
    probe.remove(); return out;
  });
  expect(field.border === field.ring && field.ring !== field.rest, `a focused field shows the ring colour on its border, not only a faint glow (${field.border}; at rest ${field.rest})`);
  const wide = await p5.evaluate(() => {
    window.__clicks = 0;
    const b = document.querySelector('button[type="submit"]'); b.type = 'button'; b.addEventListener('click', () => { window.__clicks += 1; });
    const r = b.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height };
  });
  const press = async (x, y) => { await p5.mouse.move(x, y); await p5.mouse.down(); await sleep(220); await p5.mouse.up(); await sleep(120); };
  await press(wide.x + 2, wide.y + wide.h / 2);
  await press(wide.x + wide.w - 2, wide.y + wide.h / 2);
  const atEdges = await p5.evaluate(() => window.__clicks);
  await press(wide.x - 3, wide.y + wide.h / 2);
  expect(atEdges === 2 && (await p5.evaluate(() => window.__clicks)) === 2,
    `a ${Math.round(wide.w)} px wide button held for 0.2 s 2 px from its left and right edge: ${atEdges} of 2 presses are clicks (a pressed button shrinks; it must not shrink away from under the pointer), and a press just outside is none`);
  await p5.close();

  console.log('== motion OFF (the default under automation) ==');
  const p2 = await newPage();
  await signIn(p2, '');
  await p2.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  await p2.waitForSelector('[data-nav="tasks"]', { timeout: 15000 });
  await sleep(600);
  tk = await tokens(p2);
  expect(tk.off && tk.fast === 0 && tk.base === 0 && tk.slow === 0 && tk.press === 1, `nothing travels: lengths ${tk.fast} / ${tk.base} / ${tk.slow} ms, press ${tk.press}`);
  await toTasks(p2);
  vt = await p2.evaluate(() => ({ ...window.__vt, path: window.location.pathname }));
  expect(vt.path === '/tasks' && vt.started === 0, `the page changes at once, no view transition (started ${vt.started})`);
  await clickButton(p2, NEW_TASK);
  await p2.waitForSelector('[role="dialog"]', { timeout: 8000 }).catch(() => {});
  const atOnce = await p2.evaluate(() => { const d = document.querySelector('[role="dialog"]'); if (!d) return null; const cs = getComputedStyle(d); return { ms: parseFloat(cs.animationDuration) * 1000, op: cs.opacity, running: d.getAnimations().filter((a) => a.playState === 'running').length }; });
  expect(atOnce && atOnce.ms === 0 && atOnce.op === '1' && atOnce.running === 0, `a window is there at once (${JSON.stringify(atOnce)})`);
  await p2.close();

  console.log('== the system asks for less motion: it wins over the person\'s own "on" ==');
  const p3 = await newPage();
  await p3.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await signIn(p3, 'on');
  await p3.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  await p3.waitForSelector('[data-nav="tasks"]', { timeout: 15000 });
  await sleep(600);
  tk = await tokens(p3);
  expect(tk.fast === 0 && tk.base === 0 && tk.slow === 0 && tk.press === 1, `lengths ${tk.fast} / ${tk.base} / ${tk.slow} ms, press ${tk.press}`);
  await toTasks(p3);
  vt = await p3.evaluate(() => ({ ...window.__vt, path: window.location.pathname }));
  expect(vt.path === '/tasks' && vt.started === 0, `no view transition (started ${vt.started})`);
  await p3.close();

  console.log('== the system asks for less transparency: solid sheets, no light behind the page ==');
  const p4 = await newPage();
  await signIn(p4, '');
  const glass = (p) => p.evaluate(() => {
    const bar = document.querySelector('.kb-bar'); const cs = bar ? getComputedStyle(bar) : null;
    const alpha = (c) => { const n = (c.match(/[\d.]+/g) || []).map(Number); return n.length > 3 ? n[3] : 1; };
    return { blur: cs ? (cs.backdropFilter || cs.webkitBackdropFilter || 'none') : null, image: cs ? cs.backgroundImage : null, alpha: cs ? alpha(cs.backgroundColor) : null,
      glow: getComputedStyle(document.documentElement).getPropertyValue('--page-glow').trim().slice(0, 15), asked: window.matchMedia('(prefers-reduced-transparency: reduce)').matches };
  });
  await p4.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  await p4.waitForSelector('.kb-bar', { timeout: 15000 });
  let s = await glass(p4);
  expect(/blur/.test(s.blur) && /gradient/.test(s.image) && /^radial-gradient/.test(s.glow), `by default the bar is glass over a lit page (${s.blur}; glow ${s.glow}…)`);
  const cdp = await p4.createCDPSession();
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
  await sleep(300);
  s = await glass(p4);
  if (!s.asked) H.preskoceno('this Chrome cannot emulate prefers-reduced-transparency');
  else expect(s.blur === 'none' && s.image === 'none' && s.alpha === 1 && s.glow === 'none', `the bar is a solid sheet and the light is out (${JSON.stringify(s)})`);
  // every page of this suite writes into the same list (tests/_harness.js)
  expect(errors.length === 0, `console without errors on all five pages (${errors.slice(0, 3).join(' | ')})`);
}, { nazev: 'UI-MOTION' });
