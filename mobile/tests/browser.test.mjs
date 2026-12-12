import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from '../dev-server.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const account = { id: '11111111-1111-4111-8111-111111111111', email: 'test@example.invalid',
  aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: {}, identities: [], created_at: '2026-01-01T00:00:00Z' };
const jwt = `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: account.id, aud: 'authenticated', role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.test-only-signature`;
const session = { access_token: jwt, refresh_token: 'test-only-refresh-token', expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: account };

test('mobile screens, Supabase SDK, offline queue and cache isolation', { timeout: 90000 }, async t => {
  const server = createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const rows = new Map(), receipts = new Map(), pageErrors = []; let seq = 0, rpcCalls = 0, releaseHeld, notifyHeld;
  const held = new Promise(resolve => { notifyHeld = resolve; });
  const page = await context.newPage(); page.on('pageerror', error => pageErrors.push(error.message));
  await context.route('https://lhpcoabktuytafrmxjux.supabase.co/**', async route => {
    const request = route.request(), url = new URL(request.url());
    const headers = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info,x-supabase-api-version', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Content-Type': 'application/json' };
    const reply = (body, status = 200) => route.fulfill({ status, headers, body: JSON.stringify(body) });
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (url.pathname.endsWith('/auth/v1/token')) {
      if (request.postDataJSON()?.password === 'wrong') return reply({ error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400);
      return reply(session);
    }
    if (url.pathname.endsWith('/auth/v1/user')) return reply(account);
    if (url.pathname.endsWith('/auth/v1/logout')) return route.fulfill({ status: 204, headers });
    if (url.pathname.includes('/rest/v1/') && request.headers()['authorization'] !== `Bearer ${jwt}`)
      return reply({ code: 'PGRST301', message: 'Expected signed-in user token' }, 401);
    if (url.pathname.endsWith('/rpc/aos_apply_change')) {
      rpcCalls++; const op = request.postDataJSON(), key = `${op.p_entity_kind}:${op.p_entity_id}`;
      if (op.p_payload?.title === 'Yavaş bağlantıdaki iş' && !op.p_is_deleted) {
        await new Promise(resolve => { releaseHeld = resolve; notifyHeld(); });
      }
      if (receipts.has(op.p_operation_id)) return reply(receipts.get(op.p_operation_id));
      const old = rows.get(key);
      if ((old?.row_version || 0) !== op.p_expected_version) return reply({ code: '40001', message: 'SYNC_CONFLICT' }, 409);
      const result = { user_id: account.id, entity_kind: op.p_entity_kind, entity_id: op.p_entity_id,
        payload: op.p_is_deleted ? {} : op.p_payload, row_version: (old?.row_version || 0) + 1,
        change_seq: ++seq, updated_at: new Date().toISOString(), is_deleted: op.p_is_deleted };
      rows.set(key, result); receipts.set(op.p_operation_id, result); return reply(result);
    }
    if (url.pathname.endsWith('/aos_records')) {
      let selected = [...rows.values()];
      for (const column of ['entity_kind', 'entity_id']) if (url.searchParams.has(column)) selected = selected.filter(row => row[column] === url.searchParams.get(column).slice(3));
      if (url.searchParams.has('change_seq')) selected = selected.filter(row => row.change_seq > Number(url.searchParams.get('change_seq').slice(3)));
      return reply(selected.sort((a, b) => a.change_seq - b.change_seq).slice(0, Number(url.searchParams.get('limit') || 200)));
    }
    return reply({ message: `Unexpected mock endpoint ${url.pathname}` }, 500);
  });
  const screenshots = process.env.SCREENSHOT_DIR || fileURLToPath(new URL('../test-artifacts', import.meta.url));
  await mkdir(screenshots, { recursive: true });
  try {
    await t.test('login screen fits a phone and handles failed credentials', async () => {
      await page.goto(origin); await page.getByRole('heading', { name: 'Buradan devam et.' }).waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await page.screenshot({ path: `${screenshots}/login.png`, fullPage: true });
      await page.getByLabel('E-posta', { exact: true }).fill(account.email); await page.getByLabel('Şifre', { exact: true }).fill('wrong');
      await page.getByRole('button', { name: 'Giriş yap' }).click();
      await page.getByText('Giriş yapılamadı. E-posta ve şifreni kontrol et.').waitFor();
      assert.equal(await page.getByLabel('Şifre', { exact: true }).inputValue(), '');
    });
    await t.test('SDK login creates a real-shaped session and task creation uses the RPC', async () => {
      await page.getByLabel('Şifre', { exact: true }).fill('mock-password'); await page.getByRole('button', { name: 'Giriş yap' }).click();
      await page.getByRole('heading', { name: 'Bugün', exact: true }).waitFor();
      await page.getByLabel('Yeni görev', { exact: true }).fill('Kontrol sistemleri çalış');
      await page.getByRole('button', { name: 'Görevi ekle', exact: true }).click();
      await page.getByRole('heading', { name: 'Kontrol sistemleri çalış', exact: true }).waitFor();
      await page.waitForFunction(() => document.getElementById('sync-status').textContent === 'Tüm değişiklikler eşitlendi');
      assert.equal(rows.size, 1); assert.equal(rpcCalls, 1);
    });
    await t.test('a new local task is not blocked or lost while a network write is in flight', async () => {
      await page.getByLabel('Yeni görev', { exact: true }).fill('Yavaş bağlantıdaki iş');
      await page.getByRole('button', { name: 'Görevi ekle', exact: true }).click();
      await held;
      await page.getByLabel('Yeni görev', { exact: true }).fill('Eşitleme sırasında eklenen iş');
      await page.getByRole('button', { name: 'Görevi ekle', exact: true }).click();
      await page.getByRole('heading', { name: 'Eşitleme sırasında eklenen iş', exact: true }).waitFor({ timeout: 2000 });
      releaseHeld();
      await page.waitForFunction(() => document.getElementById('sync-status').textContent === 'Tüm değişiklikler eşitlendi');
      assert.equal([...rows.values()].filter(row => row.payload.title === 'Eşitleme sırasında eklenen iş').length, 1);
      for (const title of ['Yavaş bağlantıdaki iş', 'Eşitleme sırasında eklenen iş']) {
        page.once('dialog', dialog => dialog.accept());
        await page.getByRole('button', { name: `${title}: sil`, exact: true }).click();
      }
    });
    await t.test('user text is rendered as text, never markup', async () => {
      await page.getByLabel('Yeni görev', { exact: true }).fill('<img src=x onerror=alert(1)>');
      await page.getByRole('button', { name: 'Görevi ekle', exact: true }).click();
      await page.getByRole('heading', { name: '<img src=x onerror=alert(1)>', exact: true }).waitFor();
      assert.equal(await page.locator('.task-list img').count(), 0);
      page.once('dialog', dialog => dialog.accept());
      await page.getByRole('button', { name: '<img src=x onerror=alert(1)>: sil', exact: true }).click();
      await page.getByRole('heading', { name: '<img src=x onerror=alert(1)>', exact: true }).waitFor({ state: 'hidden' });
    });
    await t.test('manual activity is saved and counted once', async () => {
      await page.getByRole('button', { name: 'Günlük', exact: true }).click();
      await page.getByLabel('Bugün ne yaptın?', { exact: true }).fill('30 dk kontrol çalıştım');
      await page.getByRole('button', { name: 'Çalışmayı kaydet' }).click();
      await page.getByRole('heading', { name: 'kontrol çalıştım', exact: true }).waitFor();
      assert.equal(await page.locator('#journal-total').innerText(), '30 dk');
      await page.screenshot({ path: `${screenshots}/journal.png`, fullPage: true });
    });
    await t.test('offline mutation survives a reload and syncs once after reconnection', async () => {
      await page.waitForFunction(() => document.getElementById('sync-status').textContent === 'Tüm değişiklikler eşitlendi');
      await page.evaluate(async () => { await navigator.serviceWorker.ready; });
      await page.getByRole('button', { name: 'Bugün', exact: true }).click();
      await context.setOffline(true);
      await page.getByLabel('Yeni görev', { exact: true }).fill('Çevrimdışı iş');
      await page.getByRole('button', { name: 'Görevi ekle', exact: true }).click();
      await page.getByRole('heading', { name: 'Çevrimdışı iş', exact: true }).waitFor();
      await page.reload(); await page.getByRole('heading', { name: 'Çevrimdışı iş', exact: true }).waitFor();
      assert.ok((await page.locator('#sync-status').innerText()).includes('Çevrimdışı'));
      await context.setOffline(false);
      await page.waitForFunction(() => document.getElementById('sync-status').textContent === 'Tüm değişiklikler eşitlendi');
      assert.equal([...rows.values()].filter(r => r.payload.title === 'Çevrimdışı iş').length, 1);
    });
    await t.test('stale writes show a conflict and remote resolution preserves server data', async () => {
      const original = [...rows.values()].find(row => row.payload.title === 'Kontrol sistemleri çalış');
      original.payload = { ...original.payload, title: 'Diğer cihazdaki görev' };
      original.row_version++; original.change_seq = ++seq;
      await page.getByRole('button', { name: 'Kontrol sistemleri çalış: tamamla', exact: true }).click();
      await page.getByText('Bu kayıt iki cihazda değişmiş.').waitFor();
      await page.getByRole('button', { name: 'Sunucudakini kullan', exact: true }).click();
      await page.getByRole('heading', { name: 'Diğer cihazdaki görev', exact: true }).waitFor();
      await page.getByText('Bu kayıt iki cihazda değişmiş.').waitFor({ state: 'hidden' });
    });
    await t.test('narrow Android layout has no horizontal overflow', async () => {
      await page.setViewportSize({ width: 320, height: 740 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: `${screenshots}/tasks.png`, fullPage: true });
    });
    await t.test('sign-out removes personal cache and stored session on this device', async () => {
      await page.waitForFunction(() => document.getElementById('sync-status').textContent === 'Tüm değişiklikler eşitlendi');
      await page.getByRole('button', { name: 'Hesap ve uygulama ayarları' }).click();
      await page.getByRole('button', { name: 'Bu cihazdan çıkış yap', exact: true }).click();
      await page.getByRole('heading', { name: 'Buradan devam et.' }).waitFor();
      assert.equal(await page.evaluate(() => localStorage.getItem('academic-os.auth.lhpcoabktuytafrmxjux')), null);
      const cached = await page.evaluate(async id => {
        const { loadAccount } = await import('./storage.mjs'); return loadAccount(id);
      }, account.id);
      assert.equal(cached.pending.length, 0); assert.deepEqual(cached.records, {});
      assert.equal(await page.locator('#workspace').isVisible(), false);
    });
    assert.deepEqual(pageErrors, []);
  } finally { await context.close(); await browser.close(); await new Promise(resolve => server.close(resolve)); }
});
