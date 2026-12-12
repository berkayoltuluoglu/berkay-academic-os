import { config } from './config.js';
import { createBackend } from './api.mjs';
import { copy, emptyState, enqueue, keyOf, mergeRows, minutesLabel, parseActivity, resolveConflict,
  syncPass, today, uuid, validDate, visibleRows } from './core.mjs';
import { accountLock, clearAccount, loadAccount, saveAccount } from './storage.mjs';

const $ = id => document.getElementById(id);
const hintKey = `${config.authStorageKey}.account`;
const backend = createBackend();
let user, state = emptyState(), tab = 'today', syncing = false, generation = 0,
  lastError = '', linkedTask = '', installPrompt, toastTimer, signingOut = false;
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('academic-os-mobile') : null;
const node = (tag, className, text) => {
  const element = document.createElement(tag); if (className) element.className = className;
  if (text !== undefined) element.textContent = text; return element;
};
function button(text, label, action, className = 'text-button') {
  const element = node('button', className, text); element.type = 'button';
  if (label) element.setAttribute('aria-label', label);
  element.addEventListener('click', () => Promise.resolve(action()).catch(showError)); return element;
}
function showError(error) { toast(error?.message || 'İşlem tamamlanamadı. Girdin korundu.'); }
function toast(message) {
  clearTimeout(toastTimer); $('toast').textContent = message; $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5000);
}
async function stored(work) {
  const account = user; if (!account) throw new Error('Önce giriş yap.');
  return accountLock(account.id, async () => {
    if (user?.id !== account.id) throw new Error('Oturum değişti.');
    const fresh = await loadAccount(account.id), result = await work(fresh);
    await saveAccount(account.id, fresh); state = fresh; render();
    channel?.postMessage({ userId: account.id }); return result;
  });
}
function change(kind, id, payload, deleted = false) {
  return stored(fresh => enqueue(fresh, kind, id, payload, deleted)).then(() => {
    toast(navigator.onLine ? 'Cihaza kaydedildi.' : 'Cihaza kaydedildi. Bağlantıda gönderilecek.');
    void synchronize();
  });
}
async function activate(account) {
  if (!account || user?.id === account.id) return;
  const token = ++generation; user = account; state = emptyState(); lastError = '';
  localStorage.setItem(hintKey, JSON.stringify({ id: account.id, email: account.email }));
  $('login-screen').hidden = true; $('workspace').hidden = false;
  $('bottom-nav').hidden = false; $('account-button').hidden = false;
  $('account-email').textContent = account.email || '';
  $('account-button').textContent = (account.email || 'AO').slice(0, 2).toLocaleUpperCase('tr');
  try { const loaded = await loadAccount(account.id); if (generation !== token) return; state = loaded; render(); void synchronize(); }
  catch (error) { showError(error); }
}
function showLogin() {
  generation++; user = null; state = emptyState(); syncing = false;
  $('login-screen').hidden = false; $('workspace').hidden = true;
  $('bottom-nav').hidden = true; $('account-button').hidden = true;
  $('account-dialog').close();
}

