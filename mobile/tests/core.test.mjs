import test from 'node:test';
import assert from 'node:assert/strict';
import { copy, emptyState, enqueue, mergeRows, parseActivity, resolveConflict,
  syncPass, today, validDate, visibleRows } from '../core.mjs';

const row = (id, version, seq, title = id, deleted = false) => ({ entity_kind: 'task', entity_id: id,
  row_version: version, change_seq: seq, payload: deleted ? {} : { title }, is_deleted: deleted });
test('Istanbul day is independent of device timezone', () => {
  assert.equal(today(new Date('2026-12-11T22:30:00Z')), '2026-12-12');
  assert.equal(today(new Date('2026-12-11T20:30:00Z')), '2026-12-11');
});
test('dates reject invalid calendar days', () => {
  assert.equal(validDate('2028-02-29'), true);
  for (const date of ['2026-02-29', '2026-02-30', '2026-13-01', '', '12/12/2026']) assert.equal(validDate(date), false);
});
test('activity grammar matches desktop duration and time-range examples', () => {
  assert.deepEqual(parseActivity('10:30–11:15 Sinyaller çalıştım'), { title: 'Sinyaller çalıştım', start: '10:30', end: '11:15', minutes: 45 });
  for (const text of ['1,5 saat kontrol', '1 sa 30 dk kontrol', '90 dakika kontrol']) assert.equal(parseActivity(text).minutes, 90);
  assert.equal(parseActivity('9.00 ile 9.45 kontrol').minutes, 45);
});
test('activity parser rejects impossible, fractional and unlabelled inputs', () => {
  for (const text of ['25:10–11:15 rapor', '10:60–11:15 rapor', '11:15–10:30 rapor', '10:30 rapor',
    '30 kontrol', '0 dk rapor', '30 dk', '17 sa rapor', '0,01 saat rapor', '', '1 dk ' + 'a'.repeat(1001)]) assert.throws(() => parseActivity(text), text);
});
test('offline edits to the same new record form a versioned chain', () => {
  const state = emptyState();
  enqueue(state, 'task', 'a', { title: 'İlk' }, false, 'op1');
  enqueue(state, 'task', 'a', { title: 'Son' }, false, 'op2');
  assert.deepEqual(state.pending.map(op => op.p_expected_version), [0, 1]);
  assert.equal(visibleRows(state)[0].payload.title, 'Son');
  assert.equal(copy(state).pending[0].p_operation_id, 'op1');
});
test('older retry receipts cannot overwrite newer remote rows', () => {
  const state = emptyState(); mergeRows(state, [row('a', 2, 5, 'Yeni')]); mergeRows(state, [row('a', 1, 1, 'Eski')]);
  assert.equal(state.records['task:a'].payload.title, 'Yeni');
});
test('unacknowledged network writes preserve their operation ID', async () => {
  const state = emptyState(); enqueue(state, 'task', 'a', { title: 'A' }, false, 'stable-id');
  const error = await syncPass(state, { apply: async () => { throw new Error('network'); } }, async () => {});
  assert.ok(error); assert.equal(state.pending[0].p_operation_id, 'stable-id'); assert.equal(state.cursor, 0);
});
test('a lost response can be retried without duplicate writes', async () => {
  const state = emptyState(); enqueue(state, 'task', 'a', { title: 'A' }, false, 'stable-id');
  let writes = 0, first = true; const receipts = new Map();
  const api = { apply: async op => {
    if (!receipts.has(op.p_operation_id)) { receipts.set(op.p_operation_id, row('a', 1, 1)); writes++; }
    if (first) { first = false; throw new Error('lost response'); } return receipts.get(op.p_operation_id);
  }, pull: async cursor => cursor ? [] : [row('a', 1, 1)] };
  await syncPass(state, api, async () => {}); await syncPass(state, api, async () => {});
  assert.equal(writes, 1); assert.equal(state.pending.length, 0); assert.equal(state.cursor, 1);
});
test('acknowledging a push does not skip unrelated remote changes', async () => {
  const state = emptyState(); enqueue(state, 'task', 'a', { title: 'A' }, false, 'op'); let pulledAt;
  await syncPass(state, { apply: async () => row('a', 1, 20), pull: async cursor => {
    pulledAt = cursor; return cursor ? [] : [row('b', 1, 5), row('a', 1, 20)];
  } }, async () => {});
  assert.equal(pulledAt, 0); assert.ok(state.records['task:b']); assert.equal(state.cursor, 20);
});
test('a conflict blocks related edits and offers an explicit rebase', async () => {
  const state = emptyState(); mergeRows(state, [row('a', 1, 1)]);
  enqueue(state, 'task', 'a', { title: 'Local' }, false, 'one');
  enqueue(state, 'task', 'a', { title: 'Latest local' }, false, 'two'); let attempts = 0;
  await syncPass(state, { apply: async () => { attempts++; throw { code: '40001' }; }, get: async () => row('a', 2, 2, 'Remote'), pull: async () => [] }, async () => {});
  assert.equal(attempts, 1); assert.ok(state.pending.every(op => op.status === 'conflict'));
  assert.throws(() => enqueue(state, 'task', 'a', { title: 'x' }));
  resolveConflict(state, 'task:a', 'local', 'new-op');
  assert.equal(state.pending.length, 1); assert.equal(state.pending[0].p_expected_version, 2);
  assert.equal(state.pending[0].p_operation_id, 'new-op'); assert.equal(state.pending[0].p_payload.title, 'Latest local');
});
test('choosing remote keeps deletion instead of resurrecting it', () => {
  const state = emptyState(); mergeRows(state, [row('a', 2, 2, '', true)]);
  state.pending = [{ p_entity_kind: 'task', p_entity_id: 'a', p_payload: { title: 'Old' }, p_expected_version: 1, p_operation_id: 'old', status: 'conflict' }];
  resolveConflict(state, 'task:a', 'remote'); assert.equal(visibleRows(state).length, 0); assert.equal(state.pending.length, 0);
});
test('a failed conflict read preserves a retryable operation', async () => {
  const state = emptyState(); enqueue(state, 'task', 'a', { title: 'A' }, false, 'same');
  const error = await syncPass(state, { apply: async () => { throw { code: '40001' }; }, get: async () => { throw new Error('offline'); } }, async () => {});
  assert.ok(error); assert.equal(state.pending[0].status, 'queued'); assert.equal(state.pending[0].p_operation_id, 'same');
});
test('failed local persistence does not advance the saved delta cursor', async () => {
  const state = emptyState(); let disk = copy(state);
  await assert.rejects(() => syncPass(state, { pull: async () => [row('a', 1, 5)] }, async () => { throw new Error('disk full'); }));
  assert.equal(disk.cursor, 0); assert.deepEqual(disk.records, {});
});
test('malformed server sequence values stop sync instead of losing precision', () => {
  assert.throws(() => mergeRows(emptyState(), [row('a', 1, Number.MAX_SAFE_INTEGER + 1)]));
});

