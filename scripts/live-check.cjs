// One real-browser run of the core path: note -> review -> tasks -> reload -> plan. Needs both processes running
// (`npm run tools`, `npm start`) and the local model. Uses a fresh browser profile, so your own tasks are untouched.
// PLAYWRIGHT_DIR=<a playwright package> CHROME_BIN=<chromium> node scripts/live-check.cjs
const { chromium } = require(process.env.PLAYWRIGHT_DIR || 'playwright');
const url = process.env.TEMPO_URL || 'http://127.0.0.1:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const failures = [];
  const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${detail}`); if (!ok) failures.push(name); };
  page.on('pageerror', error => check('page error', false, error.message));
  try {
    await page.goto(url);
    const chat = page.getByRole('region', { name: 'Tempo chat' });
    await chat.getByLabel('Message Tempo').fill('Send the report tomorrow at 3 pm, and call the bank tomorrow at 10:30 am');
    await chat.getByRole('button', { name: 'Send', exact: true }).click();
    const review = page.getByRole('region', { name: 'Review extracted tasks' });
    await review.waitFor({ timeout: 90000 });
    const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('tempo_tasks') || '[]'));
    check('nothing is stored before the review is confirmed', (await stored()).length === 0);

    const day = new Date(); day.setDate(day.getDate() + 1);
    const tomorrow = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    const due = await review.locator('input[type="datetime-local"]').evaluateAll(inputs => inputs.map(input => input.value));
    check('each task has its own deadline in local time',
      due.length === 2 && [...due].sort().join() === `${tomorrow}T10:30,${tomorrow}T15:00`, due.join(' '));
    await review.getByRole('button', { name: /^Add/ }).click();
    check('two tasks stored after confirming', (await stored()).length === 2);
    await page.reload();
    check('tasks survive a reload', (await stored()).length === 2);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
    await chat.getByRole('button', { name: 'Plan my day' }).click();
    await page.waitForFunction(() => /No capacity|did not fit|does not fit|remaining|Start with|unscheduled/i.test(document.body.innerText), null, { timeout: 20000 })
      .then(() => check('the planner answers', true), () => check('the planner answers', false));
  } catch (error) {
    check('run finished', false, error.message.split('\n')[0]);
  }
  await browser.close();
  process.exit(failures.length ? 1 : 0);
})();
