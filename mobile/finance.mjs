import { today, validDate, uuid, enqueue } from './core.mjs';

export function cents(value, negative = false) {
  const text = value.trim();
  if (!/^-?(?:\d{1,10}|\d{1,3}(?:\.\d{3}){1,3})(?:,\d{1,2})?$/.test(text)
      || (!negative && text.startsWith('-'))) throw Error('Tutarı 1.249,90 biçiminde gir.');
  const [whole, fraction = ''] = text.replaceAll('.', '').replace('-', '').split(',');
  const amount = Number(whole + fraction.padEnd(2,'0'));
  if (amount > 999999999999) throw Error('Tutar çok büyük.');
  return text.startsWith('-') ? -amount : amount;
}

export function parseSms(body) {
  const match = /^\d{4} ile biten TLCard kartiniz ile (\d{2})\.(\d{2})\.(\d{4}) ([01]\d:[0-5]\d|2[0-3]:[0-5]\d) tarihinde (.{1,90}) firmasindan ([\d.]{1,13},\d{2}) TL islem yapilmistir\. Harcamaniza ait dijital slibinize World Mobil, Yapi Kredi Mobil veya Internet Subesi'nden ulasabilirsiniz\. B001$/.exec(body.trim());
  if (!match) throw Error('Yapı Kredi TLCard alışveriş mesajı tanınamadı.');
  const [,d,m,y,time,title,value] = match, date = [y,m,d].join('-');
  if (!validDate(date) || !title.trim() || !cents(value)) throw Error('İşlem bilgileri geçersiz.');
  return { title:title.trim(), bank:'Yapı Kredi', date, time, cents:cents(value) };
}

const money = n => n == null ? '—' : (n / 100).toLocaleString('tr-TR', {style:'currency', currency:'TRY'});
const input = n => n == null ? '' : (n / 100).toFixed(2).replace('.',',');
const localTime = () => new Date().toLocaleTimeString('tr-TR',{timeZone:'Europe/Istanbul',hour:'2-digit',minute:'2-digit'});

const cards = {world:'Worldcard', combo:'Bankkart Combo'};
const periodName = period => new Date(period + '-01T12:00:00').toLocaleDateString('tr-TR',{month:'long',year:'numeric'});
export function describeRecord(payload, id = '') {
  if (/^(world|combo)-[0-9]{4}-[0-9]{2}$/.test(id)) return cards[id.split('-')[0]] + ' · ' + periodName(id.slice(-7)) + ' · ' + money(payload.debt);
  if ('balance' in payload || 'debt' in payload)
    return 'Ziraat · Bakiye ' + money(payload.balance) + ' · Borç ' + money(payload.debt);
  if ('cents' in payload) return [payload.title, money(payload.cents), payload.bank, payload.date, payload.time].join(' · ');
  return payload.title || payload.name || 'Kayıt';
}

