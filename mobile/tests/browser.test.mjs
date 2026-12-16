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
    if (url.pathname.endsWith('/rpc/aos_finance_details_ready')) return reply(true);
    if (url.pathname.endsWith('/rpc/aos_apply_card_debt') || url.pathname.endsWith('/rpc/aos_apply_change') || url.pathname.endsWith('/rpc/aos_apply_finance')) {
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
    if (/\/aos_(records|finance|finance_feed|card_debts)$/.test(url.pathname)) {
      let selected = [...rows.values()].filter(row => ['expense','bank','card_debt'].includes(row.entity_kind) !== url.pathname.endsWith('/aos_records'));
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
      await page.goto(origin); await page.getByLabel('E-posta', { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await page.screenshot({ path: `${screenshots}/login.png`, fullPage: true });
      await page.getByLabel('E-posta', { exact: true }).fill(account.email); await page.getByLabel('Şifre', { exact: true }).fill('wrong');
      await page.getByRole('button', { name: 'Şifreyi göster' }).click();
      assert.equal(await page.locator('#password').getAttribute('type'), 'text');
      await page.getByRole('button', { name: 'Giriş', exact: true }).click();
      await page.getByText('Giriş yapılamadı.').waitFor();
      assert.equal(await page.getByLabel('Şifre', { exact: true }).inputValue(), '');
      assert.equal(await page.locator('#password').getAttribute('type'), 'password');
    });
    await t.test('SDK login creates a real-shaped session and task creation uses the RPC', async () => {
      await page.getByLabel('Şifre', { exact: true }).fill('mock-password'); await page.getByRole('button', { name: 'Giriş', exact: true }).click();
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
      await page.getByLabel('Süre ve çalışma', { exact: true }).fill('30 dk kontrol çalıştım');
      await page.getByRole('button', { name: 'Kaydet' }).click();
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
    await t.test('a desktop rename of the built-in list keeps its stable ID', async () => {
      rows.set('task_list:genel', { user_id: account.id, entity_kind: 'task_list', entity_id: 'genel',
        payload: { id: 'genel', name: 'Gelen kutusu' }, row_version: 1, change_seq: ++seq, is_deleted: false });
      await page.locator('#sync-button').click();
      await page.waitForFunction(() => document.querySelector('#task-list option[value="genel"]')?.textContent === 'Gelen kutusu');
      assert.equal(await page.locator('#task-list option[value="genel"]').count(), 1);
    });
    await t.test('dates, list validation and long labels work on a small phone', async () => {
      await page.setViewportSize({ width: 320, height: 640 });
      const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
      await page.getByRole('button', { name: 'Yeni liste oluştur' }).click();
      const name = page.getByLabel('Liste adı');
      await name.fill('Genel');
      await page.getByRole('button', { name: 'Oluştur', exact: true }).click();
      await page.getByRole('dialog').getByText('Bu liste zaten var.').waitFor();
      const listName = 'Elektrik ve Elektronik Mühendisliği Laboratuvarı';
      await name.fill(listName);
      await page.getByRole('button', { name: 'Oluştur', exact: true }).click();
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      const due = page.getByLabel('Son tarih, isteğe bağlı');
      await due.fill('2099-12-25');
      assert.equal(await page.locator('#task-day').innerText(), '25 Ara 2099');
      assert.ok(await fits());
      await page.screenshot({ path: `${screenshots}/narrow.png` });
      await page.getByRole('button', { name: 'Tarihi kaldır' }).click();
      assert.equal(await due.inputValue(), '');
      await due.fill('2099-12-25');
      const title = 'Laboratuvar raporunu teslim et';
      const count = await page.locator('#open-count').innerText();
      await page.getByLabel('Yeni görev', { exact: true }).fill(title);
      await page.getByRole('button', { name: 'Görevi ekle' }).click();
      await page.waitForFunction(() => !document.getElementById('task-title').value);
      assert.equal(await page.locator('#open-count').innerText(), count);
      assert.equal(await page.getByRole('heading', { name: title }).count(), 0);
      await page.getByRole('button', { name: 'Tüm işler' }).click();
      const task = page.getByRole('article').filter({ hasText: title });
      await task.getByText(listName).waitFor();
      assert.ok(await fits());
      await page.getByRole('button', { name: 'Günlük', exact: true }).click();
      await page.getByLabel('Günlük tarihi').fill('2024-02-29');
      await page.locator('#activity-items').waitFor({ state: 'hidden' });
      assert.equal(await page.locator('#journal-total').innerText(), '0 dk');
      assert.equal(await page.locator('#journal-day').innerText(), '29 Şub 2024');
      assert.ok(await fits());
      await page.screenshot({ path: `${screenshots}/past.png` });
      await page.setViewportSize({ width: 390, height: 844 });
    });
    await t.test('profile tab shows account totals across dates and reflects connectivity', async () => {
      await page.setViewportSize({ width: 320, height: 640 });
      const profile = page.getByRole('button', { name: 'Profil', exact: true });
      await profile.click();
      assert.equal(await profile.getAttribute('aria-current'), 'page');
      await page.getByRole('heading', { name: 'Profil', exact: true }).waitFor();
      await page.getByText(account.email, { exact: true }).waitFor();
      assert.equal(await page.locator('#profile-time').innerText(), '30 dk');
      assert.equal(await page.locator('#journal-section').isVisible(), false);
      assert.equal(await page.locator('#tasks-section').isVisible(), false);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({ path: `${screenshots}/profile.png` });
      await context.setOffline(true);
      await page.locator('#profile-status').filter({ hasText: 'Çevrimdışı' }).waitFor();
      const sync = page.getByRole('button', { name: 'Şimdi eşitle' });
      assert.ok(await sync.isDisabled());
      await context.setOffline(false);
      await sync.click();
      await page.locator('#profile-status').filter({ hasText: 'Tüm değişiklikler eşitlendi' }).waitFor();
      await page.getByRole('button', { name: 'Günlük', exact: true }).click();
      assert.equal(await page.getByLabel('Günlük tarihi').inputValue(), '2024-02-29');
      await page.setViewportSize({ width: 390, height: 844 });
    });
    await t.test('finance keeps cents and bank totals separate across a reload', async () => {
      await page.locator('[data-tab=finance]').click();
      await page.locator('#expense-new').click();
      await page.getByLabel('Firma',{exact:true}).fill('Market');
      await page.getByLabel('Tutar (TL)').fill('1.234,50');
      await page.locator('[name=category]').selectOption('Market');
      await page.locator('#finance-save').click();
      await page.locator('#expenses').getByText('Market',{exact:true}).waitFor();
      const period = await page.locator('#finance-month').inputValue();
      const debt = async (card,amount) => {
        await page.locator('#'+card+'-edit').click();
        await page.getByLabel('Dönem borcu (TL)').fill(amount);
        await page.locator('[name=dueDate]').fill('2027-01-05');
        await page.locator('#finance-save').click();
        await page.locator('#finance-dialog').waitFor({state:'hidden',timeout:3000});
      };
      await debt('world','3.550,75');
      await debt('combo','0');
      assert.match(await page.locator('#combo-debt').innerText(),/0,00/);
      await debt('combo','880,25');
      assert.match(await page.locator('#debt-total').innerText(),/4[.]431,00/);
      await page.locator('#month-prev').click();
      assert.equal(await page.locator('#debt-total').innerText(),'—');
      await debt('world','120');
      await page.locator('#world-edit').click();
      page.once('dialog', d => d.accept());
      await page.getByText('Bu dönemin borcunu sil').click();
      await page.locator('#finance-dialog').waitFor({state:'hidden'});
      assert.equal(await page.locator('#debt-total').innerText(),'—');
      await page.locator('#month-next').click();
      assert.equal(await page.locator('#finance-month').inputValue(),period);
      await page.waitForFunction(() => document.getElementById('sync-status').textContent === 'Tüm değişiklikler eşitlendi');
      assert.equal(rows.get('card_debt:combo-'+period).payload.debt,88025);
      await page.reload();
      await page.locator('[data-tab=finance]').click();
      await page.getByText('Market',{exact:true}).waitFor();
      assert.match(await page.locator('#debt-total').innerText(),/4[.]431,00/);
      assert.match(await page.locator('#finance-total').innerText(),/1[.]234,50/);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({path:screenshots+'/finance.png'});
    });
    await t.test('statement preview writes only selected rows and cannot double import',async()=>{
      const month=await page.locator('#finance-month').inputValue();
      const open=async()=>{
        await page.locator('#import-statement').click();
        await page.locator('[name=bank]').selectOption('Worldcard');
        await page.locator('input[type=file]').setInputFiles({name:'test.csv',mimeType:'text/csv',
          buffer:Buffer.from('Tarih;Firma;Tutar\n'+month+'-02;Bakkal;-50,00\n'+month+'-03;İade;10,00')});
        await page.locator('#finance-save').click();
        await page.locator('.statement-line').waitFor({timeout:3000});
      };
      await open();
      assert.equal(await page.locator('.statement-line').count(),1);
      await page.locator('#finance-save').click();
      await page.locator('#other-items').getByText('Bakkal').waitFor({timeout:3000});
      assert.match(await page.locator('#debt-total').innerText(),/4[.]431,00/);
      await open();
      assert.ok(await page.locator('.statement-line input').isDisabled());
      await page.locator('#finance-close').click();
    });
    await t.test('monthly chart excludes credit debt and filters by card',async()=>{
      await page.locator('#analytics summary').click();
      await page.locator('#analysis-card').selectOption('Worldcard');
      await page.locator('#analysis-body').getByText('BAKKAL',{exact:true}).waitFor({timeout:3000});
      assert.equal(await page.locator('#analysis-body progress').count(),8);
      await page.locator('#analysis-card').selectOption('Yapı Kredi');
      assert.match(await page.locator('#analysis-body').innerText(),/1[.]234,50/);
      await page.screenshot({path:screenshots+'/analysis.png',fullPage:true});
    });
    await t.test('Android update control belongs to Profile and old phone records require confirmation', async () => {
      await page.addInitScript(() => {
        let owner, enabled = false;
        const waiting = [{id:'sms-'+'a'.repeat(64),title:'Test mağaza',bank:'Yapı Kredi',date:'2026-12-01',time:'12:01',cents:1200}];
        window.AcademicSms = {
          session:id => { owner = id; }, enabled:()=>enabled,
          toggle:()=>{ enabled = !enabled; window.dispatchEvent(new Event('smschange')); },
          pending:()=> JSON.stringify(owner && enabled ? waiting : []),
          dismiss:id=>{ if (waiting[0]?.id === id) waiting.pop(); }
        };
        window.AcademicReminders = {allowed:()=>true, route:()=>'', replace:(id,data)=>window.alerts=JSON.parse(data)};
        window.AcademicAndroid = { version:()=> '0.3.0-preview', checkUpdates:()=>window.checked = true,
          hasLegacy:()=>true, legacy:()=>JSON.stringify({bank:{balance:999},expenses:[]}) };
      });
      await page.reload();
      await page.locator('[data-tab=finance]').click();
      assert.equal(await page.locator('#version-button').isVisible(),false);
      for (const height of [844,420]) {
        await page.setViewportSize({width:390,height});
        const bounds = await page.locator('#bottom-nav').boundingBox();
        assert.equal(bounds.y + bounds.height, height);
        assert.ok(bounds.height <= 64);
      }
      await page.setViewportSize({width:390,height:844});
      await page.locator('#sms-toggle').click();
      await page.getByText('İncele ve onayla').waitFor();
      assert.ok(![...rows.values()].some(row => row.payload.title === 'Test mağaza'));
      await page.getByText('İncele ve onayla').click();
      await page.locator('#finance-save').click();
      await page.locator('#sms-pending article').waitFor({state:'detached'});
      await page.waitForFunction(() => document.getElementById('sync-status').textContent === 'Tüm değişiklikler eşitlendi');
      assert.equal([...rows.values()].filter(row => row.payload.title === 'Test mağaza').length,1);
      await page.locator('#sms-toggle').click();
      page.once('dialog', dialog => dialog.accept());
      await page.locator('#legacy-import').click();
      await page.locator('#legacy-import').waitFor({state:'hidden'});
      assert.equal(await page.locator('#bank-balance').count(),0);
      await page.locator('[data-tab=profile]').click();
      await page.locator('#remind-debt').check();
      await page.locator('#remind-daily').check();
      await page.locator('#remind-task').check();
      await page.locator('#reminder-options button').click();
      assert.equal(await page.evaluate(()=>window.alerts.filter(a=>a.id.startsWith('debt:')).length),2);
      assert.ok(await page.evaluate(()=>window.alerts.some(a=>a.id==='daily')));
      await page.locator('#version-button').click();
      assert.equal(await page.evaluate(()=>window.checked),true);
      await page.locator('[data-tab=today]').click();
    });
    await t.test('rescheduling a task replaces the local alert and completion cancels it',async()=>{
      await page.locator('#task-title').fill('Hatırlatma testi');
      await page.getByRole('button',{name:'Görevi ekle',exact:true}).click();
      await page.getByRole('button',{name:'Hatırlatma testi: tarih ve saat'}).click({timeout:3000});
      await page.locator('#schedule-day').fill('2030-01-02');
      await page.locator('#schedule-time').fill('10:30');
      await page.locator('#schedule-form button[type=submit]').click();
      await page.waitForFunction(()=>window.alerts.some(a=>a.when==='2030-01-02T10:30'),null,{timeout:3000});
      await page.locator('[data-tab=tasks]').click();
      await page.getByRole('button',{name:'Hatırlatma testi: tamamla'}).click({timeout:3000});
      await page.waitForFunction(()=>!window.alerts.some(a=>a.when==='2030-01-02T10:30'),null,{timeout:3000});
    });
    await t.test('sign-out removes personal cache and stored session on this device', async () => {
      await page.waitForFunction(() => document.getElementById('sync-status').textContent === 'Tüm değişiklikler eşitlendi');
      await page.getByRole('button', { name: 'Profilim', exact: true }).click();
      await page.getByRole('heading', { name: 'Profil', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Çıkış', exact: true }).click();
      await page.getByLabel('E-posta', { exact: true }).waitFor();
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