import { cents, parseSms } from '../finance.mjs';
test('finance only extracts approved fields and uses integer kuruş', () => {
  const body = "0000 ile biten TLCard kartiniz ile 30.11.2026 23:58 tarihinde ORNEK MARKET firmasindan 1.234,50 TL islem yapilmistir. Harcamaniza ait dijital slibinize World Mobil, Yapi Kredi Mobil veya Internet Subesi'nden ulasabilirsiniz. B001";
  assert.deepEqual(parseSms(body), {title:'ORNEK MARKET',bank:'Yapı Kredi',date:'2026-11-30',time:'23:58',cents:123450});
  assert.throws(() => parseSms(body.replace('30.11','31.11')));
  assert.throws(() => parseSms('Kredi kartinizin donem borcu 500,00TL'));
  assert.equal(cents('0,01'),1);
  assert.equal(cents('-10,25',true),-1025);
  assert.throws(() => cents('12.34'));
});
test('unavailable finance table keeps expenses queued without blocking task sync', async () => {
  const s = emptyState();
  enqueue(s, 'expense','market',{cents:123},false,'first');
  enqueue(s, 'task','task1',{title:'x'},false,'second');
  const api = {apply:async op => {
    assert.equal(op.p_entity_kind,'task');
    return row('task1',1,1);
  }, pull:async()=>[], pullFinance:async()=>{throw {code:'PGRST205'};}};
  await syncPass(s,api,async()=>{});
  assert.equal(s.financeReady,false);
  assert.deepEqual(s.pending.map(p=>p.p_operation_id),['first']);
  api.pullFinance = async()=>[];
  await syncPass(s,api,async()=>{});
  assert.equal(s.financeReady,true);
  api.apply = async op => ({...row('market',1,2),entity_kind:'expense',payload:op.p_payload});
  await syncPass(s,api,async()=>{});
  assert.equal(s.pending.length,0);
  assert.equal(s.records['expense:market'].payload.cents,123);
});

test('old finance schema still syncs expenses until debt migration is available',async () => {
  const s = emptyState();
  s.financeReady = true;
  enqueue(s,'card_debt','world-2026-12',{debt:0},false,'debt');
  enqueue(s,'expense','x',{cents:50},false,'purchase');
  const api = {pull:async()=>[],pullFinance:async()=>[],pullCards:async()=>{throw {code:'PGRST205'};},
    apply:async op=>({...row(op.p_entity_id,1,1),entity_kind:op.p_entity_kind,payload:op.p_payload})};
  await syncPass(s,api,async()=>{});
  assert.equal(s.cardsReady,false);
  assert.deepEqual(s.pending.map(op=>op.p_operation_id),['debt']);
  api.pullCards = async()=>[];
  await syncPass(s,api,async()=>{});
  await syncPass(s,api,async()=>{});
  assert.equal(s.pending.length,0);
  assert.equal(s.records['card_debt:world-2026-12'].payload.debt,0);
});

