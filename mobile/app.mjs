import { reminderUI } from './reminders.mjs';
import { financeUI, describeRecord } from './finance.mjs';
import { config } from './config.js';
import { createBackend } from './api.mjs';
import { copy, emptyState, enqueue, keyOf, mergeRows, minutesLabel, parseActivity, resolveConflict,
  readyToSend, syncPass, today, uuid, validDate, visibleRows } from './core.mjs';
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
function iconButton(icon, label, action, className = 'icon-button') {
  const control = button('', label, action, className);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  svg.setAttribute('class', 'icon'); svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', '#i-' + icon);
  svg.append(use); control.append(svg); control.title = label;
  return control;
}
function formatDay(date, options = {}) {
  return new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', ...options })
    .format(new Date(date + 'T12:00:00'));
}
function updateTaskDate() {
  const value = $('task-date').value;
  $('task-day').textContent = value ? formatDay(value, value.slice(0, 4) === today().slice(0, 4) ? {} : { year: 'numeric' }) : 'Tarih';
  $('clear-date').hidden = !value;
}
function updateListLabel() {
  $('selected-list').textContent = $('task-list').selectedOptions[0]?.textContent || 'Genel';
}
function showError(error) { toast(error?.message || 'İşlem tamamlanamadı.'); }
function toast(message) {
  clearTimeout(toastTimer); $('toast').textContent = message; $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2800);
}
async function stored(work) {
  const account = user; if (!account) throw new Error('Oturum açık değil.');
  return accountLock(account.id, async () => {
    if (user?.id !== account.id) throw new Error('Oturum değişti.');
    const fresh = await loadAccount(account.id), result = await work(fresh);
    await saveAccount(account.id, fresh); state = fresh; render();
    channel?.postMessage({ userId: account.id }); return result;
  });
}
function change(kind, id, payload, deleted = false) {
  return stored(fresh => enqueue(fresh, kind, id, payload, deleted)).then(() => {
    if (kind === 'task' && !deleted && tab === 'today' && payload.date > today())
      toast('Tüm işlere eklendi.');
    void synchronize();
  });
}
async function activate(account) {
  if (!account || user?.id === account.id) return;
  window.AcademicSms?.session(account.id);
  const token = ++generation; user = account; state = emptyState(); lastError = '';
  localStorage.setItem(hintKey, JSON.stringify({ id: account.id, email: account.email }));
  $('login-screen').hidden = true; $('workspace').hidden = false;
  $('bottom-nav').hidden = false; $('account-button').hidden = false;
  $('sync-button').hidden = false;
  const name = account.user_metadata?.full_name;
  $('account-name').textContent = typeof name === 'string' && name.trim() ? name.trim() : 'Hesap';
  $('account-email').textContent = account.email || '';
  $('profile-avatar').textContent = $('account-button').textContent =
    (account.email || 'AO').slice(0, 2).toLocaleUpperCase('tr');
  try { const loaded = await loadAccount(account.id); if (generation !== token) return; state = loaded; render(); void synchronize(); }
  catch (error) { showError(error); }
}
function showLogin() {
  window.AcademicSms?.session(''); reminders.clear();
  generation++; user = null; state = emptyState(); syncing = false;
  $('login-screen').hidden = false; $('workspace').hidden = true;
  $('bottom-nav').hidden = true; $('account-button').hidden = true;
  $('sync-button').hidden = true;
  tab = 'today';
  resetFinance(); $('task-schedule').close();
  $('list-dialog').close();
  $('toast').hidden = true;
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
        disk.detailsReady = current.detailsReady;
        disk.cardsReady = current.cardsReady;
        disk.financeReady = current.financeReady;
        disk.financeCursor = Math.max(disk.financeCursor || 0, current.financeCursor || 0);
        disk.cursor = Math.max(disk.cursor, current.cursor); disk.syncedAt = current.syncedAt || disk.syncedAt;
        await saveAccount(account.id, disk); checkpoint = copy(current);
        state = disk; render(); channel?.postMessage({ userId: account.id });
      });
      const error = await syncPass(snapshot, backend.api, persist);
      if (error) lastError = 'Bağlantı kurulamadı.';
    } catch (error) { lastError = error.code === 'PGRST301' || error.status === 401
      ? 'Oturum süresi doldu.' : 'Eşitlenemedi.'; }
    finally { if (generation === token) {
      syncing = false; render();
      const sendable = state.pending.some(op => op.status === 'queued' && readyToSend(state,op) && !state.pending.some(other =>
        `${other.p_entity_kind}:${other.p_entity_id}` === `${op.p_entity_kind}:${op.p_entity_id}` && (other.status !== 'queued' || (!readyToSend(state,other) && other.p_expected_version<op.p_expected_version))));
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
    ? `Çevrimdışı${count ? ` · ${count} değişiklik cihazda` : ''}`
    : lastError || (count ? `${count} değişiklik bekliyor` : state.syncedAt ? 'Tüm değişiklikler eşitlendi' : 'Henüz eşitlenmedi');
  $('sync-button').disabled = $('profile-sync-button').disabled = syncing || signingOut || !navigator.onLine;
  $('sync-button').title = $('sync-status').textContent;
  $('sync-status').classList.toggle('sr-only', tab === 'profile' || (navigator.onLine && (syncing || !count) && !lastError));
  $('profile-status').textContent = $('sync-status').textContent;
  $('logout-button').disabled = syncing || signingOut;
}
function renderConflicts() {
  const container = $('conflicts'); container.replaceChildren(); const shown = new Set();
  for (const op of state.pending.filter(p => p.status !== 'queued')) {
    const key = `${op.p_entity_kind}:${op.p_entity_id}`; if (shown.has(key)) continue; shown.add(key);
    const card = node('div', 'conflict-card');
    card.append(node('strong', '', op.status === 'conflict' ? 'Bu kayıt iki cihazda değişmiş.' : 'Bir kayıt gönderilemedi.'));
    const last = state.pending.filter(p => `${p.p_entity_kind}:${p.p_entity_id}` === key).at(-1);
    card.append(node('p', '', `Cihazdaki: ${last.p_is_deleted ? 'Silinmiş' : describeRecord(last.p_payload, last.p_entity_id)}`));
    if (op.status === 'conflict') {
      const remote = state.records[key];
      card.append(node('p', 'small', `Sunucudaki: ${!remote || remote.is_deleted ? 'Silinmiş' : describeRecord(remote.payload, remote.entity_id)}`));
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
  reminders.render(rows);
  $('date-label').textContent = formatDay(currentDay, { month: 'long', weekday: 'long' });
  $('page-title').textContent = { today: 'Bugün', tasks: 'Tüm işler', journal: 'Günlük', finance: 'Finans', profile: 'Profil' }[tab];
  const profile = tab === 'profile';
  $('account-button').hidden = $('sync-button').hidden = profile;
  $('date-label').hidden = $('open-count').hidden = $('tasks-section').hidden = tab === 'journal' || profile || tab === 'finance';
  $('journal-picker').hidden = $('journal-summary').hidden = tab !== 'journal';
  $('journal-section').hidden = tab !== 'journal';
  $('profile-section').hidden = !profile;
  $('finance-section').hidden = tab !== 'finance';
  document.querySelectorAll('[data-tab]').forEach(button => {
    button.classList.toggle('active', button.dataset.tab === tab);
    if (button.dataset.tab === tab) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
  });
  if (tab === 'finance') { renderFinance(rows); return; }
  if (profile) {
    $('profile-done').textContent = tasks.filter(r => r.payload.status === 'Tamamlandı').length;
    $('profile-time').textContent = totalDuration(rows.filter(r => r.entity_kind === 'activity'));
    return;
  }
  const selectedList = $('task-list').value || 'genel';
  const defaultList = rows.find(r => r.entity_kind === 'task_list' && r.entity_id === 'genel')
    || { entity_id: 'genel', payload: { name: 'Genel' } };
  const lists = [defaultList, ...rows.filter(r => r.entity_kind === 'task_list' && r.entity_id !== 'genel')];
  $('task-list').replaceChildren(...lists.map(list => {
    const option = node('option', '', list.payload.name); option.value = list.entity_id; return option;
  }));
  if (lists.some(list => list.entity_id === selectedList)) $('task-list').value = selectedList;
  updateListLabel();
  let open = tasks.filter(r => r.payload.status !== 'Tamamlandı');
  const due = r => r.payload.date || '9999-99-99';
  open.sort((a, b) => due(a).localeCompare(due(b)) || a.payload.title.localeCompare(b.payload.title, 'tr'));
  if (tab === 'today') open = open.filter(r => !r.payload.date || r.payload.date <= currentDay);
  $('open-count').textContent = open.length ? `${open.length} açık görev` : 'Açık görev yok';
  const names = new Map(lists.map(list => [list.entity_id, list.payload.name]));
  const card = row => taskCard(row, names.get(row.payload.listId || 'genel'), currentDay);
  $('task-list-items').replaceChildren(...open.map(card));
  const done = tasks.filter(r => r.payload.status === 'Tamamlandı');
  $('done-count').textContent = done.length; $('done-items').replaceChildren(...done.map(card));
  $('completed-tasks').hidden = !done.length;
  $('journal-date').max = currentDay;
  if (!$('journal-date').value) $('journal-date').value = currentDay;
  const selectedDay = $('journal-date').value;
  $('journal-day').textContent = formatDay(selectedDay, { year: 'numeric' });
  const activities = rows.filter(r => r.entity_kind === 'activity' && r.payload.date === selectedDay);
  activities.sort((a, b) => (a.payload.start || '99:99').localeCompare(b.payload.start || '99:99'));
  $('journal-total').textContent = totalDuration(activities);
  $('activity-items').replaceChildren(...activities.map(activityCard));
  $('activity-link').hidden = !linkedTask;
  if (linkedTask) {
    const task = tasks.find(r => r.entity_id === linkedTask);
    $('activity-link').replaceChildren(node('span', '', `Bağlı iş: ${task?.payload.title || 'Görev'}`),
      iconButton('close', 'Görev bağlantısını kaldır', () => { linkedTask = ''; render(); }));
  }
}
function totalDuration(activities) {
  return minutesLabel(activities.reduce((sum, r) => sum + (Number(r.payload.minutes) || 0), 0));
}
function editSchedule(row) {
  const dialog=$('task-schedule');
  $('schedule-title').textContent=row.payload.title;
  $('schedule-day').value=row.payload.date || '';
  $('schedule-time').value=row.payload.dueTime?.slice(0,5) || '';
  $('schedule-error').textContent='';
  $('schedule-close').onclick=()=>dialog.close();
  $('schedule-form').onsubmit=async event=>{
    event.preventDefault();
    const date=$('schedule-day').value||null, dueTime=$('schedule-time').value||null;
    try {
      if (dueTime && !date) throw Error('Saat için önce tarih seç.');
      await stored(fresh=>{
        const latest=visibleRows(fresh).find(r=>keyOf(r)===keyOf(row));
        if (!latest || latest.payload.date!==row.payload.date || latest.payload.dueTime!==row.payload.dueTime)
          throw Error('Görev değişti. Yeniden aç.');
        enqueue(fresh,'task',row.entity_id,{...latest.payload,date,dueTime});
      });
      dialog.close(); void synchronize();
    } catch(error) { $('schedule-error').textContent=error.message; }
  };
  dialog.showModal();
}

function taskCard(row, listName, currentDay) {
  const done = row.payload.status === 'Tamamlandı', card = node('article', `task-card${done ? ' done' : ''}`);
  const toggle = iconButton('check', `${row.payload.title}: ${done ? 'yeniden aç' : 'tamamla'}`, async () => {
    await stored(fresh => {
      const latest = visibleRows(fresh).find(r => keyOf(r) === keyOf(row));
      if (!latest) throw new Error('Kayıt değişti.');
      enqueue(fresh, 'task', row.entity_id, { ...latest.payload, status: latest.payload.status === 'Tamamlandı' ? 'Bekliyor' : 'Tamamlandı' });
    }); void synchronize();
  }, 'check-button');
  toggle.setAttribute('aria-pressed', String(done));
  const content = node('div', 'task-content');
  card.dataset.taskId = row.entity_id;
  const heading=node('h3'); heading.setAttribute('aria-label',row.payload.title);
  heading.append(button(row.payload.title,row.payload.title+': tarih ve saat',()=>editSchedule(row),'task-schedule'));
  content.append(heading);
  const meta = node('div', 'task-meta');
  if (listName) meta.append(node('span', 'list-name', listName));
  if (row.payload.date) {
    const date = node('span', row.payload.date < currentDay && !done ? 'overdue' : '', row.payload.date === currentDay ? 'Bugün' :
      validDate(row.payload.date) ? formatDay(row.payload.date, row.payload.date.slice(0,4) === currentDay.slice(0,4) ? {} : { year: 'numeric' }) : 'Geçersiz tarih');
    meta.append(date);
  }
  if (row.payload.date && row.payload.dueTime) meta.append(node('span','',row.payload.dueTime.slice(0,5)));
  if (row.local) meta.append(node('span', '', 'Cihazda'));
  if (meta.childElementCount) content.append(meta);
  const actions = node('div', 'task-actions');
  if (!done) actions.append(iconButton('clock', `${row.payload.title}: süre kaydet`, () => {
    linkedTask = row.entity_id; tab = 'journal'; $('journal-date').value = today(); $('activity-input').value = row.payload.title; render();
    $('activity-input').focus(); $('activity-input').setSelectionRange(0, 0);
  }));
  actions.append(iconButton('trash', `${row.payload.title}: sil`, async () => {
    if (confirm('Bu görev silinsin mi?')) await change('task', row.entity_id, {}, true);
  }));
  card.append(toggle, content, actions); return card;
}
function activityCard(row) {
  const card = node('article', 'activity-card'), body = node('div', 'activity-content');
  body.append(node('h3', '', row.payload.title));
  if (row.payload.start) body.append(node('span', 'small muted', `${row.payload.start}–${row.payload.end}`));
  card.append(body, node('span', 'duration', minutesLabel(row.payload.minutes)), iconButton('trash', `${row.payload.title}: kaydı sil`, async () => {
    if (confirm('Bu çalışma kaydı silinsin mi?')) await change('activity', row.entity_id, {}, true);
  }, 'icon-button')); return card;
}

function showPassword(visible) {
  $('password').type = visible ? 'text' : 'password';
  $('show-password').setAttribute('aria-label', visible ? 'Şifreyi gizle' : 'Şifreyi göster');
  $('show-password').querySelector('use').setAttribute('href', visible ? '#i-hide' : '#i-eye');
}
$('show-password').addEventListener('click', () => showPassword($('password').type === 'password'));
$('login-form').addEventListener('submit', async event => {
  event.preventDefault(); $('login-button').disabled = true; $('login-error').textContent = '';
  try {
    const { data, error } = await backend.client.auth.signInWithPassword({ email: $('email').value.trim(), password: $('password').value });
    if (error) throw error; await activate(data.user);
  } catch (error) { $('login-error').textContent = error.code === 'email_not_confirmed'
    ? 'E-posta henüz doğrulanmadı.' : navigator.onLine ? 'Giriş yapılamadı.' : 'İlk giriş için internet gerekli.'; }
  finally { $('password').value = ''; showPassword(false); $('login-button').disabled = false; }
});
$('task-form').addEventListener('submit', async event => {
  event.preventDefault(); const title = $('task-title').value.trim(), date = $('task-date').value || null;
  if (!title || title.length > 1000 || (date && !validDate(date))) return;
  const submit = event.submitter; if (submit) submit.disabled = true;
  try { await change('task', uuid(), { title, date, description: '', status: 'Bekliyor', dueTime: null,
    priority: 'Normal', estimatedMinutes: 0, loggedMinutes: 0, subtasks: [], listId: $('task-list').value || 'genel' });
    $('task-title').value = ''; $('task-date').value = ''; updateTaskDate(); $('task-title').focus(); }
  catch (error) { showError(error); } finally { if (submit) submit.disabled = false; }
});
$('activity-form').addEventListener('submit', async event => {
  event.preventDefault(); $('activity-error').textContent = ''; const submit = event.submitter; if (submit) submit.disabled = true;
  try {
    const date = $('journal-date').value;
    if (!validDate(date) || date > today()) throw new Error('Geçersiz kayıt tarihi.');
    const parsed = parseActivity($('activity-input').value);
    await change('activity', uuid(), { ...parsed, date, taskId: linkedTask, focusId: '' });
    $('activity-input').value = ''; linkedTask = ''; render();
  } catch (error) { $('activity-error').textContent = error.message; }
  finally { if (submit) submit.disabled = false; }
});
$('list-form').addEventListener('submit', async event => {
  event.preventDefault(); const name = $('list-name').value.trim(); if (!name) return;
  if (visibleRows(state).some(r => r.entity_kind === 'task_list' && r.payload.name.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr')) || name.toLocaleLowerCase('tr') === 'genel') { $('list-error').textContent = 'Bu liste zaten var.'; return; }
  try { const id = uuid(); await change('task_list', id, { id, name }); $('task-list').value = id; updateListLabel(); $('list-dialog').close(); $('list-name').value = ''; }
  catch (error) { $('list-error').textContent = error.message; }
});
function navigate(nextTab) {
  $('toast').hidden = true; tab = nextTab; render(); window.scrollTo(0, 0);
}
document.querySelectorAll('[data-tab]').forEach(button => button.addEventListener('click', () => navigate(button.dataset.tab)));
$('task-date').addEventListener('input', updateTaskDate);
$('task-list').addEventListener('change', updateListLabel);
$('clear-date').addEventListener('click', () => { $('task-date').value = ''; updateTaskDate(); });
$('list-dialog').addEventListener('close', () => { $('list-error').textContent = ''; });
$('list-name').addEventListener('input', () => { $('list-error').textContent = ''; });
$('journal-date').addEventListener('change', render);
$('sync-button').addEventListener('click', async () => { await synchronize(); if (user) toast($('sync-status').textContent); });
$('profile-sync-button').addEventListener('click', synchronize);
$('new-list-button').addEventListener('click', () => { $('list-dialog').showModal(); $('list-name').focus(); });
$('close-list').addEventListener('click', () => $('list-dialog').close());
$('account-button').addEventListener('click', () => navigate('profile'));
$('logout-button').addEventListener('click', async () => {
  if (syncing || signingOut || !user) return;
  if (state.pending.length && !confirm(`${state.pending.length} eşitlenmemiş değişiklik silinecek. Çıkış yapılsın mı?`)) return;
  const accountId = user.id; signingOut = true; generation++; renderStatus();
  try {
    await accountLock(accountId, () => clearAccount(accountId));
    window.AcademicSms?.session(''); reminders.clear();
    localStorage.removeItem(hintKey); channel?.postMessage({ logout: accountId });
    // Clear this application's owned session keys even if the network is down.
    // A fresh page then has no in-memory SDK session left.
    await Promise.race([backend.client.auth.signOut({ scope: 'local' }),
      new Promise(resolve => setTimeout(resolve, 4000))]);
    localStorage.removeItem(config.authStorageKey); localStorage.removeItem(`${config.authStorageKey}-code-verifier`);
    location.reload();
  } catch (error) { signingOut = false; showError(error); }
});
window.addEventListener('smschange', () => { if (tab === 'finance') render(); });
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
const reminders=reminderUI({$,account:()=>user,navigate,toast});
const {render:renderFinance, reset:resetFinance, clearFilter} = financeUI({
  $, node, button, change, stored, synchronize, toast, account:() => user, current:() => state
});
$('finance-month').onchange = $('finance-filter').onclick = () => { clearFilter(); render(); };
backend.client.auth.onAuthStateChange((event, session) => {
  setTimeout(() => {
    if (signingOut) return;
    if (session?.user) void activate(session.user);
    else if (event === 'SIGNED_OUT') showLogin();
  }, 0);
});
if (!window.AcademicAndroid && 'serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
try {
  if (!navigator.onLine) {
    const hint = JSON.parse(localStorage.getItem(hintKey) || 'null');
    if (hint?.id) await activate(hint);
  }
  const { data } = await backend.client.auth.getSession(); if (data.session?.user) await activate(data.session.user);
} catch { if (!user) $('login-error').textContent = 'Oturum açılamadı.'; }
