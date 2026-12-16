import { emptyState, enqueue, resolveConflict, syncPass, visibleRows } from '../../mobile/core.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

// Optional isolated test dependency; this is not an application dependency.
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');

test('Academic OS Supabase migration and access rules', { timeout: 60000 }, async (t) => {
  const db = await PGlite.create();
  const userA = '11111111-1111-4111-8111-111111111111';
  const userB = '22222222-2222-4222-8222-222222222222';
  let created, edited, deleted;
  const operation = randomUUID();
  const payload = { id: 'legacy-task', title: 'Kontrol sistemleri çalış', status: 'Bekliyor' };
  const apply = (kind, id, value, version, operationId = randomUUID(), isDeleted = false) =>
    db.query('select public.aos_apply_change($1,$2,$3::jsonb,$4,$5::uuid,$6) as result',
      [kind, id, JSON.stringify(value), version, operationId, isDeleted]).then(r => r.rows[0].result);
  async function asRole(role, actor, fn) {
    assert.ok(['anon', 'authenticated'].includes(role));
    await db.exec(`set role ${role}`);
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [actor || '']);
    try { return await fn(); }
    finally { await db.exec("reset role; reset request.jwt.claim.sub;"); }
  }
  const rejectsCode = (fn, code) => assert.rejects(fn, error => error.code === code);
  try {
    // Supabase owns these objects. Tests emulate only the Auth contract in a
    // disposable database; they never contact the hosted project.
    await db.exec(`
      create role anon nologin; create role authenticated nologin;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema auth to anon, authenticated;
      insert into auth.users values ('${userA}'), ('${userB}');
    `);
    const migration = await readFile(new URL('../migrations/20261212090000_initial_sync.sql', import.meta.url), 'utf8');
    await db.exec(migration);
    await db.exec(await readFile(new URL('../migrations/20261216130000_mobile_finance.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../migrations/20261216160000_card_debts.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../migrations/20261216190000_finance_details.sql', import.meta.url), 'utf8'));
    await t.test('monthly debts isolate cards, months and users and allow explicit zero', async () => {
      const save = (id, payload, version=0) => db.query(
        "select public.aos_apply_card_debt('card_debt',$1,$2::jsonb,$3,$4,false) as r",
        [id,JSON.stringify(payload),version,randomUUID()]).then(r=>r.rows[0].r);
      await asRole('authenticated',userA,async () => {
        await save('world-2026-12',{debt:12500,dueDate:'2027-01-08'});
        await rejectsCode(()=>save('world-2026-11',{debt:0,dueDate:'bad'}),'22023');
        await save('combo-2026-12',{debt:0});
        await save('world-2027-01',{debt:670});
        await rejectsCode(()=>save('world-2026-12',{debt:0}),'40001');
        await rejectsCode(()=>save('combo-2026-13',{debt:100}),'22023');
        await rejectsCode(()=>save('combo-2026-11',{debt:100,balance:5}),'22023');
        await rejectsCode(()=>save('combo-2026-11',{debt:-1}),'22023');
        assert.equal((await save('world-2026-12',{debt:22},1)).row_version,2);
        assert.equal((await db.query('select * from public.aos_finance_feed')).rows.length,3);
      });
      await asRole('authenticated',userB,async () =>
        assert.equal((await db.query('select * from public.aos_finance_feed')).rows.length,0));
      await asRole('anon','',()=>rejectsCode(()=>db.query('select * from public.aos_finance_feed'),'42501'));
    });
    await t.test('finance is private, versioned, idempotent and excludes raw messages', async () => {
      const id = randomUUID();
      const expense = { title: 'Market', bank: 'Diğer', date: '2026-12-16', time: '14:00', cents: 2295 };
      const save = (body, op = randomUUID(), kind = 'expense', key = 'one') => db.query(
        'select public.aos_apply_finance($1,$2,$3::jsonb,0,$4,false) as r',
        [kind, key, JSON.stringify(body), op]).then(r => r.rows[0].r);
      await asRole('authenticated', userA, async () => {
        const first = await save(expense,id);
        assert.deepEqual(await save(expense,id),first);
        await rejectsCode(() => save(expense),'40001');
        await rejectsCode(() => save({...expense, sms:'raw'}),'22023');
        await save({...expense,bank:'Worldcard',category:'Market'},randomUUID(),'expense','two');
        await rejectsCode(()=>save({...expense,category:'unknown'}),'22023');
        await rejectsCode(() => save({...expense, cents:0.5}),'22023');
        assert.equal((await save({balance:-50,debt:0},randomUUID(),'bank','ziraat')).payload.balance,-50);
        await rejectsCode(() => db.query('delete from public.aos_finance'),'42501');
      });
      await asRole('authenticated',userB, async () =>
        assert.equal((await db.query('select * from public.aos_finance')).rows.length,0));
    });

    await t.test('migration installs and read-only verification SQL runs', async () => {
      const checks = await db.exec(await readFile(new URL('../verify.sql', import.meta.url), 'utf8'));
      assert.equal(checks[0].rows[0].aos_backend_version.schema_version, 1);
      assert.equal(checks[1].rows[0].rls_enabled, true);
      assert.deepEqual(checks[2].rows[0], { signed_in_can_read: true, anonymous_can_read: false,
        direct_insert_allowed: false, direct_update_allowed: false, direct_delete_allowed: false });
    });
    await t.test('anonymous callers can read the version but no records or mutation endpoint', async () => {
      await asRole('anon', '', async () => {
        assert.equal((await db.query('select public.aos_backend_version() as v')).rows[0].v.schema_version, 1);
        await rejectsCode(() => db.query('select * from public.aos_records'), '42501');
        await rejectsCode(() => apply('task', 'x', { title: 'x' }, 0), '42501');
      });
    });
    await t.test('authenticated role still requires a user identity', async () => {
      await asRole('authenticated', '', () => rejectsCode(() => apply('task', 'x', { title: 'x' }, 0), '42501'));
    });
    await t.test('new records retain Java IDs and server-assigned ownership/version', async () => {
      created = await asRole('authenticated', userA, () => apply('task', 'legacy-task', payload, 0, operation));
      assert.equal(created.entity_id, 'legacy-task'); assert.equal(created.user_id, userA);
      assert.equal(created.row_version, 1); assert.equal(created.is_deleted, false);
    });
    await t.test('retrying an operation does not write twice', async () => {
      const retry = await asRole('authenticated', userA, () => apply('task', 'legacy-task', payload, 0, operation));
      assert.deepEqual(retry, created);
      assert.equal((await db.query('select count(*)::int as n from public.aos_records')).rows[0].n, 1);
    });
    await t.test('operation IDs cannot be reused with different content', async () => {
      await asRole('authenticated', userA, () => rejectsCode(
        () => apply('task', 'legacy-task', { title: 'different' }, 0, operation), '22023'));
    });
    await t.test('a second user cannot read the first user records', async () => {
      const rows = await asRole('authenticated', userB, () => db.query('select * from public.aos_records'));
      assert.equal(rows.rows.length, 0);
    });
    await t.test('the same legacy ID can be used independently by different users', async () => {
      const other = await asRole('authenticated', userB, () => apply('task', 'legacy-task', { title: 'B task' }, 0));
      assert.equal(other.user_id, userB); assert.equal(other.row_version, 1);
      const rows = await asRole('authenticated', userA, () => db.query('select payload from public.aos_records'));
      assert.equal(rows.rows.length, 1); assert.deepEqual(rows.rows[0].payload, payload);
    });
    await t.test('payload fields cannot spoof the owner', async () => {
      const record = await asRole('authenticated', userB, () =>
        apply('task', 'spoof', { title: 'B record', user_id: userA }, 0));
      assert.equal(record.user_id, userB);
    });
    await t.test('clients cannot bypass RPC with direct writes', async () => {
      await asRole('authenticated', userA, async () => {
        await rejectsCode(() => db.query("update public.aos_records set payload = '{}'"), '42501');
        await rejectsCode(() => db.query('delete from public.aos_records'), '42501');
        await rejectsCode(() => db.query('insert into public.aos_records default values'), '42501');
        await rejectsCode(() => db.query('select * from aos_private.operation_receipts'), '42501');
        await rejectsCode(() => db.query("select nextval('aos_private.change_sequence')"), '42501');
      });
    });
    await t.test('edits increment server version and delta cursor', async () => {
      edited = await asRole('authenticated', userA, () =>
        apply('task', 'legacy-task', { ...payload, status: 'Tamamlandı' }, 1));
      assert.equal(edited.row_version, 2); assert.ok(edited.change_seq > created.change_seq);
    });
    await t.test('stale edits fail instead of overwriting newer content', async () => {
      await asRole('authenticated', userA, () => rejectsCode(() => apply('task', 'legacy-task', payload, 1), '40001'));
      assert.equal((await db.query('select payload from public.aos_records where user_id=$1 and entity_id=$2',
        [userA, 'legacy-task'])).rows[0].payload.status, 'Tamamlandı');
    });
    await t.test('retry receipts remain stable after a later edit', async () => {
      assert.deepEqual(await asRole('authenticated', userA,
        () => apply('task', 'legacy-task', payload, 0, operation)), created);
    });
    await t.test('deletion leaves an empty tombstone visible to delta readers', async () => {
      deleted = await asRole('authenticated', userA, () => apply('task', 'legacy-task', {}, 2, randomUUID(), true));
      assert.equal(deleted.row_version, 3); assert.equal(deleted.is_deleted, true);
      assert.deepEqual(deleted.payload, {});
      const delta = await asRole('authenticated', userA,
        () => db.query('select * from public.aos_records where change_seq > $1 order by change_seq', [edited.change_seq]));
      assert.equal(delta.rows.length, 1); assert.equal(delta.rows[0].is_deleted, true);
    });
    await t.test('stale offline writes cannot resurrect a deleted record', async () => {
      await asRole('authenticated', userA, () => rejectsCode(() => apply('task', 'legacy-task', payload, 2), '40001'));
    });
    await t.test('list and manual activity payloads are supported', async () => {
      await asRole('authenticated', userA, async () => {
        assert.equal((await apply('task_list', 'genel', { id: 'genel', name: 'Genel' }, 0)).entity_id, 'genel');
        assert.equal((await apply('activity', 'activity-1', { title: 'Kontrol çalıştım', minutes: 30,
          date: '2026-12-12', start: '', end: '', taskId: '', focusId: '' }, 0)).entity_kind, 'activity');
      });
    });
    await t.test('malformed, oversized and mismatched payloads are rejected', async () => {
      await asRole('authenticated', userA, async () => {
        for (const [kind, id, value, version] of [
          ['unknown', 'x', { title: 'x' }, 0], ['task', '../x', { title: 'x' }, 0],
          ['task', 'x', {}, 0], ['task', 'x', [], 0], ['task', 'x', null, 0],
          ['task', 'x', { title: 'x', id: 'different' }, 0],
          ['task', 'x', { title: 'x' }, -1], ['task_list', 'x', { name: '' }, 0],
          ['task', 'x', { title: 'x', content: 'a'.repeat(66000) }, 0],
        ]) await rejectsCode(() => apply(kind, id, value, version), '22023');
        await rejectsCode(() => apply('task', 'missing', {}, 0, randomUUID(), true), '22023');
        await rejectsCode(() => apply('task', 'missing', { title: 'x' }, 1), '40001');
      });
    });
    await t.test('two mobile caches reconcile imports, a stale debt edit and deletion through SQL', async () => {
      await asRole('authenticated',userB,async()=>{
        const rows = async (sql, params) => (await db.query(sql,params)).rows;
        const api = {
          pull:async()=>[],
          pullCards:cursor=>rows('select * from public.aos_finance_feed where change_seq>$1 order by change_seq',[cursor]),
          pullFinance:async()=>{throw Error('unexpected fallback');},
          detailsAvailable:async()=>(await rows('select public.aos_finance_details_ready() as ok',[]))[0].ok,
          get:async(k,id)=>(await rows('select * from public.aos_finance_feed where entity_kind=$1 and entity_id=$2',[k,id]))[0],
          apply:async o=>{
            const fn=o.p_entity_kind==='expense'?'aos_apply_finance':'aos_apply_card_debt';
            return (await rows('select public.'+fn+'($1,$2,$3::jsonb,$4,$5::uuid,$6) as r',
              [o.p_entity_kind,o.p_entity_id,JSON.stringify(o.p_payload),o.p_expected_version,o.p_operation_id,o.p_is_deleted]))[0].r;
          }
        };
        const a=emptyState(), b=emptyState(), sync=async state=>assert.equal(await syncPass(state,api,async()=>{}),null);
        await sync(a);
        enqueue(a,'expense','st-one',{bank:'Bankkart Combo',title:'Market',cents:4200,date:'2026-12-10',time:'15:00',category:'Market'});
        enqueue(a,'card_debt','world-2026-12',{debt:25000,dueDate:'2027-01-05'});
        await sync(a); await sync(b);
        assert.equal(visibleRows(b).length,2);
        enqueue(b,'card_debt','world-2026-12',{debt:20000});
        enqueue(a,'card_debt','world-2026-12',{debt:10000});
        await sync(a); await sync(b);
        assert.equal(b.pending[0].status,'conflict');
        resolveConflict(b,'card_debt:world-2026-12','remote');
        enqueue(b,'expense','st-one',{},true);
        await sync(b); await sync(a);
        assert.deepEqual(visibleRows(a).map(r=>r.payload.debt),[10000]);
        // PGlite returns Date for a SELECT and an ISO string for the JSONB RPC.
        const snapshot = state => visibleRows(state).map(row => ({
          ...row, updated_at: new Date(row.updated_at).toISOString()
        }));
        assert.deepEqual(snapshot(b),snapshot(a));
      });
    });
  } finally { await db.close(); }
});
