const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createServer } = require('node:http');
const path = require('node:path');
const test = require('node:test');
const { chromium } = require('playwright-core');

const root = path.resolve(__dirname, '../dist/client');
const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png' };

test('desktop and mobile play in an iframe without pointer-lock or outbound requests', async () => {
  const server = createServer(async (req, res) => {
    const requestPath = new URL(req.url, 'http://localhost').pathname;
    if (requestPath === '/fixture') {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<meta name="viewport" content="width=device-width, initial-scale=1"><body style="margin:0"><iframe title="Preview" sandbox="allow-scripts allow-same-origin" src="/game.html?place=TEST" style="width:100%;height:100dvh;border:0;display:block"></iframe>');
      return;
    }
    const file = path.join(root, requestPath);
    if (!file.startsWith(root + path.sep)) { res.writeHead(404).end(); return; }
    try {
      const body = await fs.readFile(file);
      res.writeHead(200, {
        'content-type': mime[path.extname(file)],
        'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; object-src 'none'",
      }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    const addr = `http://127.0.0.1:${server.address().port}`;
    const executablePath = process.env.CHROME_PATH || '/usr/bin/google-chrome';
    browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    for (const mobile of [false, true]) {
      const page = await browser.newPage({
        viewport: mobile ? { width: 390, height: 700 } : { width: 720, height: 500 },
        hasTouch: mobile, isMobile: mobile,
      });
      const failures = [];
      page.setDefaultTimeout(20000);
      page.on('pageerror', (err) => failures.push(err.message));
      page.on('request', req => { if (!req.url().startsWith(addr + '/')) failures.push(req.url()); });
      const screenshot = async (name) => {
        if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, `${name}.png`) });
      };
      await page.goto(`${addr}/splash.html`);
      if (mobile) await page.setViewportSize({width: 390, height: 320});
      assert.equal(await page.getByRole('button', { name: 'Play in Reddit' }).isVisible(), true);
      if (mobile) { await screenshot('wbc-reddit-launch'); await page.setViewportSize({width: 390, height: 700}); }
      await page.goto(`${addr}/fixture`);
      const frame = page.frameLocator('iframe');
      const start = frame.getByRole('button', { name: /Enter the world/ });
      await start.click();
      await frame.locator('#st').filter({hasText: /Caught \d+ L/}).waitFor();
      assert.equal(await frame.locator('#joy').count(), mobile ? 1 : 0);
      const press = (id) => mobile ? frame.locator(id).tap() : frame.locator(id).click();
      await press('#reddit-rain');
      await frame.locator('#lb').waitFor({ state: 'visible' });
      assert.match(await frame.locator('#lb').textContent(), /Rain 20 mm\/h/);
      await press('#bk');
      await frame.locator('#lb').filter({hasText: /Rain 60 mm\/h/}).waitFor();
      if (!mobile) {
        const canvas = frame.locator('canvas').first();
        const box = await canvas.boundingBox();
        await page.mouse.move(box.x + 310, box.y + 360);
        const before = await canvas.screenshot();
        await page.mouse.down();
        await page.mouse.move(box.x + 450, box.y + 420, { steps: 5 });
        await page.mouse.up();
        const after = await canvas.screenshot();
        assert.notDeepEqual(after, before);
      }
      await screenshot(mobile ? 'wbc-reddit-mobile' : 'wbc-reddit-desktop');
      await press('#bL');
      await frame.locator('#lrun').waitFor();
      assert.equal(await frame.locator('#lab canvas').count(), 3);
      assert.deepEqual(failures, []);
      await page.close();
    }
  } finally {
    await browser?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
