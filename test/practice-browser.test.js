import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

test('editable practice invalidates results independently of the recorded run', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [1280, 375]) {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      await page.goto(new URL('../docs/try-it.html', import.meta.url).href);
      const failure = page.getByLabel('Failure', { exact: true });
      const note = page.getByLabel('Offline note');
      const run = () => page.getByRole('button', { name: 'Run practice checks' }).click();
      const status = () => page.locator('#practice-status').textContent();
      const steps = () => page.locator('#practice-steps li').allTextContents();
      const replay = () => page.locator('#index').innerText();
      await page.getByRole('button', { name: 'Lost edit' }).click();
      const replayBefore = await replay();
      const replayStatus = await page.locator('#status').innerText();
      const stale = async () => {
        assert.match(await status(), /Inputs changed/);
        assert.deepEqual(await steps(), []);
        assert.equal(await replay(), replayBefore);
        assert.equal(await page.locator('#status').innerText(), replayStatus);
      };
      assert.match(await status(), /Simulation passed/);
      await failure.selectOption('upgrade');
      await stale();
      await run();
      assert.match(await status(), /Simulated failure/);
      assert.match((await steps())[2], /Upgrade.*failed/);
      assert.match((await steps())[3], /Backup restore.*not run/);
      await failure.selectOption('none');
      await stale();
      await run();
      assert.match(await status(), /Simulation passed/);
      await note.fill('A new fictional note');
      await stale();
      await run();
      assert.match(await status(), /Simulation passed/);
      assert.ok((await steps()).every(step => step.includes('A new fictional note')));
      await page.getByRole('button', { name: 'Reset', exact: true }).click();
      assert.match(await status(), /Simulation passed/);
      assert.ok((await steps()).every(step => step.includes('A fictional offline note')));
      assert.match(await replay(), /Step 17 of 27/);
      await page.close();
    }
  } finally { await browser.close(); }
});