async function synchronize() {
  if (!user || syncing || !navigator.onLine || signingOut) { renderStatus(); return; }
  const account = user, token = generation;
  const run = async () => {
    if (generation !== token) return;
    syncing = true; lastError = ''; renderStatus();
    try {
      const snapshot = await accountLock(account.id, () => loadAccount(account.id));
      let checkpoint = copy(snapshot);
      const persist = async current => accountLock(account.id, async () => {
        if (generation !== token || signingOut) throw new Error('Oturum değişti.');
        const disk = await loadAccount(account.id);
        const remaining = new Set(current.pending.map(op => op.p_operation_id));
        const acknowledged = new Set(checkpoint.pending.filter(op => !remaining.has(op.p_operation_id)).map(op => op.p_operation_id));
        disk.pending = disk.pending.filter(op => !acknowledged.has(op.p_operation_id));
        for (const op of current.pending) {
          const saved = disk.pending.find(p => p.p_operation_id === op.p_operation_id);
          if (saved) { saved.status = op.status; saved.error = op.error; }
        }
        mergeRows(disk, Object.values(current.records));
        disk.cursor = Math.max(disk.cursor, current.cursor); disk.syncedAt = current.syncedAt || disk.syncedAt;
        await saveAccount(account.id, disk); checkpoint = copy(current);
        state = disk; render(); channel?.postMessage({ userId: account.id });
      });
      const error = await syncPass(snapshot, backend.api, persist);
      if (error) lastError = 'Bağlantı kurulamadı. Kayıtların cihazda bekliyor.';
    } catch (error) { lastError = error.code === 'PGRST301' || error.status === 401
      ? 'Oturumunu yenilemek için tekrar giriş yap.' : 'Eşitlenemedi. Kayıtların cihazda korunuyor.'; }
    finally { if (generation === token) {
      syncing = false; render();
      const sendable = state.pending.some(op => op.status === 'queued' && !state.pending.some(other =>
        `${other.p_entity_kind}:${other.p_entity_id}` === `${op.p_entity_kind}:${op.p_entity_id}` && other.status !== 'queued'));
      if (sendable && !lastError) setTimeout(() => { if (generation === token) void synchronize(); }, 250);
    } }
  };
  if (navigator.locks) await navigator.locks.request(`academic-os-sync:${account.id}`, { ifAvailable: true }, lock => lock ? run() : undefined);
  else await run();
}
function renderStatus() {
  if (!user) return;
  const count = state.pending.length;
  $('sync-dot').className = `status-dot${syncing ? ' spinning' : (!navigator.onLine || count || lastError) ? ' waiting' : ''}`;
  $('sync-status').textContent = syncing ? 'Eşitleniyor…' : !navigator.onLine
    ? `Çevrimdışı${count ? ` · ${count} değişiklik cihazda` : ' · cihazdaki kayıtlar'}`
    : lastError || (count ? `${count} değişiklik bekliyor` : state.syncedAt ? 'Tüm değişiklikler eşitlendi' : 'Henüz eşitlenmedi');
  $('sync-button').disabled = syncing || !navigator.onLine;
  $('logout-button').disabled = syncing || signingOut;
}
function renderConflicts() {
  const container = $('conflicts'); container.replaceChildren(); const shown = new Set();
  for (const op of state.pending.filter(p => p.status !== 'queued')) {
    const key = `${op.p_entity_kind}:${op.p_entity_id}`; if (shown.has(key)) continue; shown.add(key);
    const card = node('div', 'conflict-card');
    card.append(node('strong', '', op.status === 'conflict' ? 'Bu kayıt iki cihazda değişmiş.' : 'Bir kayıt gönderilemedi.'));
    const last = state.pending.filter(p => `${p.p_entity_kind}:${p.p_entity_id}` === key).at(-1);
    card.append(node('p', '', `Cihazdaki: ${last.p_is_deleted ? 'Silinmiş' : last.p_payload.title || last.p_payload.name || 'Kayıt'}`));
    if (op.status === 'conflict') {
      const remote = state.records[key];
      card.append(node('p', 'small', `Sunucudaki: ${!remote || remote.is_deleted ? 'Silinmiş' : remote.payload.title || remote.payload.name || 'Kayıt'}`));
      for (const [choice, text] of [['remote', 'Sunucudakini kullan'], ['local', 'Cihazdakini kaydet']]) {
        const control = button(text, '', () => stored(fresh => resolveConflict(fresh, key, choice)).then(synchronize));
        control.disabled = syncing; card.append(control);
      }
    } else card.append(button('Bekleyen değişikliği kaldır', '', async () => {
      if (!confirm('Yalnızca cihazdaki bu bekleyen değişiklikler kaldırılsın mı?')) return;
      await stored(fresh => { fresh.pending = fresh.pending.filter(p => `${p.p_entity_kind}:${p.p_entity_id}` !== key); });
    }));
    container.append(card);
  }
}
function render() {
  if (!user) return; renderStatus(); renderConflicts();
  const currentDay = today(), rows = visibleRows(state), tasks = rows.filter(r => r.entity_kind === 'task');
  $('date-label').textContent = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', weekday: 'long' }).format(new Date());
  $('page-title').textContent = { today: 'Bugün', tasks: 'Tüm işler', journal: 'Bugün ne yaptım?' }[tab];
  $('tasks-section').hidden = tab === 'journal'; $('journal-section').hidden = tab !== 'journal';
  document.querySelectorAll('[data-tab]').forEach(button => {
    button.classList.toggle('active', button.dataset.tab === tab);
    if (button.dataset.tab === tab) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
  });
  const selectedList = $('task-list').value || 'genel';
  const lists = [{ entity_id: 'genel', payload: { name: 'Genel' } }, ...rows.filter(r => r.entity_kind === 'task_list' && r.entity_id !== 'genel')];
  $('task-list').replaceChildren(...lists.map(list => {
    const option = node('option', '', list.payload.name); option.value = list.entity_id; return option;
  }));
  if (lists.some(list => list.entity_id === selectedList)) $('task-list').value = selectedList;
  let open = tasks.filter(r => r.payload.status !== 'Tamamlandı');
  $('open-count').textContent = open.length;
  const due = r => r.payload.date || '9999-99-99';
  open.sort((a, b) => due(a).localeCompare(due(b)) || a.payload.title.localeCompare(b.payload.title, 'tr'));
  const current = open.filter(r => !r.payload.date || r.payload.date <= currentDay);
  $('next-task').textContent = (current[0] || open[0])?.payload.title || 'Yeni bir iş ekle.';
  if (tab === 'today') open = current;
  $('task-list-heading').textContent = tab === 'today' ? 'Bugün ve bekleyenler' : 'Yapılacaklar';
  $('task-count').textContent = `${open.length} iş`;
  $('task-list-items').replaceChildren(...open.map(taskCard));
  if (!open.length) $('task-list-items').append(empty('Biraz alan açıldı.', tab === 'today' ? 'Bugün için bekleyen işin yok. Yeni bir iş ekleyebilir veya tüm işlerine bakabilirsin.' : 'İlk işini yukarıdan ekle.'));
  const done = tasks.filter(r => r.payload.status === 'Tamamlandı');
  $('done-count').textContent = done.length; $('done-items').replaceChildren(...done.map(taskCard));
  $('journal-date').max = currentDay;
  if (!$('journal-date').value) $('journal-date').value = currentDay;
  const activities = rows.filter(r => r.entity_kind === 'activity' && r.payload.date === $('journal-date').value);
  activities.sort((a, b) => (a.payload.start || '99:99').localeCompare(b.payload.start || '99:99'));
  $('journal-total').textContent = minutesLabel(activities.reduce((sum, r) => sum + (Number(r.payload.minutes) || 0), 0));
  $('activity-items').replaceChildren(...activities.map(activityCard));
  if (!activities.length) $('activity-items').append(empty('Bugünün kaydı burada başlayacak.', 'Kısa bir satır yeter: ne yaptın, ne kadar sürdü?'));
  $('activity-link').hidden = !linkedTask;
  if (linkedTask) {
    const task = tasks.find(r => r.entity_id === linkedTask);
    $('activity-link').replaceChildren(node('span', '', `Bağlı iş: ${task?.payload.title || 'Görev'}`),
      button('×', 'Görev bağlantısını kaldır', () => { linkedTask = ''; render(); }));
  }
}
function empty(title, detail) { const box = node('div', 'empty'); box.append(node('h3', '', title), node('p', '', detail)); return box; }
function taskCard(row) {
  const done = row.payload.status === 'Tamamlandı', card = node('article', `task-card${done ? ' done' : ''}`);
  const toggle = button(done ? '✓' : '', `${row.payload.title}: ${done ? 'yeniden aç' : 'tamamla'}`, async () => {
    await stored(fresh => {
      const latest = visibleRows(fresh).find(r => keyOf(r) === keyOf(row));
      if (!latest) throw new Error('Bu kayıt değişti. Sayfayı yenile.');
      enqueue(fresh, 'task', row.entity_id, { ...latest.payload, status: latest.payload.status === 'Tamamlandı' ? 'Bekliyor' : 'Tamamlandı' });
    }); void synchronize();
  }, 'check-button');
  toggle.setAttribute('aria-pressed', String(done));
  const content = node('div', 'task-content'); content.append(node('h3', '', row.payload.title));
  const meta = node('div', 'task-meta');
  if (row.payload.date) {
    const date = node('span', row.payload.date < today() && !done ? 'overdue' : '', row.payload.date === today() ? 'Bugün' : row.payload.date.split('-').reverse().join('.'));
    meta.append(date);
  }
  if (row.local) meta.append(node('span', '', 'Cihazda'));
  if (meta.childElementCount) content.append(meta);
  const actions = node('div', 'task-actions');
  if (!done) actions.append(button('Süre kaydet', '', () => {
    linkedTask = row.entity_id; tab = 'journal'; $('activity-input').value = row.payload.title; render();
    $('activity-input').focus(); $('activity-input').setSelectionRange(0, 0);
  }));
  actions.append(button('Sil', `${row.payload.title}: sil`, async () => {
    if (confirm('Bu görev silinsin mi?')) await change('task', row.entity_id, {}, true);
  }));
  content.append(actions); card.append(toggle, content); return card;
}
function activityCard(row) {
  const card = node('article', 'activity-card'), body = node('div', 'activity-content');
  body.append(node('span', 'eyebrow', row.payload.start ? `${row.payload.start}–${row.payload.end}` : 'SÜRESİYLE'), node('h3', '', row.payload.title));
  card.append(body, node('span', 'duration', minutesLabel(row.payload.minutes)), button('×', `${row.payload.title}: kaydı sil`, async () => {
    if (confirm('Bu çalışma kaydı silinsin mi?')) await change('activity', row.entity_id, {}, true);
  }, 'icon-button')); return card;
}

