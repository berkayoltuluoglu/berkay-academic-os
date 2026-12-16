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
  const finance = kind => ['expense','bank'].includes(kind);
  return {
    client,
    api: {
      apply: op => {
        const { status, error, ...args } = op;
        return unwrap(client.rpc(finance(op.p_entity_kind) ? 'aos_apply_finance' : 'aos_apply_change', args));
      },
      get: async (kind, id) => {
        const rows = await unwrap(client.from(finance(kind) ? 'aos_finance' : 'aos_records').select('*')
          .eq('entity_kind', kind).eq('entity_id', id).limit(1));
        return rows[0] || null;
      },
      pullFinance: cursor => unwrap(client.from('aos_finance').select('*')
        .gt('change_seq', cursor).order('change_seq', { ascending: true }).limit(200)),
      pull: cursor => unwrap(client.from('aos_records').select('*')
        .gt('change_seq', cursor).order('change_seq', { ascending: true }).limit(200)),
    },
  };
}
