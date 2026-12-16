import { validDate, visibleRows, enqueue } from './core.mjs';

const clean = text => text.toLocaleLowerCase('tr').replaceAll('ı','i').normalize('NFD')
  .replace(/[\u0300-\u036f\s_.-]/g,'');
function split(text, delimiter) {
  const rows = [];
  let quoted = false, value = '', row = [];
  for (let i=0;i<=text.length;i++) {
    const ch = text[i] ?? '\n';
    if (ch === '"') {
      if (quoted && text[i+1] === '"') { value += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && (ch === delimiter || ch === '\n')) {
      row.push(value.trim()); value = '';
      if (ch === '\n') {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else value += ch;
  }
  if (quoted) throw Error('Kapatılmamış tırnak var.');
  return rows;
}
const identity = p => JSON.stringify([p.bank,p.date,clean(p.title),p.cents]);
async function digest(text) {
  const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return 'st-' + Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
}

export async function preview(text, bank, negative, cents, state) {
  const head = text.split('\n',1)[0];
  const separator = [';','\t',','].sort((a,b)=>split(head,b)[0]?.length-split(head,a)[0]?.length)[0];
  const [headers,...rows] = split(text,separator);
  if (!rows.length || rows.length > 1000) throw Error('Başlık ve 1–1000 hareket bekleniyor.');
  const col = (...names) => headers.findIndex(x=>names.includes(clean(x)));
  const d=col('tarih','islemtarihi','date'), t=col('aciklama','islemaciklamasi','firma','isyeri','description','note');
  const debit=col('cikis','borc','debit'), credit=col('giris','alacak','credit');
  const a=debit>=0 ? debit : col('tutar','islemtutari','amount','tutar(tl)');
  const time=col('saat','islemsaati','time'), ref=col('referans','referansno','islemno','reference');
  if (Math.min(d,t,a)<0) throw Error('Tarih, Açıklama ve Tutar (veya Borç) sütunları gerekli.');
  const existing = visibleRows(state).filter(r=>r.entity_kind==='expense').map(r=>r.payload);
  const counts = new Map(), ids = new Set();
  const entries = [];
  let skipped=0;
  for (const [index,row] of rows.entries()) {
    try {
      if (row.length!==headers.length) throw Error('Sütun sayısı farklı.');
      const raw = row[a].replace(/(TL|TRY|₺)$/i,'').trim().replace(/^−/,'-');
      if (!raw && debit>=0) { skipped++; continue; }
      const amount = cents(raw.replace(/^[+-]/,''));
      if (debit>=0 && credit>=0 && row[credit] && cents(row[credit].replace(/(TL|TRY|₺)$/i,'').trim())>0 && amount)
        throw Error('Hem borç hem alacak dolu.');
      if (!amount || (debit<0 && raw.startsWith('-')!==negative)) { skipped++; continue; }
      const [day,clock] = row[d].split(/[ T]/);
      const date = day.replace(/^(\d{2})[./-](\d{2})[./-](\d{4})$/,'$3-$2-$1');
      const hour = row[time] || clock || '00:00';
      const title = row[t].replace(/\s+/g,' ');
      if (!validDate(date) || !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(hour)) throw Error('Tarih veya saat geçersiz.');
      if (!title || title.length>90) throw Error('Firma 1–90 karakter olmalı.');
      const p = {title,date,time:hour.slice(0,5),bank,cents:amount};
      const key=identity(p), ordinal=(counts.get(key)||0)+1;
      counts.set(key,ordinal);
      const id=await digest(row[ref] ? JSON.stringify([bank,date,row[ref]]) : JSON.stringify([key,p.time,ordinal]));
      const duplicate=ids.has(id) || !!state.records['expense:'+id] || state.pending.some(op=>op.p_entity_id===id);
      ids.add(id);
      const similar=ordinal>1 || existing.some(other=>other.bank===bank && other.date===date && other.cents===amount);
      entries.push({id,p,duplicate,similar});
    } catch (error) { throw Error((index+2)+'. satır · '+error.message); }
  }
  return {entries,skipped};
}

export function statementUI({$,field,form,node,fields,stored,current,account,synchronize,toast,month,cents,money}) {
  $('import-statement').onclick = () => {
    const owner=account().id;
    form('Ekstre yükle','Önizle',async ({file,bank,sign})=>{
      if (!file.size || file.size>5*1024*1024) throw Error('En fazla 5 MB boyutunda bir dosya seç.');
      const bytes=await file.arrayBuffer();
      let text;
      try { text=new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
      catch { text=new TextDecoder('windows-1254').decode(bytes); }
      const {entries,skipped}=await preview(text,bank,sign==='negative',cents,current());
      if (!entries.length) throw Error('Harcama bulunamadı. Tutar işaretini kontrol et.');
      if (account()?.id!==owner || !$('finance-dialog').open) return;
      const choices=[];
      form('Hareketleri incele','Seçilenleri aktar',async ()=>{
        const selected=choices.filter(x=>x.check.checked && !x.check.disabled);
        if (!selected.length) throw Error('Yeni bir hareket seç.');
        if (account()?.id!==owner) throw Error('Hesap değişti.');
        await stored(s=>{
          const old=visibleRows(s).filter(r=>r.entity_kind==='expense');
          for (const {id,p,similar} of selected) {
            if (s.records['expense:'+id] || s.pending.some(op=>op.p_entity_id===id) ||
              (!similar && old.some(r=>r.payload.bank===p.bank && r.payload.date===p.date && r.payload.cents===p.cents)))
              throw Error('Kayıtlar değişti. Ekstreyi yeniden incele.');
            enqueue(s,'expense',id,p);
          }
        });
        month.value=selected[0].p.date.slice(0,7);
        month.dispatchEvent(new Event('change'));
        if (bank!=='Yapı Kredi') $('other-expenses').open=true;
        toast(selected.length+' hareket kaydedildi.'); void synchronize();
      });
      fields.append(node('p','small muted',bank+' · '+skipped+' giriş veya sıfır tutar atlandı. Benzer işlemleri ayrıca kontrol et. Dönem borcu değişmez.'));
      const summary=node('strong'); fields.append(summary);
      const update=()=>{
        const picked=choices.filter(c=>c.check.checked);
        summary.textContent=picked.length+' seçili · '+money(picked.reduce((n,x)=>n+x.p.cents,0));
      };
      for (const entry of entries) {
        const {p,duplicate,similar}=entry, label=node('label','statement-line'), check=node('input');
        check.type='checkbox'; check.checked=!duplicate && !similar; check.disabled=duplicate; check.onchange=update;
        const body=node('span','',p.title+' · '+money(p.cents));
        body.append(node('small','',p.date+' · '+(duplicate?'Zaten aktarıldı':similar?'Olası tekrar':'Yeni')));
        label.append(check,body); fields.append(label); choices.push({...entry,check});
      }
      update();
    });
    field('bank','Kart','Yapı Kredi','select');
    const sign=field('sign','Harcama işareti','','select');
    sign.replaceChildren(new Option('Eksi tutarlar harcama','negative'),new Option('Artı tutarlar harcama','positive'));
    const file=field('file','CSV veya TSV dosyası','','file');
    file.accept='.csv,.tsv,.txt'; file.required=true;
    fields.append(node('p','small muted','Başlıklar: Tarih, Açıklama, Tutar. Borç / Alacak sütunları varsa yalnızca Borç alınır. Dosya cihazda okunur.'));
  };
}