$('login-form').addEventListener('submit', async event => {
  event.preventDefault(); $('login-button').disabled = true; $('login-error').textContent = '';
  try {
    const { data, error } = await backend.client.auth.signInWithPassword({ email: $('email').value.trim(), password: $('password').value });
    if (error) throw error; await activate(data.user);
  } catch (error) { $('login-error').textContent = error.code === 'email_not_confirmed'
    ? 'E-posta adresini doğruladıktan sonra tekrar dene.' : navigator.onLine ? 'Giriş yapılamadı. E-posta ve şifreni kontrol et.' : 'İlk giriş için internet bağlantısı gerekiyor.'; }
  finally { $('password').value = ''; $('login-button').disabled = false; }
});
$('task-form').addEventListener('submit', async event => {
  event.preventDefault(); const title = $('task-title').value.trim(), date = $('task-date').value || null;
  if (!title || title.length > 1000 || (date && !validDate(date))) return;
  const submit = event.submitter; if (submit) submit.disabled = true;
  try { await change('task', uuid(), { title, date, description: '', status: 'Bekliyor', dueTime: null,
    priority: 'Normal', estimatedMinutes: 0, loggedMinutes: 0, subtasks: [], listId: $('task-list').value || 'genel' });
    $('task-title').value = ''; $('task-date').value = ''; $('task-title').focus(); }
  catch (error) { showError(error); } finally { if (submit) submit.disabled = false; }
});
$('activity-form').addEventListener('submit', async event => {
  event.preventDefault(); $('activity-error').textContent = ''; const submit = event.submitter; if (submit) submit.disabled = true;
  try {
    const date = $('journal-date').value;
    if (!validDate(date) || date > today()) throw new Error('Bugün veya geçmiş bir gün seç.');
    const parsed = parseActivity($('activity-input').value);
    await change('activity', uuid(), { ...parsed, date, taskId: linkedTask, focusId: '' });
    $('activity-input').value = ''; linkedTask = ''; render();
  } catch (error) { $('activity-error').textContent = error.message; }
  finally { if (submit) submit.disabled = false; }
});
$('list-form').addEventListener('submit', async event => {
  event.preventDefault(); const name = $('list-name').value.trim(); if (!name) return;
  if (visibleRows(state).some(r => r.entity_kind === 'task_list' && r.payload.name.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr')) || name.toLocaleLowerCase('tr') === 'genel') { toast('Bu adla bir liste zaten var.'); return; }
  try { const id = uuid(); await change('task_list', id, { id, name }); $('task-list').value = id; $('list-dialog').close(); $('list-name').value = ''; }
  catch (error) { showError(error); }
});
document.querySelectorAll('[data-tab]').forEach(button => button.addEventListener('click', () => { tab = button.dataset.tab; render(); }));
$('journal-date').addEventListener('change', render);
$('sync-button').addEventListener('click', synchronize);
$('new-list-button').addEventListener('click', () => { $('list-dialog').showModal(); $('list-name').focus(); });
$('close-list').addEventListener('click', () => $('list-dialog').close());
$('account-button').addEventListener('click', () => $('account-dialog').showModal());
$('logout-button').addEventListener('click', async () => {
  if (syncing || signingOut || !user) return;
  if (state.pending.length && !confirm(`${state.pending.length} değişiklik henüz eşitlenmedi. Çıkış yaparsan bu cihazdaki bekleyen değişiklikler silinecek. Devam edilsin mi?`)) return;
  const accountId = user.id; signingOut = true; generation++; renderStatus();
  try {
    await accountLock(accountId, () => clearAccount(accountId));
    localStorage.removeItem(hintKey); channel?.postMessage({ logout: accountId });
    // Clear this application's owned session keys even if the network is down.
    // A fresh page then has no in-memory SDK session left.
    await Promise.race([backend.client.auth.signOut({ scope: 'local' }),
      new Promise(resolve => setTimeout(resolve, 4000))]);
    localStorage.removeItem(config.authStorageKey); localStorage.removeItem(`${config.authStorageKey}-code-verifier`);
    location.reload();
  } catch (error) { signingOut = false; showError(error); }
});
window.addEventListener('online', () => { renderStatus(); void synchronize(); });
window.addEventListener('offline', renderStatus);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); void synchronize(); } });
setInterval(() => { if (!document.hidden) void synchronize(); }, 30000);
channel?.addEventListener('message', async ({ data }) => {
  if (data.logout && data.logout === user?.id) { showLogin(); return; }
  if (data.userId === user?.id) { state = await accountLock(user.id, () => loadAccount(user.id)); render(); }
});
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; $('install-button').hidden = false; });
$('install-button').addEventListener('click', async () => { if (!installPrompt) return; await installPrompt.prompt(); installPrompt = null; $('install-button').hidden = true; });
backend.client.auth.onAuthStateChange((event, session) => {
  setTimeout(() => {
    if (signingOut) return;
    if (session?.user) void activate(session.user);
    else if (event === 'SIGNED_OUT') showLogin();
  }, 0);
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
try {
  if (!navigator.onLine) {
    const hint = JSON.parse(localStorage.getItem(hintKey) || 'null');
    if (hint?.id) await activate(hint);
  }
  const { data } = await backend.client.auth.getSession(); if (data.session?.user) await activate(data.session.user);
} catch { if (!user) $('login-error').textContent = 'Bağlantıyı kontrol edip yeniden giriş yap.'; }
