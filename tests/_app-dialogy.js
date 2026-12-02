// Shared by every UI suite, with or without _harness.js.
// The app's own confirmation / notice dialog (frontend/src/lib/appDialogs.js) — the successor of
// the browser windows that suites used to answer with page.on('dialog').
//   await H.appDialogy(page, (d) => { seen.push(d); return true; });   // d = { typ: 'confirm' | 'alert', text }
// The callback may be async; its result answers a confirm (false = Cancel), a notice is always
// closed with its one button. Without a callback every dialog is accepted. Survives navigation.
// Called more than once on a page, every callback hears the dialog; one `false` means Cancel.
const appDialogyPosluchaci = new WeakMap();
async function appDialogy(page, odpoved) {
  if (appDialogyPosluchaci.has(page)) { if (odpoved) appDialogyPosluchaci.get(page).push(odpoved); return; }
  const posluchaci = odpoved ? [odpoved] : [];
  appDialogyPosluchaci.set(page, posluchaci);
  await page.exposeFunction('__kbAppDialog', async (typ, text) => {
    let ano = true;
    for (const f of posluchaci) if ((await f({ typ, text })) === false) ano = false;
    return ano;
  });
  const hlidac = () => {
    if (window.__kbAppDialogHlidac) return;
    window.__kbAppDialogHlidac = true;
    // One answer per QUESTION, not per element: the dialog node is reused when the next question
    // comes while the previous one is still fading out (or waits in the queue behind it) — a node
    // marked "answered" for good left that next question open (found with the confirmations that
    // "Confirmations and Undo" added, analysis 5 wave 3).
    const projdi = async () => {
      for (const el of document.querySelectorAll('[data-testid="potvrzeni-dialog"], [data-testid="oznameni-dialog"]')) {
        if (el.getAttribute('data-state') !== 'open') { el.removeAttribute('data-auto'); continue; }
        const notice = el.getAttribute('data-testid') === 'oznameni-dialog';
        const text = (el.querySelector('[data-testid="potvrzeni-text"]') || {}).innerText || '';
        if (el.getAttribute('data-auto') === `1${text}`) continue;
        el.setAttribute('data-auto', `1${text}`);
        const ano = await window.__kbAppDialog(notice ? 'alert' : 'confirm', text);
        const b = el.querySelector(notice ? '[data-testid="oznameni-ok"]' : (ano ? '[data-testid="potvrzeni-ano"]' : '[data-testid="potvrzeni-ne"]'));
        if (b) b.click();
      }
    };
    new MutationObserver(() => { projdi(); }).observe(document, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-state'] });
  };
  await page.evaluateOnNewDocument(hlidac);
  await page.evaluate(hlidac).catch(() => {});
}

// Answer ONE open question of the app by hand: waits for the dialog, returns its text and presses
// "yes" (the red / confirming button) or "no". For suites that do not use the automatic appDialogy().
async function odpovezOkno(page, ano = true, timeout = 8000) {
  await page.waitForSelector('[data-testid="potvrzeni-dialog"][data-state="open"]', { timeout });
  const text = await page.$eval('[data-testid="potvrzeni-dialog"][data-state="open"] [data-testid="potvrzeni-text"]', (el) => el.innerText);
  await page.click(`[data-testid="potvrzeni-dialog"][data-state="open"] [data-testid="${ano ? 'potvrzeni-ano' : 'potvrzeni-ne'}"]`);
  // gone from the page, not only "closing": while the cover fades out it still takes the next click
  await page.waitForSelector('[data-testid="potvrzeni-dialog"]', { hidden: true, timeout }).catch(() => {});
  await new Promise((r) => setTimeout(r, 200));
  return text;
}

module.exports = { appDialogy, odpovezOkno };