export function financeUI({$, node, button, change, stored, synchronize, toast, account, current}) {
  const dialog = $('finance-dialog'), fields = $('finance-fields'), android = window.AcademicAndroid;
  let merchant = '', save;
  const month = $('finance-month');
  function reset() {
    $('sms-pending').replaceChildren();
    dialog.close(); fields.replaceChildren(); $('expenses').replaceChildren();
    month.value = today().slice(0,7); merchant = ''; save = null; $('other-items').replaceChildren();
  }
  reset();
  const inbox = window.AcademicSms;
  if (inbox) {
    $('sms-inbox').hidden = false;
    $('sms-toggle').onclick = () => inbox.toggle();
  }
  if (android) {
    document.documentElement.classList.add('android-shell');
    $('version-button').hidden = false;
    $('version-button').textContent = 'Sürüm ' + android.version() + ' · Güncellemeleri kontrol et';
    $('version-button').onclick = () => android.checkUpdates();
  }

  function field(key, label, value = '', type = 'text') {
    const wrap = node('label','',label);
    const control = node(type === 'select' || type === 'textarea' ? type : 'input');
    if (type === 'select') {
      for (const name of ['Yapı Kredi','Diğer']) {
        const option = node('option','',name === 'Diğer' ? name : 'Yapı Kredi TLcard');
        option.value = name; control.append(option);
      }
    } else if (type === 'textarea') { control.rows = 5; control.maxLength = 1200; }
    else control.type = type;
    control.name = key; control.value = value; control.autocomplete = 'off';
    wrap.append(control); fields.append(wrap);
    return control;
  }

  function form(title, action, submit) {
    $('finance-heading').textContent = title;
    $('finance-error').textContent = '';
    $('finance-save').textContent = action;
    fields.replaceChildren(); save = submit;
    if (!dialog.open) dialog.showModal();
  }
  $('finance-close').onclick = () => dialog.close();
  dialog.onclose = () => { fields.replaceChildren(); save = null; };
  $('finance-form').onsubmit = async e => {
    e.preventDefault();
    const action = save;
    $('finance-save').disabled = true;
    try {
      await action(Object.fromEntries(new FormData(e.target)));
      if (action === save) dialog.close();
    } catch (error) { $('finance-error').textContent = error.message; }
    finally { $('finance-save').disabled = false; }
  };

  function expense(data = {}, id = uuid(), imported = false) {
    form(imported ? 'Alışverişi incele' : 'Harcama', imported ? 'Onayla' : 'Kaydet', async values => {
      const amount = cents(values.amount), title = values.title.trim();
      if (!title || amount <= 0 || !validDate(values.date) || !values.time) throw Error('Firma, pozitif tutar, tarih ve saat gerekli.');
      const payload = {title, bank:values.bank, cents:amount, date:values.date, time:values.time};
      if (imported && known(current(), 'expense', id)) throw Error('Bu mesaj daha önce işlendi.');
      await change('expense', id, payload);
      month.value = values.date.slice(0,7); merchant = ''; month.dispatchEvent(new Event('change'));
    });
    field('title','Firma',data.title).maxLength = 90;
    field('amount','Tutar (TL)',input(data.cents)).placeholder = '0,00';
    field('bank','Kart',data.bank || 'Yapı Kredi','select');
    field('date','İşlem tarihi',data.date || (today().startsWith(month.value) ? today() : month.value + '-01'),'date');
    field('time','Saat',data.time || localTime(),'time');
  }
  $('expense-new').onclick = () => expense();
  $('sms-open').onclick = () => {
    form('Yapı Kredi', 'İncele', async ({message}) => {
      const data = parseSms(message);
      const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(message.trim()));
      const id = 'sms-' + Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2,'0')).join('');
      if (dialog.open) expense(data, id, true);
    });
    field('message','TLCard alışveriş mesajı','','textarea');
    fields.append(node('p','small muted','Yalnızca onayladığın işlem bilgileri eşitlenir. Mesaj metni saklanmaz.'));
  };
  function shiftMonth(offset) {
    if (!month.value || !month.validity.valid) month.value = today().slice(0,7);
    const date = new Date(month.value + '-01T12:00:00Z');
    date.setUTCMonth(date.getUTCMonth()+offset);
    if (date.getUTCFullYear() < 1 || date.getUTCFullYear() > 9999) return;
    month.value = date.toISOString().slice(0,7);
    month.dispatchEvent(new Event('change'));
  }
  $('month-prev').onclick = () => shiftMonth(-1);
  $('month-next').onclick = () => shiftMonth(1);

  function editDebt(card, record, previous) {
    const period = month.value, id = card + '-' + period;
    form(cards[card], 'Kaydet', async values => {
      const debt = cents(values.amount);
      await change('card_debt',id,{debt});
    });
    fields.append(node('p','small muted',periodName(period) + ' · Kredi kartı'));
    const amount = field('amount','Dönem borcu (TL)',input(record?.payload.debt));
    amount.placeholder = '0,00'; amount.inputMode = 'decimal';
    if (record) fields.append(button('Bu dönemin borcunu sil','',async () => {
      if (!confirm(cards[card] + ' · ' + periodName(period) + ' borcu silinsin mi?')) return;
      await change('card_debt',id,{},true); dialog.close();
    }));
    else if (previous != null) fields.append(button('Dönemsiz Ziraat borcunu kullan · ' + money(previous),'',() => {
      amount.value = input(previous);
    }));
  }
  const known = (s,kind,id) => s.records[kind + ':' + id] || s.pending.some(op => op.p_entity_kind === kind && op.p_entity_id === id);
  $('legacy-import').onclick = async () => {
    const user = account();
    if (!confirm('Eski APK’daki onaylı harcamalar ve Ziraat tutarları ' + user.email + ' hesabına aktarılsın mı? Mevcut Ziraat kaydı korunur.')) return;
    try {
      const data = JSON.parse(android.legacy(user.id));
      if (!data) throw Error('Kayıtlar okunamadı veya başka bir hesaba bağlı.');
      await stored(s => {
        for (const {id,...item} of data.expenses) if (!known(s,'expense',id)) enqueue(s,'expense',id,item);
        if (data.bank.debt != null && !known(s,'bank','ziraat')) enqueue(s,'bank','ziraat',{debt:data.bank.debt});
        s.imported = true;
      });
      toast('Aktarım tamamlandı.'); void synchronize();
    } catch (error) { toast(error.message); }
  };

  function renderInbox(state) {
    const active = inbox.enabled(), pending = JSON.parse(inbox.pending());
    $('sms-toggle').textContent = active ? 'Takibi kapat' : 'SMS takibini aç';
    $('sms-state').textContent = active ? 'Açık · Yeni TLCard alışverişleri onayını bekler.' : 'Kapalı · Geçmiş mesajlar okunmaz.';
    const list = $('sms-pending');
    list.replaceChildren();
    if (!pending) {
      list.append(node('p','error','Bekleyen işlemler okunamadı.'));
      return;
    }
    for (const {id,...item} of pending) {
      // The same message can be pasted before the broadcast arrives.
      if (known(state,'expense',id)) { inbox.dismiss(id); continue; }
      const entry = node('article'), actions = node('div','money-row');
      actions.append(button('İncele ve onayla','',() => expense(item,id,true)),
        button('Reddet','',() => {
          if (confirm('Bu alışveriş bekleyenlerden kaldırılsın mı?')) {
            inbox.dismiss(id); renderInbox(current());
          }
        }));
      entry.append(node('strong','',item.title + ' · ' + money(item.cents)),
        node('p','small muted','Onay bekliyor · ' + item.date.split('-').reverse().join('.') + ' ' + item.time), actions);
      list.append(entry);
    }
  }

  function render(rows) {
    const state = current();
    if (inbox) renderInbox(state);
    if (!month.value || !month.validity.valid) month.value = today().slice(0,7);
    const previous = rows.find(r => r.entity_kind === 'bank' && r.entity_id === 'ziraat')?.payload.debt;
    let total = 0, count = 0;
    for (const card of Object.keys(cards)) {
      const record = rows.find(r => r.entity_kind === 'card_debt' && r.entity_id === card + '-' + month.value);
      if (record) { total += record.payload.debt; count++; }
      $(card+'-debt').textContent = record ? money(record.payload.debt) : '+ Borç ekle';
      $(card+'-edit').onclick = () => editDebt(card,record,card === 'combo' ? previous : null);
    }
    $('debt-total').textContent = count ? money(total) : '—';
    $('debt-count').textContent = ['Borç girilmedi','1 kart girildi','2 kart toplamı'][count];
    const monthly = rows.filter(r => r.entity_kind === 'expense' && r.payload.date.startsWith(month.value))
      .sort((a,b) => (b.payload.date+b.payload.time).localeCompare(a.payload.date+a.payload.time));
    const expenses = monthly.filter(r => r.payload.bank === 'Yapı Kredi');
    const displayed = expenses.filter(r => !merchant || merchant === r.payload.title.toLocaleUpperCase('tr'));
    const other = monthly.filter(r => r.payload.bank !== 'Yapı Kredi');
    $('expense-count').textContent = 'Aylık harcama · ' + expenses.length + ' işlem';
    $('finance-total').textContent = money(expenses.reduce((sum,r) => sum+r.payload.cents,0));
    $('finance-status').textContent = state.financeReady === false ? 'Finans eşitlemesi henüz kurulmadı. Kayıtlar bu cihazda bekliyor.'
      : state.cardsReady === false ? 'Dönem borçları bu cihazda bekliyor. Kart eşitlemesi henüz kurulmadı.'
      : state.pending.some(op => ['bank','expense','card_debt'].includes(op.p_entity_kind)) ? 'Eşitleme bekleniyor' : '';
    $('finance-status').hidden = !$('finance-status').textContent;
    $('legacy-import').hidden = !android || state.imported || !android.hasLegacy();
    $('finance-filter').hidden = !merchant;
    $('finance-filter').textContent = merchant + ' · ' + money(displayed.reduce((sum,r)=>sum+r.payload.cents,0)) + ' ×';
    $('other-expenses').hidden = !other.length;
    $('other-items').replaceChildren();
    const list = $('expenses'); list.replaceChildren();
    if (!displayed.length) list.append(node('p','small muted','Bu ay için harcama yok.'));
    for (const {entity_id:id,payload:p} of [...displayed,...other]) {
      const card = node('div','profile-card'), line = node('div','money-row'), actions = node('div','money-row');
      const tlcard = p.bank === 'Yapı Kredi';
      line.append(tlcard ? button(p.title, 'Filtrele ' + p.title, () => { merchant = p.title.toLocaleUpperCase('tr'); render(rows); }) : node('span','',p.title),
        node('strong','',money(p.cents)));
      actions.append(button('Düzenle','', () => expense(p,id)),button('Sil','',async () => {
        if (confirm('Bu harcama silinsin mi?')) await change('expense',id,{},true);
      }));
      card.append(line,node('p','small muted',p.bank + ' · ' + p.date.split('-').reverse().join('.') + ' ' + p.time),actions);
      (tlcard ? list : $('other-items')).append(card);
    }
  }
  return {render, reset, clearFilter:() => { merchant = ''; }};
}