import { preview } from '../statements.mjs';
test('preview separates incoming amounts, repeated imports and possible SMS matches', async()=>{
  const state=emptyState();
  const csv='Tarih;Açıklama;Tutar;Referans\n01.12.2026;"Market; A";-1.200,50;A1\n02.12.2026;İade;50,00;R1\n01.12.2026;Başka;-1.200,50;A1';
  const first=await preview(csv,'Worldcard',true,cents,state);
  assert.equal(first.skipped,1);
  assert.equal(first.entries[0].p.cents,120050);
  assert.equal(first.entries[1].duplicate,true);
  enqueue(state,'expense',first.entries[0].id,first.entries[0].p);
  assert.ok((await preview(csv,'Worldcard',true,cents,state)).entries[0].duplicate);
  const tsv='Tarih\tFirma\tBorç\tAlacak\n2026-12-01\tMarket\t1200,50\t0';
  assert.ok((await preview(tsv,'Worldcard',false,cents,state)).entries[0].similar);
  assert.ok(!(await preview(tsv,'Bankkart Combo',false,cents,state)).entries[0].similar);
  await assert.rejects(()=>preview(tsv.replace('12-01','02-31'),'Worldcard',false,cents,state));
});

import { analyze } from '../finance.mjs';
test('charts keep months and cards separate and aggregate merchant names',()=>{
  const x={title:'Market',date:'2026-01-03',bank:'Worldcard',cents:51,category:'Market'};
  const totals=analyze([x,{...x,title:' MARKET '},{...x,bank:'Diğer'},{...x,date:'2025-12-30'}],'2026-01','Worldcard');
  assert.deepEqual(totals.months.slice(-2),[['2025-12',51],['2026-01',102]]);
  assert.deepEqual(totals.groups,[['Market',102]]);
  assert.deepEqual(totals.firms,[['MARKET',102]]);
});

import { scheduleFor } from '../reminders.mjs';
test('a paid, deleted or rescheduled card leaves no stale reminder',()=>{
  const debt={entity_kind:'card_debt',entity_id:'world-2026-12',payload:{debt:500,dueDate:'2027-01-03'}};
  const settings={debt:true,time:'08:15'};
  assert.equal(scheduleFor([debt],settings)[0].when,'2027-01-03T08:15');
  debt.payload.dueDate='2027-01-06';
  assert.equal(scheduleFor([debt],settings)[0].when,'2027-01-06T08:15');
  debt.payload.debt=0;
  assert.deepEqual(scheduleFor([debt],settings),[]);
  assert.deepEqual(scheduleFor([],settings),[]);
});

test('task alerts follow due time, completion, postponement and quiet hours',()=>{
  const task={entity_kind:'task',entity_id:'x',payload:{title:'Oku',date:'2026-12-25',dueTime:'12:00'}};
  const opts={time:'09:00',task:true,daily:true,quiet:true,start:'22:00',end:'08:00'};
  const entries=scheduleFor([task],opts);
  assert.equal(entries[1].when,'2026-12-25T12:00');
  assert.equal(entries[1].quietEnd,'08:00');
  task.payload.date='2026-12-26'; task.payload.dueTime=null;
  assert.equal(scheduleFor([task],opts)[1].when,'2026-12-26T09:00');
  task.payload.status='Tamamlandı';
  assert.deepEqual(scheduleFor([task],opts).map(x=>x.id),['daily']);
});

test('a missing finance update cannot let later operations overtake a queued import',async()=>{
  const s=emptyState(), sent=[];
  s.financeReady=true;
  const api={detailsAvailable:async()=>false,pull:async()=>[],apply:async op=>{
    sent.push(op.p_operation_id);
    return {...row(op.p_entity_id,op.p_expected_version+1,sent.length),entity_kind:op.p_entity_kind,payload:op.p_payload};
  }};
  enqueue(s,'expense','one',{bank:'Worldcard'},false,'import');
  enqueue(s,'expense','one',{},true,'delete');
  enqueue(s,'task','two',{title:'Test'},false,'task');
  await syncPass(s,api,async()=>{});
  assert.deepEqual(sent,['task']);
  api.detailsAvailable=async()=>true;
  await syncPass(s,api,async()=>{});
  assert.deepEqual(sent,['task','import','delete']);
});
