// UI e2e: Mental maths — the Enter of the last answer does not throw the result of the round away.
//
// Answers are confirmed with Enter. When the time ran out a moment before the key landed, the same Enter
// started a new round at once and the result screen was never seen. Enter is ignored for 1.5 s after the
// end of a round; later it starts a new round as before.
//
// Run: KB_TEST_IMAGE=<image> node product/tests/ui-brain-math-enter.js
const H = require('./_harness');
const { expect, sleep } = H;

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-brain-math-enter', env: { KB_UVODNI_MAPA: 0 } });
  const { page } = await H.browser({ viewport: { width: 900, height: 800 } });
  await page.goto(`${inst.base}/brain/math.html`, { waitUntil: 'networkidle2' });
  const phase = () => page.evaluate(() => S.phase); // the game's state object (a top-level const of the page)
  expect((await phase()) === 'idle', `the game waits for its start (${await phase()})`);
  await page.keyboard.press('Enter');
  await sleep(300);
  expect((await phase()) === 'running', `Enter starts the round (${await phase()})`);
  await page.evaluate(() => endRound(true, 1000)); // the time ran out
  await page.keyboard.press('Enter');               // the Enter of the last answer lands right after
  await sleep(300);
  expect((await phase()) === 'ended', `Enter right after the end keeps the result on the screen (${await phase()})`);
  await sleep(1600);
  await page.keyboard.press('Enter');
  await sleep(300);
  expect((await phase()) !== 'ended', `Enter later starts a new round as before (${await phase()})`);
}, { nazev: 'UI-BRAIN-MATH-ENTER' });
