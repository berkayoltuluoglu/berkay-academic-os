export const TIMEZONE = 'Europe/Istanbul';
export const keyOf = row => `${row.entity_kind}:${row.entity_id}`;
export const emptyState = () => ({ records: {}, pending: [], cursor: 0, syncedAt: null });
export const copy = value => structuredClone(value);

export function today(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE,
    year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).map(p => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
export function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}
export function parseActivity(input) {
  const value = input.trim();
  const range = /^(\d{1,2})[:.](\d{2})\s*(?:[–—-]|ile)\s*(\d{1,2})[:.](\d{2})\s*(.*)$/u.exec(value);
  let title, start = '', end = '', minutes;
  if (range) {
    const [sh, sm, eh, em] = range.slice(1, 5).map(Number);
    if (sh > 23 || eh > 23 || sm > 59 || em > 59) throw new Error('Geçersiz saat aralığı.');
    minutes = (eh * 60 + em) - (sh * 60 + sm);
    if (minutes <= 0) throw new Error('Bitiş aynı gün içinde ve başlangıçtan sonra olmalı.');
    start = `${String(sh).padStart(2, '0')}:${range[2]}`;
    end = `${String(eh).padStart(2, '0')}:${range[4]}`;
    title = range[5].trim();
  } else {
    const duration = /^(?:(\d+(?:[.,]\d+)?)\s*(?:saat|sa|s)\.?(?=\s|\d|$))?\s*(?:(\d+)\s*(?:dakika|dk|d)\.?(?=\s|$))?\s*(.*)$/iu.exec(value);
    if (!duration || (!duration[1] && !duration[2])) throw new Error('Süre eksik veya geçersiz. Örnek: 30 dk devre analizi.');
    minutes = Number((duration[1] || '0').replace(',', '.')) * 60 + Number(duration[2] || 0);
    if (Math.abs(minutes - Math.round(minutes)) > 1e-9 || minutes < 1 || minutes > 960)
      throw new Error('Süre 1–960 tam dakika olmalı.');
    minutes = Math.round(minutes); title = duration[3].trim();
  }
  if (!title || title.length > 1000) throw new Error('Çalışma adı 1–1000 karakter olmalı.');
  return { title, start, end, minutes };
}
export function uuid() {
  if (globalThis.crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
export function mergeRows(state, rows) {
  for (const row of rows) {
    if (!['task', 'task_list', 'activity', 'expense', 'bank', 'card_debt'].includes(row.entity_kind) || !row.entity_id
        || !Number.isSafeInteger(row.row_version) || row.row_version < 1
        || !Number.isSafeInteger(row.change_seq) || row.change_seq < 1)
      throw new Error('Sunucudan geçersiz bir kayıt geldi. Eşitleme durduruldu.');
    const previous = state.records[keyOf(row)];
    if (!previous || row.row_version > previous.row_version) state.records[keyOf(row)] = copy(row);
  }
}
export function visibleRows(state) {
  const result = copy(state.records);
  for (const op of state.pending) result[`${op.p_entity_kind}:${op.p_entity_id}`] = {
    entity_kind: op.p_entity_kind, entity_id: op.p_entity_id, payload: copy(op.p_payload),
    row_version: op.p_expected_version + 1, is_deleted: op.p_is_deleted, local: true,
  };
  return Object.values(result).filter(r => !r.is_deleted);
}
export function enqueue(state, kind, id, payload, deleted = false, operationId = uuid()) {
  const key = `${kind}:${id}`;
  if (state.pending.some(op => `${op.p_entity_kind}:${op.p_entity_id}` === key && op.status !== 'queued'))
    throw new Error('Bu kayıtta eşitleme sorunu var.');
  const row = visibleRows(state).find(r => keyOf(r) === key) || state.records[key];
  const op = { p_entity_kind: kind, p_entity_id: id, p_payload: deleted ? {} : copy(payload),
    p_expected_version: row?.row_version || 0, p_operation_id: operationId, p_is_deleted: deleted,
    status: 'queued' };
  state.pending.push(op); return op;
}
export function resolveConflict(state, key, choice, operationId = uuid()) {
  const related = state.pending.filter(op => `${op.p_entity_kind}:${op.p_entity_id}` === key);
  if (!related.some(op => op.status === 'conflict')) throw new Error('Çakışma artık bulunamadı.');
  const desired = related.at(-1);
  state.pending = state.pending.filter(op => `${op.p_entity_kind}:${op.p_entity_id}` !== key);
  if (choice === 'local') {
    const remote = state.records[key];
    if (desired.p_is_deleted && !remote) return;
    state.pending.push({ ...desired, p_expected_version: remote?.row_version || 0,
      p_operation_id: operationId, status: 'queued', error: undefined });
  }
}
export function minutesLabel(minutes) {
  return minutes >= 60 ? `${Math.floor(minutes / 60)} sa${minutes % 60 ? ` ${minutes % 60} dk` : ''}` : `${minutes} dk`;
}

function needsDetails(op) {
  const p=op.p_payload;
  return (op.p_entity_kind==='card_debt' && p.dueDate) ||
    (op.p_entity_kind==='expense' && (p.category || ['Worldcard','Bankkart Combo'].includes(p.bank)));
}

export function readyToSend(state, op) {
  if (state.detailsReady===false && needsDetails(op)) return false;
  if (op.p_entity_kind === 'card_debt') return !!state.cardsReady;
  return !['expense','bank'].includes(op.p_entity_kind) || state.financeReady;
}

// A pass holds the per-account browser lock. The store is reloaded under that
// lock so another tab cannot overwrite a queued change or its cursor.
export async function syncPass(state, api, persist) {
  let transportError = null;
  if (api.detailsAvailable && !state.detailsReady && state.pending.some(needsDetails)) {
    state.detailsReady = await api.detailsAvailable();
    if (state.detailsReady) {
      for (const op of state.pending) if (op.status==='error' && needsDetails(op)) {
        op.status='queued'; delete op.error;
      }
    }
    await persist(state);
  }
  for (const op of [...state.pending]) {
    if (op.status !== 'queued') continue;
    if (!readyToSend(state,op)) continue;
    const key = `${op.p_entity_kind}:${op.p_entity_id}`;
    if (state.pending.some(other => other !== op && `${other.p_entity_kind}:${other.p_entity_id}` === key
        && (other.status !== 'queued' || (!readyToSend(state,other) && other.p_expected_version<op.p_expected_version)))) continue;
    try {
      const row = await api.apply(op);
      mergeRows(state, [row]);
      state.pending = state.pending.filter(p => p.p_operation_id !== op.p_operation_id);
      await persist(state);
    } catch (error) {
      if (error.code === '40001') {
        // A failed request remains queued until the current version can be read.
        // If that read fails, the same idempotency key is retried next time.
        try {
          const remote = await api.get(op.p_entity_kind, op.p_entity_id);
          if (remote) mergeRows(state, [remote]);
          for (const item of state.pending) if (`${item.p_entity_kind}:${item.p_entity_id}` === key) {
            item.status = 'conflict'; item.error = 'Bu kayıt başka bir cihazda değişti.';
          }
          await persist(state);
        } catch (readError) { transportError = readError; break; }
      } else if (/^(22|23|42)/.test(error.code || '')) {
        for (const item of state.pending) if (`${item.p_entity_kind}:${item.p_entity_id}` === key) {
          item.status = 'error'; item.error = 'Kayıt sunucu tarafından kabul edilmedi.';
        }
        await persist(state);
      } else { transportError = error; break; }
    }
  }
  if (!transportError) {
    for (let page = 0; page < 100; page++) {
      const rows = await api.pull(state.cursor);
      if (!rows.length) break;
      mergeRows(state, rows);
      const cursor = Math.max(...rows.map(row => row.change_seq));
      if (cursor <= state.cursor) throw new Error('Eşitleme sırası ilerlemedi.');
      state.cursor = cursor; await persist(state);
      if (rows.length < 200) break;
    }
    if (api.pullFinance) {
      try {
        let feed = api.pullCards || api.pullFinance;
        for (let page = 0; page < 100; page++) {
          let rows;
          try {
            rows = await feed(state.financeCursor || 0);
            state.cardsReady = feed === api.pullCards;
          } catch (error) {
            if (feed !== api.pullCards || !['PGRST205','42P01'].includes(error.code)) throw error;
            state.cardsReady = false;
            feed = api.pullFinance;
            rows = await feed(state.financeCursor || 0);
          }
          state.financeReady = true;
          if (!rows.length) break;
          mergeRows(state, rows);
          const next = Math.max(...rows.map(row => row.change_seq));
          if (next <= (state.financeCursor || 0)) throw new Error('Finans sırası ilerlemedi.');
          state.financeCursor = next;
          await persist(state);
          if (rows.length < 200) break;
        }
      } catch (error) {
        if (!['PGRST205','42P01'].includes(error.code)) throw error;
        state.financeReady = false;
      }
    }
    state.syncedAt = new Date().toISOString(); await persist(state);
  }
  return transportError;
}
