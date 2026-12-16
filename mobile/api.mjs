import { config } from './config.js';
const timed = request => request.abortSignal(AbortSignal.timeout(15000));
export function createBackend() {
  if (!globalThis.supabase?.createClient) throw new Error('Giriş bileşeni yüklenemedi.');
  const client = globalThis.supabase.createClient(config.url, config.publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: config.authStorageKey },
  });
  const unwrap = async request => {
    const { data, error } = await timed(request);
    if (error) throw error; return data;
  };
  const endpoint = kind => kind === 'card_debt' ? ['aos_card_debts','aos_apply_card_debt']
    : ['expense','bank'].includes(kind) ? ['aos_finance','aos_apply_finance'] : ['aos_records','aos_apply_change'];
  const pull = (table,cursor) => unwrap(client.from(table).select('*')
    .gt('change_seq', cursor).order('change_seq', { ascending: true }).limit(200));
  return {
    client,
    api: {
      detailsAvailable: async () => {
        try { return await unwrap(client.rpc('aos_finance_details_ready', {})); }
        catch (error) {
          if (['PGRST202','42883'].includes(error.code)) return false;
          throw error;
        }
      },
      apply: op => {
        const { status, error, ...args } = op;
        return unwrap(client.rpc(endpoint(op.p_entity_kind)[1], args));
      },
      get: async (kind, id) => {
        const rows = await unwrap(client.from(endpoint(kind)[0]).select('*')
          .eq('entity_kind', kind).eq('entity_id', id).limit(1));
        return rows[0] || null;
      },
      pullCards: cursor => pull('aos_finance_feed',cursor),
      pullFinance: cursor => pull('aos_finance',cursor),
      pull: cursor => pull('aos_records',cursor),
    },
  };
}
