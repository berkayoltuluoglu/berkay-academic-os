import { validDate } from './core.mjs';

export function scheduleFor(rows, settings) {
  const result=[];
  if (settings.daily) result.push({id:'daily',when:'2000-01-01T'+settings.time,text:'Bugünün işlerini gözden geçir.'});
  for (const {entity_kind:kind, entity_id:id, payload:p} of rows) {
    if (settings.task && kind==='task' && p.status!=='Tamamlandı' && validDate(p.date)) {
      const time=/^([01]\d|2[0-3]):[0-5]\d/.test(p.dueTime||'') ? p.dueTime.slice(0,5) : settings.time;
      result.push({id:'task:'+id,when:p.date+'T'+time,text:String(p.title).slice(0,140)});
    }
    if (settings.debt && kind==='card_debt' && p.debt>0 && validDate(p.dueDate)) {
      const card=id.startsWith('world-')?'Worldcard':'Bankkart Combo';
      result.push({id:'debt:'+id,when:p.dueDate+'T'+settings.time,text:card+' için bugün son ödeme günü.'});
    }
  }
  if (settings.quiet) for (const entry of result) {
    entry.quietStart=settings.start;
    entry.quietEnd=settings.end;
  }
  return result;
}

export function reminderUI({$,account,navigate,toast}) {
  const bridge=window.AcademicReminders;
  if (!bridge) return {render:()=>{},clear:()=>{}};
  const form=$('reminder-options');
  form.hidden=false;
  let settings, owner='', latest=[], sent='';
  const enabled=()=>settings && (settings.debt || settings.daily || settings.task);
  $('quiet').onchange=()=>{ $('quiet-hours').hidden=!$('quiet').checked; };
  const status=()=>{
    $('reminder-status').textContent=!enabled()?'Kapalı':bridge.allowed()?
      'Bu cihazda açık. Android pil tasarrufu uyarıları geciktirebilir.':'Bildirim izni kapalı. Android ayarlarından bildirimlere izin ver.';
  };
  function schedule() {
    const json=JSON.stringify(scheduleFor(latest,settings));
    if (json!==sent) { bridge.replace(owner,json); sent=json; }
  }
  function open() {
    if (!owner) return;
    const route=bridge.route(owner);
    if (route==='daily') navigate('today');
    if (route.startsWith('task:')) {
      navigate('tasks');
      const row=[...document.querySelectorAll('[data-task-id]')].find(r=>r.dataset.taskId===route.slice(5));
      if (row) { row.scrollIntoView({block:'center'}); row.querySelector('.task-schedule')?.focus(); }
    }
    if (route.startsWith('debt:')) {
      $('finance-month').value=route.slice(-7);
      navigate('finance');
    }
  }
  window.addEventListener('reminderchange',()=>{ status(); open(); });
  form.onsubmit=e=>{
    e.preventDefault();
    const start=$('quiet-start').value, end=$('quiet-end').value, quiet=$('quiet').checked;
    if (quiet && (!start || !end || start===end)) { toast('Sessiz saatler için iki farklı saat seç.'); return; }
    settings={debt:$('remind-debt').checked,time:$('remind-time').value,quiet,start,end,
      daily:$('remind-daily').checked,task:$('remind-task').checked};
    localStorage.setItem('aos-alerts:'+owner,JSON.stringify(settings));
    schedule();
    if (enabled() && !bridge.allowed()) bridge.request();
    status(); toast('Hatırlatma ayarları kaydedildi.');
  };
  return {
    render(rows) {
      latest=rows;
      if (owner!==account().id) {
        owner=account().id; sent='';
        settings=JSON.parse(localStorage.getItem('aos-alerts:'+owner)||'null') || {time:'09:00'};
        $('remind-debt').checked=!!settings.debt;
        $('remind-time').value=settings.time;
        $('remind-task').checked=!!settings.task;
        $('remind-daily').checked=!!settings.daily;
        $('quiet').checked=!!settings.quiet;
        $('quiet-start').value=settings.start || '22:00';
        $('quiet-end').value=settings.end || '08:00';
        $('quiet').onchange();
        status(); queueMicrotask(open);
      }
      schedule();
    },
    clear() {
      bridge.replace('','[]'); owner=''; sent=''; latest=[]; settings=null;
    }
  };
}
