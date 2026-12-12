import { questionsFor, reflectionVersion } from '../training-approved.js';
// Workout logging: strength / hybrid sets, run timer and run log, recovery.
import * as data from '../data.js';
import { ctx, nameOf, blockSubtitle } from '../ctx.js';
import { itemsByDate, ensureSession, setStatus, reschedule, previousSets, workoutTree, runSegments, weekOf, planOf, repTargets, restRange, holdRange, warmupRange, suggestWeight, suggestReps } from '../program.js';
import { addDays, isoDate, settings } from '../state.js';
import { t, fmtDate } from '../i18n.js';
import { main, esc, icon, toast, num, numOrNull, fmt, mmss, parseMmss, statusChip, cue, keepAwake, ltr, runChart } from '../ui.js';
import { parseTcx, intervalStats } from '../wearables.js';
import { KIND_ICON } from './today.js';
// Approved Recovery Day texts, verbatim: the introduction (approved by the owner, 12 Dec 2026) and the paragraph from
// the Master Specification (Recovery Day). No approved English version exists, so it is shown in Hebrew in both languages.
const RECOVERY_INTRO_HE = 'היום הגוף מקבל זמן להתאושש ולהסתגל לעומסים של האימונים האחרונים. בחר את סוג ההתאוששות שמתאים לך היום.';
const RECOVERY_APPROVED_HE = 'ההתאוששות חלק מהתהליך, לא חובה נוספת. פעילות קלה: הליכה, שחייה, רכיבה או קיאק. תנועה מבוקרת, ללא עייפות משמעותית וללא דחיפה לטווח קיצוני. אפשר לנוח באופן מלא, ללא פגיעה בהתמדה.';

export async function renderSession(params) {
  guidedCleanup();
  const b = ctx.bundle;
  let item;
  if (params.get('s')) {
    const s = await data.get('workout_sessions', params.get('s'));
    if (!s) return void (location.hash = '#today');
    const tpl = b?.templates.find((x) => x.id === s.workout_id) || null;
    item = { date: s.scheduled_date, template: tpl, session: s, plan: planOf(b, tpl, s.original_date || s.scheduled_date) };
  } else {
    const d = params.get('d') || isoDate();
    const items = (await itemsByDate(b, d, d)).get(d) || [];
    const tpl = b?.templates.find((x) => x.id === params.get('w')) || null;
    item = items.find((i) => i.template?.id === params.get('w')) || { date: d, template: tpl, session: null, plan: planOf(b, tpl, d) };
  }
  const tpl = item.template;
  if (!tpl && !item.session) return void (location.hash = '#today');

  const status = item.session?.status || 'planned';
  let wellness = item.session ? (await data.list('wellness_logs', { athlete_id: data.userId(), session_id: item.session.id }))[0] || null : null;
  const week = b ? weekOf(b.program, item.date) : null;
  const kind = tpl?.kind || 'strength';
  const strength = !!tpl && ['strength','hybrid'].includes(kind);
  if (strength) return renderStrengthScreen(item);
  if (tpl && ['run_intervals','run_easy','recovery'].includes(kind)) return renderGuided(item);

  main().innerHTML = `
    <header class="page-head session-head">
      <a class="back" href="#today">${icon(document.dir === 'rtl' ? 'chevronR' : 'chevronL')} ${esc(t('navToday'))}</a>
    </header>
    <section class="session-hero kind-${esc(kind)} status-${status}">
      <div class="sh-top">
        <span class="kind-icon">${icon(KIND_ICON[kind] || 'training')}</span>
        <div class="grow">
          <p class="sh-when">${esc(fmtDate(item.date))}${week >= 1 ? ` · ${esc(t('weekShort', week))}` : ''}</p>
          <h1>${esc(tpl ? nameOf(tpl) : item.session.workout_name)} ${statusChip(tpl?.status)}</h1>
          <p class="sh-kind">${esc(t('kind')[kind] || '')} <span class="status-pill ${status}">${esc(t('sessionStatus')[status])}</span></p>
        </div>
      </div>
      <div class="sh-progress" hidden><div class="bar"><i></i></div><span class="small"></span></div>
      ${tpl?.coach_notes ? `<p class="coach-note" dir="auto">${esc(tpl.coach_notes)}</p>` : ''}
    </section>
    <div id="session-body"></div>
    <section class="card">
      <label class="field"><span>${esc(t('workoutNotes'))}</span><textarea dir="auto" id="s-notes" rows="3">${esc(item.session?.notes || '')}</textarea></label>
      <p class="small muted">${esc(t('onlyWhatWatchCant'))}</p>
      <div class="field"><span>${esc(t('sessionRpe'))}</span>
        <div class="rpe-scale" id="s-rpe" dir="ltr" role="group" aria-label="RPE">${Array.from({ length: 10 }, (_, i) => i + 1).map((n) =>
          `<button type="button" class="rpe r${n} ${item.session?.rpe === n ? 'on' : ''}" data-v="${n}" aria-pressed="${item.session?.rpe === n}">${n}</button>`).join('')}</div>
        <div class="scale-ends small muted" dir="ltr"><span>${esc(t('rpeEasy'))}</span><span>${esc(t('rpeMax'))}</span></div></div>
      <div id="wellness" class="stack">
        <div class="field"><span>${esc(t('fatigue15'))}</span>
          <div class="chips tap-scale" data-w="fatigue" dir="ltr">${[1, 2, 3, 4, 5].map((n) =>
            `<button type="button" class="chip ${wellness?.fatigue === n ? 'on' : ''}" data-v="${n}" aria-pressed="${wellness?.fatigue === n}">${n}</button>`).join('')}</div></div>
        <div class="field"><span>${esc(t('pain010'))}</span>
          <div class="pain-scale tap-scale" data-w="pain" dir="ltr">${Array.from({ length: 11 }, (_, i) => i).map((n) =>
            `<button type="button" class="chip ${wellness?.pain === n ? 'on' : ''}" data-v="${n}" aria-pressed="${wellness?.pain === n}">${n}</button>`).join('')}</div></div>
        <label class="field"><span>${esc(t('painWhere'))}</span><input data-w="pain_area" value="${esc(wellness?.pain_area || '')}"></label>
      </div>
      ${status === 'completed'
        ? `<p class="done-line">${icon('check')} ${esc(t('completedAt', new Date(item.session.completed_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })))}</p>
           <button class="btn secondary block" id="reopen">${esc(t('reopen'))}</button>`
        : `<button class="btn primary block" id="complete">${icon('check')} ${esc(t('completeWorkout'))}</button>
           <div class="row-actions">
             <button class="btn small secondary" id="move-btn">${icon('move')} ${esc(t('move'))}</button>
             ${status === 'skipped' ? '' : `<button class="btn small secondary" id="skip-btn">${esc(t('skip'))}</button>`}
           </div>
           <div class="move-box" hidden><label class="field"><span>${esc(t('moveTo'))}</span><input type="date" id="move-date" value="${addDays(item.date, 1)}"></label>
             <button class="btn small primary" id="move-save">${esc(t('save'))}</button></div>`}
    </section>`;

  const body = document.getElementById('session-body');
  if (kind === 'run_intervals' || kind === 'run_easy') await renderRun(body, item);
  else if (kind === 'recovery' && !(b && workoutTree(b, tpl.id).some((bl) => bl.items.length))) {
    body.innerHTML = `<section class="card"><p class="muted">${esc(t('recoveryPending'))}</p></section>`;
  } else await renderSets(body, item);

  const saveSession = async (patch) => {
    const s = await ensureSession(item);
    item.session = await data.save('workout_sessions', { ...s, ...patch });
  };
  document.getElementById('s-notes').addEventListener('change', (e) => saveSession({ notes: e.target.value }));
  // Tap scales: tapping the chosen value again clears it.
  const tapScale = (box, cur, onPick) => box.querySelectorAll('[data-v]').forEach((btn) => btn.addEventListener('click', () => {
    const v = +btn.dataset.v;
    cur = cur === v ? null : v;
    box.querySelectorAll('[data-v]').forEach((x) => { const on = +x.dataset.v === cur; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
    onPick(cur);
  }));
  tapScale(document.getElementById('s-rpe'), item.session?.rpe ?? null, (v) => saveSession({ rpe: v }));
  const well = { fatigue: wellness?.fatigue ?? null, pain: wellness?.pain ?? null };
  const saveWellness = async () => {
    const s = await ensureSession(item);
    wellness = await data.save('wellness_logs', {
      ...(wellness || { date: item.date, session_id: s.id, soreness: null, mood: null, notes: '' }),
      fatigue: well.fatigue, pain: well.pain, pain_area: document.querySelector('#wellness [data-w="pain_area"]').value.trim(),
    });
  };
  document.querySelectorAll('#wellness .tap-scale').forEach((box) => tapScale(box, well[box.dataset.w], (v) => { well[box.dataset.w] = v; saveWellness(); }));
  document.querySelector('#wellness [data-w="pain_area"]').addEventListener('change', saveWellness);

  // Sets done, live in the header (strength / hybrid).
  const prog = main().querySelector('.sh-progress');
  const updateProgress = () => {
    const rows = [...body.querySelectorAll('.set-row:not(.warmup), .mobility-row')];
    if (!rows.length) return void (prog.hidden = true);
    const done = rows.filter((r) => r.classList.contains('done')).length;
    prog.hidden = false;
    prog.querySelector('i').style.width = `${Math.round((done / rows.length) * 100)}%`;
    prog.querySelector('span').innerHTML = esc(t('setsDoneOf', done, rows.length));
  };
  updateProgress();
  body.addEventListener('click', () => requestAnimationFrame(updateProgress));
  document.getElementById('complete')?.addEventListener('click', async () => {
    await setStatus(item, 'completed');
    keepAwake(false);
    toast(t('workoutSaved'));
    location.hash = '#today';
  });
  document.getElementById('reopen')?.addEventListener('click', async () => {
    await setStatus(item, 'in_progress');
    ctx.rerender();
  });
  document.getElementById('skip-btn')?.addEventListener('click', async () => {
    await setStatus(item, 'skipped');
    location.hash = '#today';
  });
  document.getElementById('move-btn')?.addEventListener('click', () => {
    const box = main().querySelector('.move-box');
    box.hidden = !box.hidden;
  });
  document.getElementById('move-save')?.addEventListener('click', async () => {
    const d = document.getElementById('move-date').value;
    if (!d) return;
    await reschedule(item, d);
    toast(t('moved'));
    location.hash = '#training';
  });
}


const L = (he,en) => settings.lang==='he'?he:en;
const finishMessages = [
 'Every session is a step toward a stronger you.',
 'Progress is built, not rushed.',
 'More than a workout. A step forward.',
 'Small steps. Strong foundations.',
 'Strength is built one session at a time.',
 'The goal is progress, not perfection.',
 'Every movement has a purpose.',
 'Keep showing up for yourself.'
];
const reflectionQuestions = [
 ['challenge','עד כמה הרגשת שהאימון אתגר אותך?','How challenging was the workout?',['לא מספיק','במידה הנכונה','יותר מדי'],['Not enough','Just right','Too much']],
 ['commitment','האם הגעת לאימון מתוך רצון או מתוך מחויבות לתהליך?','What brought you to the workout?',['מתוך רצון ומוטיבציה','מתוך רצון ומחויבות','מתוך מחויבות, למרות חוסר מוטיבציה'],['Desire and motivation','Desire and commitment','Commitment despite low motivation']],
 ['wellbeing','איך האימון השפיע על מצב הרוח שלך?','How did the workout affect your mood?',['לרעה','ללא שינוי','לטובה'],['Worse','No change','Better']]
];
const methodNames={straight:'Straight Sets',top_backoff:'Top Set & Back-off',pyramid:'Ascending Pyramid',superset:'Superset',explosive:'Explosive Sets'};
const guide = {
 straight:['ביצוע סטים רצופים בטווח חזרות קבוע.','בחר משקל מאתגר שמאפשר להשלים את טווח החזרות בטכניקה נכונה. החזרות האחרונות צריכות להיות מאתגרות. אם ניתן להעלות משקל ועדיין לעמוד בטווח החזרות, עשה זאת.','Successive sets within a prescribed rep range.','Choose a challenging weight that allows good technique throughout the target range. The final reps should be challenging. Increase the load if you can still meet the range.'],
 pyramid:['העלאה הדרגתית של משקל העבודה תוך הפחתת מספר החזרות.','התחל במשקל מאתגר המאפשר להשלים 10 חזרות בטכניקה נכונה. בכל סט העלה את המשקל בהתאם לירידה במספר החזרות, תוך שמירה על שליטה מלאה בתנועה.','Increase load as reps decrease.','Increase weight as the rep target decreases, maintaining control.'],
 explosive:['ביצוע תנועה מתפרצת תוך הפקת כוח במהירות גבוהה.','בחר משקל המאפשר לבצע כל חזרה במהירות, בדיוק ובשליטה. אם מהירות התנועה יורדת משמעותית או שהטכניקה נפגעת, הפחת את המשקל.','Produce force rapidly with explosive movement.','Choose a load that allows speed, precision and control. Reduce it if speed or technique deteriorates.'],
 superset:['ביצוע שני תרגילים ברצף, ללא מנוחה ביניהם.','השלם את מספר החזרות בתרגיל הראשון ועבור ישירות לתרגיל השני. בחר משקל מאתגר לכל תרגיל, תוך שמירה על טכניקה נכונה.','Two exercises performed consecutively without rest.','Complete the first exercise, then go directly to the second. Choose challenging loads with good technique.']
};
let strengthTicker;
async function renderStrengthScreen(item) {
 const b=ctx.bundle, tree=workoutTree(b,item.template.id);
 const work=tree.filter(x=>x.kind==='main').flatMap(x=>x.items);
 const warm=tree.filter(x=>x.kind==='warmup').flatMap(x=>x.items);
 const mobility=kind=>tree.filter(x=>x.kind===kind||kind==='prep'&&x.kind==='warmup').flatMap(x=>x.items).filter(p=>p.method==='mobility');
 const logs=item.session?await data.list('set_logs',{session_id:item.session.id}):[];
 const by=new Map(logs.map(l=>[l.prescription_id+':'+l.set_index,l]));
 // Sets logged on an exercise the program no longer has (a coach correction removed it): kept, shown read-only.
 const inTree=new Set(tree.flatMap(x=>x.items).map(p=>p.id));
 const orphans=logs.filter(l=>l.done&&!inTree.has(l.prescription_id));
 const orphanCard=orphans.length?`<section class="card" id="st-orphans"><h2>${esc(t('orphanSets'))}</h2><p class="small muted">${esc(t('orphanSetsHint'))}</p>${[...new Set(orphans.map(l=>l.exercise_name||''))].map(n=>`<div class="list-row"><b dir="ltr">${esc(n)}</b> <bdi dir="ltr" class="small muted">${esc(orphans.filter(l=>(l.exercise_name||'')===n).sort((a,b)=>a.set_index-b.set_index).map(l=>l.weight!=null&&l.reps!=null?`${fmt(l.weight)}×${l.reps}`:'✓').join(', '))}</bdi></div>`).join('')}</section>`:'';
 const ex=p=>b.exerciseById.get(item.session?.overrides?.[p.id]||p.exercise_id)||p.exercise;
 const prev=await previousSets([...new Set(work.map(p=>ex(p)?.id).filter(Boolean))],item.session?.id);
 const count=p=>Math.max(p.sets||1,repTargets(p)?.length||0);
 const targets=p=>repTargets(p)||Array(count(p)).fill(p.reps||'');
 const logged=(p,i)=>by.get(p.id+':'+i)||{};
 const completed=(p,i)=>!!logged(p,i).done;
 const groups=[];
 for(const p of work){
  const g=p.method==='superset'&&p.superset_group?groups.find(g=>g[0].method==='superset'&&g[0].superset_group===p.superset_group):null;
  if(g)g.push(p);else groups.push([p]);
 }
 const warmExtras={};
 let selected=-1, saving=Promise.resolve(), restEnd=0, restPaused=0, restDuration=0, restKey='';
 let started=item.session?.status==='in_progress', finished=item.session?.status==='completed', reviewing=false;
 let pausedAt=0, pausedTotal=0;
 const clockKey=()=>item.session?.id?'coach-talya.strength-clock:'+data.userId()+':'+item.session.id:null;
 const storeClock=()=>{try{if(clockKey())localStorage.setItem(clockKey(),JSON.stringify({pausedAt,pausedTotal,restEnd,restPaused,restKey,restDuration}))}catch{}};
 if(started){try{const x=JSON.parse(localStorage.getItem(clockKey())||'{}');pausedAt=+x.pausedAt||0;pausedTotal=+x.pausedTotal||0;restEnd=+x.restEnd||0;restPaused=+x.restPaused||0;restKey=x.restKey||'';restDuration=+x.restDuration||0}catch{}}
 const total=work.reduce((a,p)=>a+count(p),0);
 const done=()=>work.reduce((a,p)=>a+targets(p).filter((_,i)=>completed(p,i)&&!logged(p,i).is_warmup).length,0);
 const doneEx=()=>work.filter(p=>targets(p).every((_,i)=>completed(p,i)&&!logged(p,i).is_warmup)).length;
 const save=(p,i,patch,isWarm=false)=>{
  saving=saving.catch(()=>{}).then(async()=>{
   if(!started||finished) return;
   const s=await ensureSession(item);
   const key=p.id+':'+i;
   const row=await data.save('set_logs',{...(by.get(key)||{session_id:s.id,prescription_id:p.id,set_index:i,is_warmup:isWarm,done:false}),exercise_id:ex(p).id,exercise_name:ex(p).name,...patch});
   by.set(key,row);
  }).catch(e=>{toast(String(e.message||e),true);throw e});
  return saving;
 };
 const elapsed=()=>finished&&Number.isFinite(item.session?.run_log?.workout_duration_sec)?item.session.run_log.workout_duration_sec:item.session?.started_at?Math.max(0,Math.floor(((finished?Date.parse(item.session.completed_at):pausedAt||Date.now())-Date.parse(item.session.started_at)-pausedTotal)/1000)):0;
 const timeText=()=>mmss(Math.max(0,3600-elapsed()))+(elapsed()>3600?' +'+mmss(elapsed()-3600):'');
 const labels=()=>`<div dir="ltr" style="display:grid;grid-template-columns:1fr 1fr 1fr 48px;gap:8px;text-align:center;font-size:12px"><span>${L('סט','Set')}</span><span>${L('ק״ג','kg')}</span><span>${L('חזרות','Reps')}</span><span>${L('בוצע','Done')}</span></div>`;
 const rest=(sec,key,label='')=>{key=(selected<0?'overview':groups[selected][0].id)+':'+key;return sec?`<div class="row-actions" style="justify-content:space-between"><span class="small">${esc(label||L('מנוחה','Rest'))}: ${esc(mmss(sec))}</span><button class="btn small secondary st-rest" data-sec="${sec}" data-key="${esc(key)}">${icon('watch')} <span data-rest-display="${esc(key)}"></span></button><button class="btn small secondary st-rest-reset" data-key="${esc(key)}" aria-label="${L('איפוס מנוחה','Reset rest')}">↺</button></div>`:'';};
 // Working sets come filled in: weight and reps from the set before (or last time / the approved back-off reduction),
 // so a set is one tick. Whatever was typed or logged wins.
 const hist=p=>prev.get(ex(p)?.id)||[];
 const wOf=(p,i)=>{const l=logged(p,i);if(l.weight!=null)return l.weight;return suggestWeight(p,i,{prevWeight:i>0?wOf(p,i-1):null,topWeight:p.method==='top_backoff'&&i===1?wOf(p,0):null,history:hist(p).map(x=>x.weight),prescribed:ex(p)?.id===p.exercise_id?p.weight:null})};
 const rOf=(p,i)=>{const l=logged(p,i);if(l.reps!=null)return l.reps;const tg=targets(p);return suggestReps(tg[i],i,{prevReps:i>0?rOf(p,i-1):null,prevTarget:i>0?tg[i-1]:null,historyReps:hist(p)[i]?.reps})};
 const row=(p,i,target,warmup=false,hint='')=>{
  const l=logged(p,i);
  const weight=l.weight??(finished||warmup?'':wOf(p,i)??'');
  return `<div class="st-row" data-p="${p.id}" data-i="${i}" data-warm="${warmup?1:0}" dir="ltr" style="display:grid;grid-template-columns:1fr 1fr 1fr 48px;gap:8px;align-items:center;margin:8px 0"><span style="text-align:center;color:${warmup?'#ae792a':'#206b58'}"><b>${warmup?'W':''}${i+1}</b><small style="display:block" dir="${settings.lang==='he'?'rtl':'ltr'}">${esc(hint).replace(/\d+–\d+%?/g,(m)=>'\u2066'+m.replace('–','\u2060–\u2060')+'\u2069')}</small></span><input aria-label="kg" class="st-w" type="number" min="0" step="any" value="${esc(weight)}" placeholder="–" ${!started||finished?'disabled':''}><input aria-label="reps" class="st-r" type="number" min="0" step="1" value="${esc(l.reps??(finished?'':warmup?(/^\d+$/.test(target)?target:''):rOf(p,i)??''))}" placeholder="${esc(target)}" ${!started||finished?'disabled':''}><button class="set-check ${l.done?'on':''}" aria-label="Done" aria-pressed="${!!l.done}" ${!started||finished?'disabled':''}>${icon('check')}</button></div>`;
 };
 const mob=(p,phase='cooldown')=>{
  const range=String(p.notes||'').match(/(\d+–\d+) seconds/);const perSide=/per side/i.test(p.notes||'');const label=[p.reps,p.duration_sec?(range?range[1]+' s':mmss(p.duration_sec))+(perSide?' / side':''):''].filter(Boolean).join(' · ');
  const timers=p.duration_sec?(perSide?rest(p.duration_sec,'mob-'+p.id+'-left',L('צד שמאל','Left'))+rest(p.duration_sec,'mob-'+p.id+'-right',L('צד ימין','Right')):rest(p.duration_sec,'mob-'+p.id,phase==='prep'?L('טיימר','Timer'):L('מתיחה','Stretch'))):'';
  return `<div class="list-row st-mob-row"><button class="set-check st-mob" data-p="${p.id}" aria-pressed="${completed(p,0)}" ${!started||finished?'disabled':''}>${icon('check')}</button><div class="grow"><details><summary><b dir="ltr">${esc(ex(p)?.name||'')}</b> <bdi dir="ltr" class="small muted">${esc(label)}</bdi></summary><p class="small" dir="auto">${esc(p.notes||ex(p)?.notes||'')}</p></details>${timers}</div></div>`;
 };
 const warmRows=p=>{
  const wp=warm.find(w=>w.exercise_id===p.exercise_id&&w.method!=='mobility');
  if(!wp)return '';
  const squat=/squat/i.test(ex(p)?.name||'')&&p.method==='pyramid';
  const n=Math.max(squat?2:wp.sets||(/bench/i.test(ex(p)?.name||'')?3:1),[...by.values()].filter(l=>l.prescription_id===wp.id).reduce((m,l)=>Math.max(m,l.set_index+1),0),warmExtras[wp.id]||0);
  const reps=squat?['10','5']:String(wp.reps||'').split('/');
  
  const wr=warmupRange(wp);
  return `<h3 style="color:#ae792a" dir="ltr">Warm-up Sets | ${wr&&n>=wr[0]&&n<=wr[1]?wr[0]+'–'+wr[1]:n}</h3><b>${L('חימום מדורג לקראת עומס העבודה.','Gradual preparation for working loads.')}</b><p class="small">${L('התחל במשקל קל והעלה אותו בהדרגה, תוך הפחתת מספר החזרות והימנעות מעייפות.','Begin light and increase gradually without significant fatigue.')}</p>${labels()}${Array.from({length:n},(_,i)=>row(wp,i,reps[i]||reps[0]||'',true,i?L('↑ העלה משקל','↑ Increase'):L('משקל קל','Light'))).join('')} ${started&&!finished?`<button class="btn small secondary st-add-warm" data-p="${wp.id}" data-n="${n}">${L('הוספת סט חימום','Add warm-up set')}</button>`:''}`;
 };
 const instructions=(method)=>{const g=guide[method]||guide.straight;return `<b>${esc(L(g[0],g[2]))}</b><p class="small">${esc(L(g[1],g[3]))}</p>`;};
 const exerciseDetail=g=>{
  const p=g[0], target=targets(p);
  const title=g.map(q=>`<h2 dir="ltr" style="text-align:left">${esc(ex(q)?.name||'')}</h2><p class="small muted">${esc(ex(q)?.name_he||'')}</p>${String(q.reps).includes('/side')?`<p class="small">${L('חזרות לכל צד; סמן ביצוע לאחר שני הצדדים.','Reps per side; mark done after both sides.')}</p>`:''}`).join('');
  if(g.length>1)return title+g.map(warmRows).join('')+`<h3 dir="ltr" style="color:#206b58">Superset | ${esc(g.map(q=>setsText(q)).join(' + '))}</h3>`+instructions('superset')+Array.from({length:Math.max(...g.map(count))},(_,i)=>`<section style="background:var(--surface,#f3f4f0);padding:12px;border-radius:10px;margin:12px 0"><b>${L('סבב','Round')} ${i+1}</b>${g.filter(q=>i<count(q)).map(q=>`<h4 dir="ltr">${q===g[0]?'A1':'A2'} · ${esc(ex(q)?.name||'')}</h4>${labels()}${row(q,i,targets(q)[i])}${q===g[0]?`<p class="small muted">${L('מעבר ישיר לתרגיל הבא','Go directly to the next exercise')}</p>`:''}`).join('')}${rest(g.at(-1).rest_sec,'pair-'+i)}</section>`).join('');
  let content=title+warmRows(p);
  if(p.method==='top_backoff'){
   const top=completed(p,0)?logged(p,0).weight:null;
   content+=`<h3 dir="ltr" style="color:#206b58">Top Set | 1 × ${esc(target[0])}</h3><b>${L('סט עבודה כבד בטווח חזרות נמוך.','Heavy working set at low reps.')}</b><p class="small">${L('בחר משקל מאתגר המאפשר להשלים 3–5 חזרות בטכניקה נכונה ובשליטה מלאה, ללא הגעה לכשל.','Choose a challenging load with good technique and control, without failure.')}</p>${rest(p.rest_sec,'top')}${labels()}${row(p,0,target[0],false,L('סט כבד','Heavy'))}<h3 dir="ltr" style="color:#206b58">Back-off Sets | ${target.length-1} × ${esc(target[1]||'')}</h3><b>${L('הפחתת העומס והגדלת מספר החזרות לאחר הסט הכבד.','Reduce load and increase reps after the top set.')}</b><p class="small">${L('הפחת 10%–15% מהמשקל שביצעת ב־Top Set והשלם שלושה סטים מאתגרים בטכניקה נכונה.','Reduce the top-set load by 10–15% and complete the sets with good technique.')}</p><p id="st-backoff" class="small">${top>0?esc((top*.85).toFixed(1)+'–'+(top*.9).toFixed(1)+' kg'):''}</p>${rest(180,'backoff',L('מנוחה 2–3 דקות','Rest 2–3 min'))}${labels()}${target.slice(1).map((r,i)=>row(p,i+1,r,false,i?L('שמור או התאם','Maintain or adjust'):L('↓ הפחת 10–15%','↓ Reduce 10–15%'))).join('')}`;
  }else{
   content+=`<h3 dir="ltr" style="color:#206b58">${esc(methodNames[p.method]||'Straight Sets')} | ${esc(setsText(p))}</h3>${instructions(p.method)}${rest(p.rest_sec,'work',restRange(p)?t('rest')+' '+rangeText(restRange(p)):'')}${labels()}${target.map((r,i)=>row(p,i,r,false,p.method==='pyramid'?(i?L('↑ העלה משקל','↑ Increase'):L('משקל התחלתי','Initial load')):'')).join('')}`;
  }
  return content;
 };
 function draw(){
  const first=(ctx.profile?.display_name||'').trim().split(/\s+/)[0]||'';
  const name=/^(itai|itay|איתי)$/i.test(first)?'Itai':first;
  const progress=`<div class="sh-progress"><div class="bar"><i id="st-bar" style="width:${total?done()/total*100:0}%"></i></div><span id="st-count" class="small">${done()}/${total} ${L('סטים עיקריים','working sets')}</span></div>`;
  const timerLine=`<div class="row-actions" dir="ltr"><span id="st-clock">${timeText()}</span><button id="st-pause" class="btn small secondary">${icon(pausedAt?'play':'pause')}</button></div>`;
  main().innerHTML=`<header class="page-head"><a class="back" href="#training">${L('אימונים השבוע','This Week’s Workouts')}</a></header>`+(finished&&!reviewing?`<section class="session-hero st-hero" style="background:#206b58;color:white;text-align:center"><h1 dir="ltr">Well done${name?', '+esc(name):''}.</h1><p dir="ltr">${finishMessages[Math.abs(Math.floor(Date.parse(item.session.completed_at||item.date)/86400000))%8]}</p><p dir="ltr">${esc(item.template.name)}</p><div class="stat-row" dir="ltr"><div><small>Duration</small><b>${mmss(elapsed())}</b></div><div><small>Exercises</small><b>${doneEx()}/${work.length}</b></div><div><small>Sets</small><b>${done()}/${total}</b></div></div></section><section class="card" style="background:#f0e6ac;color:#3e432c"><h2 dir="ltr">Share Your Movement</h2><p dir="ltr">Capture the moment. Share your progress.</p><button class="btn block" style="background:#3e432c;color:white" id="st-share">Create your story</button><div id="st-share-panel" hidden></div></section><button id="st-review" class="btn secondary block">${L('צפייה בתרגילים שבוצעו','Review exercise logs')}</button><section class="card"><h2 dir="ltr">Post-Workout Reflection</h2>${reflectionQuestions.map(([k,he,en,ha,ea])=>`<fieldset style="border:0;padding:8px 0"><legend><b>${esc(L(he,en))}</b></legend>${L(ha,ea).map((a,i)=>`<label class="check-row"><input type="radio" name="${k}" value="${i}" ${item.session.run_log?.reflection?.[k]===i?'checked':''}> ${esc(a)}</label>`).join('')}</fieldset>`).join('')}<label class="field"><span>${L('סיכום אישי','Personal reflection')}</span><textarea id="st-note" rows="3">${esc(item.session.notes||'')}</textarea></label><button class="btn primary block" id="st-save-ref">${L('שמירת משוב','Save reflection')}</button><a class="btn secondary block" href="#training">${L('סיום ללא משוב','Finish without reflection')}</a></section>`:`<section class="session-hero st-hero" style="background:#206b58;color:white"><h1 dir="ltr" style="text-align:left">${esc(item.template.name)}</h1><p dir="ltr">${item.template.kind==='hybrid'?'Hybrid Training':'Strength Training'}</p>${finished?`<button id="st-summary" class="btn secondary block">${L('חזרה לסיכום','Back to summary')}</button>`:started?timerLine:`<button id="st-start" class="btn secondary block">${L('התחלת אימון','Start workout')}</button>`}<div class="stat-row" dir="ltr"><div><small>${L('משך משוער','Estimated')}</small><b>60 min</b></div><div><small>${L('תרגילים','Exercises')}</small><b>${work.length}</b></div><div><small>${L('סטים','Sets')}</small><b>${total}</b></div></div>${progress}</section>${selected<0?`<section class="card"><h2>${L('הכנה לתנועה','Movement preparation')}</h2>${mobility('prep').map(p=>mob(p,'prep')).join('')}</section><section class="card"><h2>${L('אימון עיקרי','Main workout')}</h2>${groups.map((g,i)=>`<button class="btn secondary block st-open" data-g="${i}" style="text-align:left;display:block;margin:8px 0"><b dir="ltr">${esc(g.map(p=>ex(p)?.name).join(' + '))}</b><small style="display:block" dir="ltr">${esc(methodNames[g[0].method]||'Straight Sets')} · ${g.length>1?Array.from({length:Math.max(...g.map(count))},(_,j)=>g.every(p=>j>=count(p)||completed(p,j))).filter(Boolean).length:g.reduce((a,p)=>a+targets(p).filter((_,j)=>completed(p,j)).length,0)}/${g.length>1?Math.max(...g.map(count)):g.reduce((a,p)=>a+count(p),0)}${g.length>1?' rounds':''}</small></button>`).join('')}</section><section class="card" id="st-cooldown"><h2>${L('שחרור ומוביליטי','Cooldown & mobility')}</h2>${mobility('cooldown').map(p=>mob(p,'cooldown')).join('')||'<p class="small muted">'+esc(t('blockPending'))+'</p>'}</section>${orphanCard}${started?`<button id="st-finish" class="btn primary block">${L('סיום אימון','Finish workout')}</button>`:''}`:`<section class="card"><button id="st-back" class="btn small secondary">${L('חזרה לאימון','Back to workout')}</button>${exerciseDetail(groups[selected])}<div class="row-actions"><button id="st-prev" class="btn secondary" ${selected===0?'disabled':''}>${L('תרגיל קודם','Previous')}</button>${selected===groups.length-1?`<button id="st-to-finish" class="btn primary">${L('לשחרור וסיום האימון','Cooldown & finish')}</button>`:`<button id="st-next" class="btn primary">${L('תרגיל הבא','Next')}</button>`}</div></section>`}`);
  bind();
 }
 const find=id=>tree.flatMap(bl=>bl.items).find(p=>p.id===id);
 // After a set is saved, the later sets of the same exercise that were neither ticked nor typed in follow it.
 const refill=p=>{if(!p||finished)return;main().querySelectorAll('.st-row[data-warm="0"]').forEach(el=>{if(el.dataset.p!==p.id||el.dataset.touched==='1'||el.querySelector('button')?.getAttribute('aria-pressed')==='true')return;const i=+el.dataset.i;if(logged(p,i).weight!=null||logged(p,i).reps!=null)return;const w=el.querySelector('.st-w'),r=el.querySelector('.st-r');w.value=wOf(p,i)??'';r.value=rOf(p,i)??''})};
 const on=(id,fn)=>document.getElementById(id)?.addEventListener('click',fn);
 function bind(){
  on('st-review',()=>{reviewing=true;selected=-1;draw()});
  on('st-summary',()=>{reviewing=false;selected=-1;draw()});
  on('st-start',async e=>{const button=e.currentTarget;button.disabled=true;try{if(item.session?.status==='skipped'){item.session=await data.save('workout_sessions',{...item.session,status:'in_progress',started_at:new Date().toISOString(),completed_at:null})}else await ensureSession(item);started=true;draw()}catch(err){toast(String(err.message||err),true);button.disabled=false}});
  on('st-pause',async()=>{await saving;if(pausedAt){pausedTotal+=Date.now()-pausedAt;pausedAt=0}else pausedAt=Date.now();storeClock();draw()});
  on('st-back',async()=>{await saving;selected=-1;draw()});
  on('st-prev',async()=>{await saving;selected--;draw()});
  on('st-next',async()=>{await saving;selected++;draw()});
  // The last exercise leads to the cooldown and the finish button (on the workout overview).
  on('st-to-finish',async()=>{await saving;selected=-1;draw();(document.getElementById('st-cooldown')||document.getElementById('st-finish'))?.scrollIntoView({block:'start'})});
  main().querySelectorAll('.st-open').forEach(el=>el.onclick=async()=>{try{await saving;selected=+el.dataset.g;draw()}catch{}});
  main().querySelectorAll('.st-add-warm').forEach(el=>el.onclick=async()=>{await saving;warmExtras[el.dataset.p]=+el.dataset.n+1;draw()});
  main().querySelectorAll('.st-row').forEach(el=>{
   const p=find(el.dataset.p),i=+el.dataset.i,w=el.querySelector('.st-w'),r=el.querySelector('.st-r'),btn=el.querySelector('button');
   const values=()=>({weight:numOrNull(w.value),reps:numOrNull(r.value)});
   const warmRow=el.dataset.warm==='1';
   w.oninput=r.oninput=()=>{el.dataset.touched='1'};
   const write=()=>{if(!w.checkValidity()||!r.checkValidity())return;save(p,i,values(),warmRow).then(()=>refill(p)).catch(()=>{})};
   w.onchange=()=>{write();if(p.method==='top_backoff'&&i===0){const d=document.getElementById('st-backoff');if(d)d.textContent=+w.value>0?(+w.value*.85).toFixed(1)+'–'+(+w.value*.9).toFixed(1)+' kg':''}};
   r.onchange=write;
   btn.onclick=async()=>{const d=btn.getAttribute('aria-pressed')!=='true';if(d&&!warmRow&&(r.value===''||!r.checkValidity()||!w.checkValidity())){toast(L('הזן חזרות שבוצעו','Enter actual reps'),true);return}if(warmRow&&(!r.checkValidity()||!w.checkValidity()))return;await save(p,i,{...values(),done:d},warmRow);if(!warmRow)refill(p);btn.setAttribute('aria-pressed',String(d));btn.classList.toggle('on',d);const bar=document.getElementById('st-bar'),txt=document.getElementById('st-count');if(bar)bar.style.width=(total?done()/total*100:0)+'%';if(txt)txt.textContent=done()+'/'+total+' '+L('סטים עיקריים','working sets')};
  });
  main().querySelectorAll('.st-mob').forEach(el=>el.onclick=async()=>{const d=el.getAttribute('aria-pressed')!=='true';await save(find(el.dataset.p),0,{done:d},true);el.setAttribute('aria-pressed',String(d))});
  main().querySelectorAll('.st-rest').forEach(el=>el.onclick=()=>{if(restKey===el.dataset.key&&restEnd){restPaused=Math.max(0,restEnd-Date.now());restEnd=0}else if(restKey===el.dataset.key&&restPaused){restEnd=Date.now()+restPaused;restPaused=0}else{restKey=el.dataset.key;restDuration=+el.dataset.sec;restEnd=Date.now()+restDuration*1000;restPaused=0}storeClock();tick()});
  main().querySelectorAll('.st-rest-reset').forEach(el=>el.onclick=()=>{if(restKey===el.dataset.key){restEnd=0;restPaused=0;restKey='';storeClock();tick()}});
  on('st-finish',async e=>{const button=e.currentTarget;button.disabled=true;try{await saving;const duration=elapsed();item.session=await data.save('workout_sessions',{...item.session,status:'completed',completed_at:new Date().toISOString(),run_log:{...(item.session.run_log||{}),workout_duration_sec:duration,reflection_version:reflectionVersion}});finished=true;started=false;restEnd=0;try{localStorage.removeItem(clockKey())}catch{}draw()}catch(err){toast(String(err.message||err),true);button.disabled=false}});
  on('st-save-ref',async()=>{const reflection={};for(const [k] of reflectionQuestions){const el=main().querySelector('input[name="'+k+'"]:checked');if(el)reflection[k]=+el.value}item.session=await data.save('workout_sessions',{...item.session,notes:document.getElementById('st-note').value,run_log:{...(item.session.run_log||{}),reflection,reflection_version:reflectionVersion}});toast(t('saved'));location.hash='#training'});
  on('st-share',()=>{const el=document.getElementById('st-share-panel');el.hidden=!el.hidden;if(!el.hidden&&!el.children.length)renderShare(el,{name:item.template.name,stats:[['Duration',mmss(elapsed())],['Exercises',String(doneEx())],['Sets',String(done())]]})});
 }
 function tick(){
  const el=document.getElementById('st-clock');if(el)el.textContent=timeText();
  if(restEnd&&Date.now()>=restEnd){restEnd=0;restPaused=0;storeClock();cue(true)}
  document.querySelectorAll('[data-rest-display]').forEach(el=>{el.textContent=el.dataset.restDisplay===restKey?(restEnd?mmss(Math.ceil((restEnd-Date.now())/1000)):restPaused?mmss(Math.ceil(restPaused/1000)):'') : ''});
 }
 clearInterval(strengthTicker);strengthTicker=setInterval(()=>{if(!document.getElementById('st-clock')&&!document.getElementById('st-start')){clearInterval(strengthTicker);return}tick()},250);
 draw();tick();
}

let guidedCleanup = () => {};
async function renderGuided(item) {
  guidedCleanup();
  const kind = item.template.kind,
    recovery = kind === 'recovery',
    intervals = kind === 'run_intervals',
    plan = item.plan || item.template.run_plan || {};
  let log = item.session?.run_log || {};
  const b = ctx.bundle;
  let active = false,
    finished = item.session?.status === 'completed',
    index = 0,
    end = 0,
    left = 0,
    paused = false,
    muted = false,
    timerId,
    gpsId,
    points = Array.isArray(log.phone_route) ? log.phone_route : [],
    elapsed = 0,
    begun = 0,
    segmentsDone = [],
    mode = log.recovery_mode || '',
    saveBusy = false,
    lastCue = '',
    gpsState = 'off';
  const linked = (await data.list('integrations', { athlete_id: data.userId(), provider: 'garmin' }).catch(() => [])).some(
    (x) => x.status === 'connected',
  );
  const activity = item.session
    ? (await data.list('activities', { athlete_id: data.userId(), matched_session_id: item.session.id }, '-start_time').catch(() => []))[0]
    : null;
  const easy = kind === 'run_easy';
  if (activity && (intervals || easy)) finished = true;
  const flow = recovery ? workoutTree(b, item.template.id).flatMap((x) => x.items) : [];
  const seg = (name, he, sec, phase = 'warmup') => ({ name, he, sec, phase });
  // Pace text kept left-to-right inside Hebrew ("4:30–4:45/km", never reversed).
  const paceTxt = (p) => (p ? '\u2066' + String(p).replace(/\s*\/\s*km$/i, '').replace('–', '\u2060–\u2060') + '/km\u2069' : '');
  const paceRange = (() => {
    const m = /(\d+):(\d{2})\s*[–-]\s*(\d+):(\d{2})/.exec(plan.pace || '');
    return m ? [+m[1] * 60 + +m[2], +m[3] * 60 + +m[4]] : null;
  })();
  const prep = intervals
    ? [
        seg('Joint Mobility', L('הנעת מפרקים', 'Move each joint gently'), 120),
        seg('Easy Jog', L('ריצה קלה בקצב נוח', 'Easy, comfortable pace'), 420),
        seg('Leg Swings', L('8 לכל כיוון', '8 each direction'), 0),
        seg('A-Skip', L('2 × 15 מטר', '2 × 15 m'), 0),
        ...Array.from({ length: 3 }, (_, i) => seg('Stride ' + (i + 1), L('האצה מבוקרת', 'Controlled acceleration'), 15)),
      ]
    : [
        seg('Joint Mobility', L('הנעת מפרקים', 'Move each joint gently'), 120),
        seg('Hip Hinge to Deep Squat', L('8 חזרות', '8 reps'), 0),
        seg('Leg Swings', L('8 לכל כיוון', '8 each direction'), 0),
        seg('Easy Jog', L('ריצה קלה', 'Easy jog'), 180),
      ];
  const cool = [
    seg(intervals ? 'Easy Jog / Walk' : 'Walk', L('האט את הקצב בהדרגה', 'Slow down gradually'), intervals ? 300 : 180, 'cooldown'),
    ...(!intervals ? [seg('Ankle Mobility', L('8 לכל צד', '8 each side'), 0, 'cooldown')] : []),
    seg('Calf Stretch — left', L('30 שניות', '30 sec'), 30, 'cooldown'),
    seg('Calf Stretch — right', L('30 שניות', '30 sec'), 30, 'cooldown'),
    seg('Hip Flexor Mobility', L('6 לכל צד', '6 each side'), 0, 'cooldown'),
    seg('Hamstring Mobility', L('6 לכל צד', '6 each side'), 0, 'cooldown'),
  ];
  const work = intervals
    ? plan.weekPending
      ? []
      : Array.from({ length: plan.intervals || 0 }, (_, i) => [
          { ...seg('Run Fast · ' + (i + 1) + ' / ' + plan.intervals, L('יעד', 'Target') + ' ' + (paceTxt(plan.pace) || L('לפי התוכנית', 'as planned')), plan.work_sec, 'work'), n: i + 1 },
          ...(i + 1 < plan.intervals ? [seg('Recover', L('האט את הקצב והסדר את הנשימה', 'Slow down and settle your breathing'), plan.recovery_sec, 'recovery')] : []),
        ]).flat()
    : [
        seg(
          'Easy Run',
          L(
            'שמור על קצב המאפשר שיחה; קצב משוער \u20666:30\u2060–\u20607:15\u2069 לק״מ. העצימות חשובה מהקצב; האט או עבור להליכה לפי הצורך.',
            'Keep a pace you can talk at; about \u20666:30\u2060–\u20607:15 /km\u2069. Effort matters more than pace; slow down or walk as needed.',
          ),
          (plan.main_min || 0) * 60,
          'main',
        ),
      ];
  const recoveryStages = (m) =>
    m === 'mobility'
      ? flow.map((p) => seg(p.exercise?.name || '', (p.reps || '') + ' ' + (p.exercise?.notes || ''), p.duration_sec || 0, 'mobility'))
      : [seg('Active Recovery', '20–40 min · easy activity', 0, 'mobility')];
  let stages = [...prep, ...work, ...cool];
  // An active run survives closing or reloading the app: its clock state is kept on this device until it ends.
  const stateKey = () => 'movement-guided:' + data.userId() + ':' + (item.session?.id || '');
  let lastSave = 0;
  const saveState = () => {
    if (!active || finished || !item.session) return;
    lastSave = Date.now();
    try {
      localStorage.setItem(stateKey(), JSON.stringify({ index, end, left, paused, elapsed, begun, segmentsDone, points, mode, muted, lastCue, count: stages.length }));
    } catch {}
  };
  const clearState = () => {
    try {
      localStorage.removeItem(stateKey());
    } catch {}
  };
  if (item.session?.status === 'in_progress' && !finished) {
    let st = null;
    try {
      st = JSON.parse(localStorage.getItem(stateKey()) || 'null');
    } catch {}
    if (st && recovery && st.mode && st.mode !== 'rest') stages = recoveryStages(st.mode);
    if (st && st.count === stages.length && st.index < stages.length) {
      ({ index, end, left, paused, elapsed, begun, segmentsDone, points, mode, muted, lastCue } = st);
      active = true;
    }
  }
  const key = () => 'movement-source:' + data.userId();
  let source = localStorage.getItem(key()) || (linked ? 'garmin' : 'manual');
  if (source === 'garmin' && !linked) source = 'manual';
  const speak = (s) => {
    if (muted) return;
    try {
      const u = new SpeechSynthesisUtterance(s);
      u.lang = settings.lang === 'he' ? 'he-IL' : 'en-US';
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch {}
  };
  const dist = (a, b) => {
    const rad = Math.PI / 180,
      d = (b.lat - a.lat) * rad,
      e = (b.lon - a.lon) * rad,
      h = Math.sin(d / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(e / 2) ** 2;
    return 6371000 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
  };
  const distance = () => points.reduce((n, p, i) => n + (i && !p.break ? dist(points[i - 1], p) : 0), 0);
  const stopGps = () => {
    if (gpsId != null) navigator.geolocation.clearWatch(gpsId);
    gpsId = null;
  };
  let newTrack = true;
  const startGps = () => {
    if (recovery || source !== 'phone' || !navigator.geolocation) return;
    newTrack = true;
    gpsState = 'searching';
    gpsId = navigator.geolocation.watchPosition(
      (p) => {
        if (!active || paused || p.coords.accuracy > 40) return;
        gpsState = 'ready';
        const q = { lat: p.coords.latitude, lon: p.coords.longitude, t: p.timestamp, phase: stages[index]?.phase, break: newTrack };
        const last = points.at(-1);
        if (newTrack || !last || (q.t > last.t && dist(last, q) > 3 && dist(last, q) / Math.max(1, (q.t - last.t) / 1000) < 12)) {
          points.push(q);
          newTrack = false;
        }
      },
      (err) => {
        gpsState = err.code === 1 ? 'denied' : 'unavailable';
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 },
    );
  };
  const gpsLabel = () =>
    ({
      off: L('כבוי', 'off'),
      searching: L('מחפש…', 'searching…'),
      ready: L('פעיל', 'on'),
      denied: L('אין הרשאה — ממשיכים ללא מיקום; אפשר לשנות בהגדרות המכשיר', 'permission denied — continuing without location; you can change it in device settings'),
      unavailable: L('לא זמין — ממשיכים ללא מיקום', 'unavailable — continuing without location'),
    })[gpsState] || gpsState;
  const stop = () => {
    clearInterval(timerId);
    stopGps();
    keepAwake(false);
    try {
      speechSynthesis.cancel();
    } catch {}
  };
  guidedCleanup = stop;
  const routeSvg = (pts) => {
    if (pts.length < 2) return '<p class="muted small">' + L('אין מסלול זמין עדיין.', 'No route recorded yet.') + '</p>';
    const xs = pts.map((p) => p.lon),
      ys = pts.map((p) => p.lat),
      x0 = Math.min(...xs),
      y0 = Math.min(...ys),
      dx = Math.max(...xs) - x0 || 0.00001,
      dy = Math.max(...ys) - y0 || 0.00001;
    return (
      '<svg viewBox="0 0 320 200" width="100%" style="background:#e9ede5;border-radius:12px">' +
      pts
        .slice(1)
        .map((p, i) => {
          const a = pts[i];
          return p.break
            ? ''
            : '<line x1="' +
                (15 + ((a.lon - x0) / dx) * 290) +
                '" y1="' +
                (185 - ((a.lat - y0) / dy) * 170) +
                '" x2="' +
                (15 + ((p.lon - x0) / dx) * 290) +
                '" y2="' +
                (185 - ((p.lat - y0) / dy) * 170) +
                '" stroke="' +
                (p.phase === 'work' || p.phase === 'main' ? '#206b58' : p.phase === 'recovery' ? '#629bc3' : '#a2a79b') +
                '" stroke-width="3" stroke-linecap="round"/>';
        })
        .join('') +
      '</svg>'
    );
  };
  const summaryStats = () => {
    const dur = activity?.duration_sec ?? log.workout_duration_sec ?? elapsed;
    const m = activity?.distance_m ?? (points.length > 1 ? distance() : log.distance_km != null ? log.distance_km * 1000 : null);
    // A manual distance on an aerobic run is the main run's: its pace is over the timed main part, not the whole workout.
    const mainSec = kind === 'run_easy' && !activity && points.length < 2 ? (log.segments || []).find((x) => x.phase === 'main')?.duration_sec : null;
    const pace =
      activity?.avg_pace_sec_km ??
      (kind === 'run_easy' && !activity && points.length < 2 ? (m > 0 && mainSec > 0 ? mainSec / (m / 1000) : null) : m > 0 && dur > 0 ? dur / (m / 1000) : null);
    return [
      ['Distance', m != null ? (m / 1000).toFixed(2) + ' km' : '—'],
      ['Duration', mmss(dur)],
      ['Avg. Pace', pace != null ? mmss(pace) + ' /km' : '—'],
    ];
  };
  let similar = [];
  if (easy && activity) {
    const prev = (await data.list('workout_sessions', { athlete_id: data.userId(), workout_id: item.template.id }).catch(() => [])).filter(
      (x) => x.id !== item.session?.id,
    );
    const ids = new Set(prev.map((x) => x.id));
    similar = (await data.list('activities', { athlete_id: data.userId() }, '-start_time').catch(() => []))
      .filter((a) => ids.has(a.matched_session_id) && a.start_time < activity.start_time)
      .slice(0, 3)
      .map((a) => ({
        date: a.local_date || String(a.start_time).slice(0, 10),
        dur: a.duration_sec ?? null,
        pace: a.avg_pace_sec_km ?? (a.distance_m > 0 && a.duration_sec ? Math.round(a.duration_sec / (a.distance_m / 1000)) : null),
        hr: a.avg_hr ?? null,
      }));
  }
  if (intervals && activity) {
    const prev = (await data.list('workout_sessions', { athlete_id: data.userId(), workout_id: item.template.id }).catch(() => [])).filter(
      (x) => x.id !== item.session?.id,
    );
    const byId = new Map(prev.map((x) => [x.id, x]));
    similar = (await data.list('activities', { athlete_id: data.userId() }, '-start_time').catch(() => []))
      .filter((a) => byId.has(a.matched_session_id) && a.start_time < activity.start_time)
      .slice(0, 3)
      .map((a) => {
        const sess = byId.get(a.matched_session_id);
        const st = intervalStats(a, planOf(b, item.template, sess.original_date || sess.scheduled_date) || plan);
        const ps = st.reps.map((r) => r.pace_sec_km).filter((x) => x != null),
          hs = st.reps.map((r) => r.avg_hr).filter((x) => x != null);
        return {
          date: a.local_date || String(a.start_time).slice(0, 10),
          reps: st.reps.length,
          pace: ps.length ? Math.round(ps.reduce((x, y) => x + y, 0) / ps.length) : null,
          hr: hs.length ? Math.round(hs.reduce((x, y) => x + y, 0) / hs.length) : null,
        };
      });
  }
  const head = () => '<header class="page-head"><a class="back" href="#training">' + L('אימונים השבוע', 'This Week’s Workouts') + '</a></header>';
  const minTxt = (m) => L(m + ' דק׳', m + ' min');
  const section = (title, sub, ss) =>
    `<section class="card gd-sec"><h2>${title}</h2>${sub ? `<p class="small">${sub}</p>` : ''}${ss.length ? `<details><summary class="small">${L('פירוט השלבים', 'Step by step')}</summary>${list(ss)}</details>` : ''}</section>`;
  const list = (ss) =>
    ss
      .map(
        (s) =>
          '<div class="list-row"><b dir="ltr">' +
          esc(s.name) +
          '</b><span class="grow small"' +
          (s.auto ? ' dir="auto"' : '') +
          '>' +
          esc(s.he) +
          '</span><span>' +
          (s.sec ? mmss(s.sec) : '✓') +
          '</span></div>',
      )
      .join('');
  function draw() {
    if (finished) {
      const recMode = log.recovery_mode || '';
      const stats = recovery
        ? [
            ['Recovery', { active: 'Active Recovery', mobility: 'Mobility Flow', rest: 'Full Rest' }[recMode] || '—'],
            ...(recMode !== 'rest' ? [['Duration', mmss(activity?.duration_sec ?? log.workout_duration_sec ?? elapsed)]] : []),
          ]
        : summaryStats(),
        actual = activity && intervals ? intervalStats(activity, plan) : null;
      const segs = item.session?.run_log?.segments || [];
      const planned = plan.intervals || 0;
      const repPaces = (actual?.reps || []).map((r) => r.pace_sec_km).filter((x) => x != null);
      const timerWork = segs.filter((x) => x.phase === 'work');
      const doneReps = timerWork.length ? timerWork.filter((x) => x.complete).length : actual ? actual.reps.length : 0;
      const inTarget = paceRange && repPaces.length ? repPaces.filter((x) => x >= paceRange[0] && x <= paceRange[1]).length : null;
      const workActual = timerWork.length
        ? timerWork.reduce((a, x) => a + (x.duration_sec || 0), 0)
        : actual?.reps.length
          ? actual.reps.reduce((a, r) => a + (r.duration_sec || 0), 0)
          : null;
      const avgPace = repPaces.length ? Math.round(repPaces.reduce((a, x) => a + x, 0) / repPaces.length) : null;
      const hrDrops = (actual?.reps || []).some((r) => r.hr_drop != null);
      const waiting = !activity && linked && (log.source || source) === 'garmin';
      const row = (k, v, id = '') => `<div class="list-row"${id ? ` id="${id}"` : ''}><span class="grow">${k}</span><b dir="ltr">${v}</b></div>`;
      const paceChart = (reps) => {
        const ps = reps.filter((r) => r.pace_sec_km != null);
        if (!ps.length) return '';
        const vals = ps.map((r) => r.pace_sec_km).concat(paceRange || []);
        const lo = Math.min(...vals) - 10,
          hi = Math.max(...vals) + 10,
          W = 340,
          H = 150,
          y = (v) => 14 + ((v - lo) / (hi - lo)) * (H - 34),
          x = (i) => 30 + (ps.length > 1 ? (i / (ps.length - 1)) * (W - 50) : (W - 50) / 2);
        return `<svg class="chart" id="gd-pace-chart" viewBox="0 0 ${W} ${H}" width="100%" dir="ltr" role="img" aria-label="${esc(L('קצב לכל אינטרוול מול טווח היעד', 'Pace per interval against the target range'))}">${
          paceRange
            ? `<rect class="target-band" x="22" y="${y(paceRange[0])}" width="${W - 34}" height="${Math.max(2, y(paceRange[1]) - y(paceRange[0]))}" fill="var(--run)" opacity="0.14"/><text x="${W - 4}" y="${y(paceRange[0]) - 3}" text-anchor="end" font-size="10" fill="currentColor">${mmss(paceRange[0])}–${mmss(paceRange[1])}</text>`
            : ''
        }<polyline fill="none" stroke="var(--run)" stroke-width="2" points="${ps.map((r, i) => x(i) + ',' + y(r.pace_sec_km)).join(' ')}"/>${ps
          .map(
            (r, i) =>
              `<circle class="rep-dot" cx="${x(i)}" cy="${y(r.pace_sec_km)}" r="4" fill="var(--run)"/><text x="${x(i)}" y="${H - 4}" text-anchor="middle" font-size="10" fill="currentColor">${r.n}</text>`,
          )
          .join('')}</svg><p class="small muted">${L('נקודה גבוהה יותר = מהיר יותר. הפס: טווח היעד.', 'Higher dot = faster. Band: target range.')}</p>`;
      };
      const facts = [];
      if (intervals) {
        facts.push(L(`הושלמו ${doneReps} מתוך ${planned} אינטרוולים.`, `Completed ${doneReps} of ${planned} intervals.`));
        if (inTarget != null)
          facts.push(L(`${inTarget} מתוך ${repPaces.length} אינטרוולים שנמדדו בטווח היעד ${paceTxt(plan.pace)}.`, `${inTarget} of ${repPaces.length} measured intervals within the target ${paceTxt(plan.pace)}.`));
        if (actual?.spread_sec != null) facts.push(L(`פער בין האינטרוול המהיר לאיטי: ${mmss(actual.spread_sec)} לק״מ.`, `Gap between the fastest and slowest interval: ${mmss(actual.spread_sec)} /km.`));
        if (avgPace != null && similar[0]?.pace != null)
          facts.push(L(`קצב עבודה ממוצע ${mmss(avgPace)} לק״מ; באימון הדומה הקודם ${mmss(similar[0].pace)} לק״מ.`, `Average work pace ${mmss(avgPace)} /km; previous similar session ${mmss(similar[0].pace)} /km.`));
        if (!activity) facts.push(waiting ? L('קצב ודופק יופיעו לאחר סנכרון השעון.', 'Pace and heart rate will appear after the watch syncs.') : L('אין קצב מדוד לריצה הזו.', 'No measured pace for this run.'));
      }
      const intervalCards =
        `<section class="card" id="gd-goals"><h2 dir="ltr">Workout Goals</h2>` +
        row(L('אינטרוולים שהושלמו', 'Intervals completed'), `${doneReps}/${planned}`, 'gd-goal-done') +
        row(L('בטווח קצב היעד', 'Within target pace'), inTarget != null ? `${inTarget}/${repPaces.length}` : '—', 'gd-goal-target') +
        row(L('זמן עבודה בפועל / מתוכנן', 'Work time actual / planned'), `${workActual != null ? mmss(workActual) : '—'} / ${mmss(planned * (plan.work_sec || 0))}`, 'gd-goal-work') +
        row(L('קצב עבודה ממוצע', 'Average work pace'), avgPace != null ? mmss(avgPace) + ' /km' : '—', 'gd-goal-pace') +
        row(L('דופק ממוצע / מרבי', 'Avg / max HR'), activity?.avg_hr != null || activity?.max_hr != null ? `${activity.avg_hr ?? '—'} / ${activity.max_hr ?? '—'}` : '—', 'gd-goal-hr') +
        (actual?.recovery_hr != null ? row(L('ירידת דופק אחרי 60 שנ׳', 'HR drop after 60 s'), '−' + actual.recovery_hr, 'gd-goal-drop') : '') +
        (waiting ? `<p class="notice" id="gd-waiting">${L('ממתין ל-Garmin — הנתונים יתווספו לאחר סנכרון. אפשר לשמור כבר עכשיו.', 'Waiting for Garmin — data will be added after sync. You can save now.')}</p>` : '') +
        `<p class="small">${L('מקור', 'Source')}: ${activity ? 'Garmin / activity' : points.length > 1 ? 'Phone GPS' : 'Timer / manual'}</p></section>`;
      // Aerobic: main part from the app's timer; pace/HR only from a real source (watch series in the main window,
      // phone GPS points tagged main, or a manual distance over the timed main part). Otherwise the whole run, labelled.
      const mainSeg = segs.find((x) => x.phase === 'main');
      const mainActual = mainSeg?.duration_sec ?? null;
      const aero = (() => {
        if (!easy) return null;
        const speedPace = (ps) => (ps.length ? Math.round(1000 / (ps.reduce((a, x) => a + 1000 / x, 0) / ps.length)) : null);
        const mean = (xs) => (xs.length ? Math.round(xs.reduce((a, x) => a + x, 0) / xs.length) : null);
        if (activity) {
          const ser = (activity.series || []).filter((x) => x[0] != null);
          if (mainSeg?.t && mainActual > 0 && ser.length) {
            const t0 = Date.parse(activity.start_time),
              from = (mainSeg.t - mainActual * 1000 - t0) / 1000,
              to = (mainSeg.t - t0) / 1000;
            const win = ser.filter((x) => x[0] >= from && x[0] <= to);
            if (win.length >= 2 && win.at(-1)[0] - win[0][0] >= mainActual * 0.5)
              return { scope: 'main', from, to, pace: speedPace(win.map((x) => x[2]).filter((x) => x > 0)), hr: mean(win.map((x) => x[1]).filter((x) => x > 0)) };
          }
          return {
            scope: 'whole',
            pace: activity.avg_pace_sec_km ?? (activity.distance_m > 0 && activity.duration_sec ? Math.round(activity.duration_sec / (activity.distance_m / 1000)) : null),
            hr: activity.avg_hr ?? null,
          };
        }
        const mp = points.filter((x) => x.phase === 'main');
        if (mp.length > 1 && mainActual > 0) {
          const d = mp.reduce((n, x, i) => n + (i && !x.break ? dist(mp[i - 1], x) : 0), 0);
          return { scope: 'main', pace: d > 0 ? Math.round(mainActual / (d / 1000)) : null, hr: null, source: 'gps' };
        }
        if (log.distance_km > 0 && mainActual > 0) return { scope: 'main', pace: Math.round(mainActual / log.distance_km), hr: null, source: 'manual' };
        return { scope: 'none', pace: null, hr: null };
      })();
      const scopeTxt = (a) => (a?.scope === 'whole' ? L(' (כל הריצה)', ' (whole run)') : '');
      const aeroChart = (a) => {
        const ser = (a.series || []).filter((x) => x[0] != null && (x[1] > 0 || x[2] > 0));
        if (ser.length < 2) return '';
        const W = 340,
          H = 170,
          PL = 8,
          PR = 30,
          PT = 14,
          PB = 22,
          end = Math.max(...ser.map((x) => x[0]), 1),
          X = (v) => PL + (v / end) * (W - PL - PR);
        const line = (i, cls, invert) => {
          const vs = ser.filter((x) => x[i] > 0);
          if (vs.length < 2) return '';
          const lo = Math.min(...vs.map((x) => x[i])),
            hi = Math.max(...vs.map((x) => x[i])) || lo + 1,
            Y = (v) => PT + ((invert ? v - lo : hi - v) / (hi - lo || 1)) * (H - PT - PB);
          return `<polyline class="${cls}" fill="none" points="${vs.map((x) => X(x[0]).toFixed(1) + ',' + Y(x[i]).toFixed(1)).join(' ')}"/>`;
        };
        const band = aero?.scope === 'main' && aero.from != null ? `<rect class="main-band" x="${X(Math.max(0, aero.from))}" y="${PT}" width="${Math.max(2, X(Math.min(end, aero.to)) - X(Math.max(0, aero.from)))}" height="${H - PT - PB}" fill="var(--run)" opacity="0.1"/>` : '';
        return `<figure class="run-chart" id="gd-aero-chart"><svg class="chart" viewBox="0 0 ${W} ${H}" dir="ltr" role="img" aria-label="${esc(L('קצב ודופק על אותו ציר זמן', 'Pace and heart rate on one timeline'))}">${band}<line class="axis" x1="${PL}" y1="${H - PB}" x2="${W - PR}" y2="${H - PB}"/>${line(2, 'pace-line', true).replace('<polyline', '<polyline stroke="var(--run)" stroke-width="2"')}${line(1, 'hr-line', false)}<text class="tick" x="${PL}" y="${H - 6}">0′</text><text class="tick" x="${W - PR}" y="${H - 6}" text-anchor="end">${Math.round(end / 60)}′</text></svg><figcaption class="legend"><span><i class="key" style="background:var(--run)"></i>${esc(L('קצב (למעלה = מהיר יותר)', 'Pace (up = faster)'))}</span><span><i class="key hr"></i>${esc(t('hrLine'))}</span>${band ? `<span>${esc(L('רקע: החלק העיקרי', 'Shaded: main part'))}</span>` : ''}</figcaption></figure>`;
      };
      if (easy) {
        facts.push(
          mainActual != null
            ? L(`החלק העיקרי: ${mmss(mainActual)} מתוך ${mmss((plan.main_min || 0) * 60)} מתוכננות.`, `Main run: ${mmss(mainActual)} of ${mmss((plan.main_min || 0) * 60)} planned.`)
            : L(`החלק העיקרי לא תועד בטיימר; מתוכננות ${plan.main_min || 0} דק׳.`, `The main run was not timed in the app; ${plan.main_min || 0} min planned.`),
        );
        if (aero.pace != null || aero.hr != null)
          facts.push(
            L(
              `קצב ממוצע ${aero.pace != null ? mmss(aero.pace) + ' לק״מ' : '—'}, דופק ממוצע ${aero.hr ?? '—'}${scopeTxt(aero)}.`,
              `Average pace ${aero.pace != null ? mmss(aero.pace) + ' /km' : '—'}, average heart rate ${aero.hr ?? '—'}${scopeTxt(aero)}.`,
            ),
          );
        if (activity?.elevation_gain_m != null) facts.push(L(`טיפוס מצטבר ${Math.round(activity.elevation_gain_m)} מ׳.`, `Elevation gain ${Math.round(activity.elevation_gain_m)} m.`));
        if (similar[0]) {
          const x = similar[0];
          facts.push(
            L(
              `בריצה הקודמת של אותו אימון (${fmtDate(x.date)}): ${x.dur != null ? mmss(x.dur) : '—'}, ${x.pace != null ? mmss(x.pace) + ' לק״מ' : '—'}, דופק ${x.hr ?? '—'} (כל הריצה).`,
              `Previous run of this workout (${fmtDate(x.date)}): ${x.dur != null ? mmss(x.dur) : '—'}, ${x.pace != null ? mmss(x.pace) + ' /km' : '—'}, HR ${x.hr ?? '—'} (whole run).`,
            ),
          );
        }
        if (aero.pace == null && aero.hr == null)
          facts.push(waiting ? L('קצב ודופק יופיעו לאחר סנכרון השעון.', 'Pace and heart rate will appear after the watch syncs.') : L('אין קצב או דופק מדודים לריצה הזו.', 'No measured pace or heart rate for this run.'));
      }
      const aeroCards = easy
        ? `<section class="card" id="gd-goals"><h2 dir="ltr">Workout Goals</h2>` +
          row(L('חלק עיקרי בפועל / מתוכנן', 'Main run actual / planned'), `${mainActual != null ? mmss(mainActual) : '—'} / ${mmss((plan.main_min || 0) * 60)}`, 'gd-goal-main') +
          row(L('קצב ממוצע', 'Average pace') + scopeTxt(aero), aero.pace != null ? mmss(aero.pace) + ' /km' : '—', 'gd-goal-pace') +
          row(L('דופק ממוצע', 'Average HR') + scopeTxt(aero), aero.hr ?? '—', 'gd-goal-hr') +
          row(L('דופק מרבי', 'Max HR'), activity?.max_hr ?? '—', 'gd-goal-max') +
          (activity?.elevation_gain_m != null ? row(L('טיפוס מצטבר', 'Elevation gain'), Math.round(activity.elevation_gain_m) + ' m', 'gd-goal-elev') : '') +
          (aero.scope === 'whole' ? `<p class="small muted" id="gd-whole-note">${L('החלק העיקרי לא תועד בטיימר של האפליקציה, ולכן הקצב והדופק הם של כל הריצה.', 'The main part was not timed in the app, so pace and heart rate cover the whole run.')}</p>` : '') +
          (waiting ? `<p class="notice" id="gd-waiting">${L('ממתין ל-Garmin — הנתונים יתווספו לאחר סנכרון. אפשר לשמור כבר עכשיו.', 'Waiting for Garmin — data will be added after sync. You can save now.')}</p>` : '') +
          `<p class="small">${L('מקור', 'Source')}: ${activity ? 'Garmin / activity' : aero.source === 'gps' || points.length > 1 ? 'Phone GPS' : aero.source === 'manual' ? L('טיימר + מרחק ידני', 'Timer + manual distance') : 'Timer / manual'}</p></section>`
        : '';
      const aeroAnalysis = easy
        ? activity
          ? aeroChart(activity) +
            `<h3>${L('השוואה לריצות קודמות של אותו אימון', 'Compared with earlier runs of this workout')}</h3>${
              similar.length
                ? `<div class="table-wrap"><table class="items" dir="ltr" id="gd-similar"><thead><tr><th>${L('תאריך', 'Date')}</th><th>${L('משך', 'Duration')}</th><th>${esc(t('pace'))}</th><th>${esc(t('avgHr'))}</th></tr></thead><tbody><tr><td>${L('היום', 'This run')}</td><td>${activity.duration_sec ? mmss(activity.duration_sec) : '–'}</td><td>${(activity.avg_pace_sec_km ?? (activity.distance_m > 0 && activity.duration_sec ? Math.round(activity.duration_sec / (activity.distance_m / 1000)) : null)) != null ? mmss(activity.avg_pace_sec_km ?? Math.round(activity.duration_sec / (activity.distance_m / 1000))) : '–'}</td><td>${activity.avg_hr ?? '–'}</td></tr>${similar.map((x) => `<tr><td>${esc(fmtDate(x.date))}</td><td>${x.dur != null ? mmss(x.dur) : '–'}</td><td>${x.pace != null ? mmss(x.pace) : '–'}</td><td>${x.hr ?? '–'}</td></tr>`).join('')}</tbody></table></div><p class="small muted">${L('ערכים של כל הריצה, לעיון בלבד — תנאים שונים משנים קצב ודופק.', 'Whole-run values, for reference only — conditions change pace and heart rate.')}</p>`
                : `<p class="small muted">${L('אין עדיין ריצה קודמת של אותו אימון עם נתוני שעון.', 'No earlier run of this workout with watch data yet.')}</p>`
            }`
          : `<p>${L('נתוני שעון עדיין אינם זמינים.', 'Watch data is not available yet.')}</p>`
        : '';
      const analysis = easy
        ? aeroAnalysis
        : activity
        ? (intervals ? paceChart(actual.reps) : '') +
          (actual?.spread_sec != null ? `<p class="small" id="gd-spread">${L('פער מהיר–איטי', 'Fast–slow gap')}: <bdi dir="ltr">${mmss(actual.spread_sec)} /km</bdi></p>` : '') +
          runChart(activity) +
          (actual?.reps?.length
            ? `<div class="table-wrap"><table class="items" dir="ltr" id="watch-intervals"><thead><tr><th>#</th><th>${esc(t('pace'))}</th><th>${esc(t('distanceM'))}</th><th>${esc(t('avgHr'))}</th><th>${esc(t('maxHr'))}</th>${hrDrops ? `<th>${esc(t('hrDrop'))}</th>` : ''}</tr></thead><tbody>${actual.reps
                .map(
                  (r) =>
                    `<tr${paceRange && r.pace_sec_km != null && r.pace_sec_km >= paceRange[0] && r.pace_sec_km <= paceRange[1] ? ' class="in-target"' : ''}><td>${r.n}</td><td>${r.pace_sec_km ? mmss(r.pace_sec_km) : '–'}</td><td>${r.distance_m ?? '–'}</td><td>${r.avg_hr ?? '–'}</td><td>${r.max_hr ?? '–'}</td>${hrDrops ? `<td>${r.hr_drop != null ? '−' + r.hr_drop : '–'}</td>` : ''}</tr>`,
                )
                .join('')}</tbody></table></div>${hrDrops ? `<p class="small muted">${esc(t('recoveryHint'))}</p>` : ''}`
            : '') +
          (intervals
            ? `<h3>${L('השוואה לאימונים דומים', 'Compared with similar sessions')}</h3>${
                similar.length
                  ? `<div class="table-wrap"><table class="items" dir="ltr" id="gd-similar"><thead><tr><th>${L('תאריך', 'Date')}</th><th>#</th><th>${esc(t('pace'))}</th><th>${esc(t('avgHr'))}</th></tr></thead><tbody><tr><td>${L('היום', 'This run')}</td><td>${actual.reps.length}</td><td>${avgPace != null ? mmss(avgPace) : '–'}</td><td>${(() => {
                      const hs = actual.reps.map((r) => r.avg_hr).filter((x) => x != null);
                      return hs.length ? Math.round(hs.reduce((a, x) => a + x, 0) / hs.length) : '–';
                    })()}</td></tr>${similar.map((x) => `<tr><td>${esc(fmtDate(x.date))}</td><td>${x.reps}</td><td>${x.pace != null ? mmss(x.pace) : '–'}</td><td>${x.hr ?? '–'}</td></tr>`).join('')}</tbody></table></div>`
                  : `<p class="small muted">${L('אין עדיין אימון דומה קודם עם נתוני שעון.', 'No earlier similar session with watch data yet.')}</p>`
              }`
            : '')
        : `<p>${L('נתוני שעון עדיין אינם זמינים.', 'Watch data is not available yet.')}</p>`;
      const runCards = !recovery
        ? (intervals
            ? intervalCards
            : easy
              ? aeroCards
              : `<section class="card"><h2 dir="ltr">Workout Goals</h2><p>${L('זמן ריצה מתוכנן', 'Planned run time')}: ${plan.main_min || 0} ${L('דקות', 'min')}</p>${waiting ? `<p>${L('ממתין ל-Garmin — הנתונים יתווספו לאחר סנכרון.', 'Waiting for Garmin — data will be added after sync.')}</p>` : ''}<p class="small">${L('מקור', 'Source')}: ${activity ? 'Garmin / activity' : points.length > 1 ? 'Phone GPS' : 'Timer / manual'}</p></section>`) +
          `<section class="card"><h2 dir="ltr">Your Route</h2>${routeSvg(points)}</section><section class="card" style="background:#f0e6ac;color:#3e432c"><h2 dir="ltr">Share Your Movement</h2><p dir="ltr">Capture the moment. Share your progress.</p><button id="gd-share" class="btn block" style="background:#3e432c;color:white">Create your story</button><div id="gd-share-box" hidden></div></section>` +
          (intervals || easy ? `<section class="card" id="gd-insight"><h2 dir="ltr">Workout Insight</h2>${facts.map((f) => `<p>${f}</p>`).join('')}</section>` : '') +
          `<details class="card" id="watch-data"><summary dir="ltr">Performance Analysis</summary>${analysis}</details><details class="card"><summary>${L('מרחק ידני', 'Manual distance')}</summary><label class="field">${easy ? L('מרחק החלק העיקרי בק״מ', 'Main run distance (km)') : L('מרחק בק״מ', 'Distance (km)')}<input id="gd-distance" type="number" min="0" step=".01" value="${esc(item.session?.run_log?.distance_km ?? '')}"></label><button id="gd-save-dist" class="btn secondary">${L('שמירה', 'Save')}</button></details>`
        : '';
      main().innerHTML =
        head() +
        (recovery
          ? `<section class="session-hero st-hero rec-hero" id="gd-rec-summary" style="background:#dde6d7;color:#344b38"><h1 dir="ltr">Recovery Day</h1><p dir="ltr">Rest. Restore. Recharge.</p><p>${L('גם התאוששות היא חלק מההתקדמות.', 'Recovery is part of progress.')}</p>`
          : `<section class="session-hero st-hero" style="background:#206b58;color:white"><h1 dir="ltr">Well done${
          ctx.profile?.display_name
            ? ', ' +
              esc(
                ctx.profile.display_name
                  .trim()
                  .split(/\s+/)[0]
                  .replace(/^(itay|איתי)$/i, 'Itai'),
              )
            : ''
        }.</h1><p dir="ltr">${finishMessages[Math.abs(Math.floor(Date.parse(item.session?.completed_at || item.date) / 86400000)) % 8]}</p><p dir="ltr">${esc(item.template.name)}</p>`) +
        `<div class="stat-row" dir="ltr">${stats.map(([k, v]) => '<div><small>' + k + '</small><b>' + esc(v) + '</b></div>').join('')}</div></section>${runCards}<section class="card"><h2 dir="ltr">${recovery ? 'Recovery Check-in' : 'Post-Workout Reflection'}</h2>${questionsFor(kind)
          .map(
            ([k, q, a]) =>
              '<fieldset style="border:0;padding:10px 0" dir="rtl"><legend><b>' +
              esc(q) +
              '</b></legend>' +
              a
                .map(
                  (v, i) =>
                    '<label class="check-row"><input type="radio" name="' +
                    k +
                    '" value="' +
                    i +
                    '" ' +
                    (item.session?.run_log?.reflection?.[k] === i ? 'checked' : '') +
                    '>' +
                    esc(v) +
                    '</label>',
                )
                .join('') +
              '</fieldset>',
          )
          .join('')}<label class="field">${L('סיכום אישי', 'Personal reflection')}<textarea id="gd-note" rows="3">${esc(item.session?.notes || '')}</textarea></label><button id="gd-ref" class="btn primary block">${L('שמירת משוב', 'Save reflection')}</button><a class="btn secondary block" href="#training">${L('סיום ללא משוב', 'Finish without reflection')}</a></section>`;
      document.getElementById('gd-ref').onclick = async () => {
        const reflection = {};
        for (const [k] of questionsFor(kind)) {
          const e = main().querySelector('input[name="' + k + '"]:checked');
          if (e) reflection[k] = +e.value;
        }
        item.session = await data.save('workout_sessions', {
          ...item.session,
          notes: document.getElementById('gd-note').value,
          run_log: { ...item.session.run_log, reflection, reflection_version: reflectionVersion },
        });
        location.hash = '#training';
      };
      document.getElementById('gd-share')?.addEventListener('click', () => {
        const e = document.getElementById('gd-share-box');
        e.hidden = !e.hidden;
        if (!e.hidden && !e.children.length)
          renderShare(e, { name: item.template.name, stats: summaryStats().filter((x) => x[1] !== '—'), route: points, run: true });
      });
      document.getElementById('gd-save-dist')?.addEventListener('click', async () => {
        const v = numOrNull(document.getElementById('gd-distance').value);
        if (v == null || v < 0) return;
        item.session = await data.save('workout_sessions', { ...item.session, run_log: { ...item.session.run_log, distance_km: v } });
        toast(t('saved'));
        ctx.rerender();
      });
      return;
    }
    if (!active) {
      const est = runSegments(plan).reduce((a, x) => a + x.sec, 0);
      const pendingWeek = !recovery && plan.weekPending;
      const heroInfo = recovery
        ? `<p id="gd-rec-intro" dir="rtl" lang="he">${RECOVERY_INTRO_HE}</p>`
        : pendingWeek
          ? `<p id="gd-week-pending">${L(`שבוע ${plan.week}: תוכנית הריצה טרם אושרה על ידי המאמנת. אין להתחיל.`, `Week ${plan.week}: the run plan is not approved by the coach yet. Do not start.`)}</p>`
          : `<p class="gd-est" dir="ltr" style="font-size:40px;font-weight:700;margin:8px 0">${mmss(est)}</p>${
              intervals
                ? `<p id="gd-hero-line">${L(`${plan.intervals} אינטרוולים · ${plan.work_sec} שנ׳`, `${plan.intervals} intervals · ${plan.work_sec} sec`)}</p>`
                : `<p id="gd-hero-line">${L(`עיקרי ${plan.main_min} דק׳ · עצימות שיחתית · RPE ${plan.rpe || '—'}`, `Main ${plan.main_min} min · Conversational · RPE ${plan.rpe || '—'}`)}</p>`
            }`;
      const sourceCard = `<section class="card"><h2 dir="ltr">Track Your Movement</h2><p>${L('אפשר גישה למיקום כדי לתעד מסלול, מרחק וקצב. מעקב רק בזמן אימון פעיל; אפשר להמשיך ללא מיקום.', 'Allow location to record route, distance and pace. Tracking runs only during an active workout; you can continue without location.')}</p><label class="field">${L('מקור נתונים', 'Data source')}<select id="gd-source"><option value="garmin" ${source === 'garmin' ? 'selected' : ''} ${!linked ? 'disabled' : ''}>Garmin Connect ${linked ? '· linked' : ''}</option><option value="phone" ${source === 'phone' ? 'selected' : ''}>Phone GPS</option><option value="manual" ${source === 'manual' ? 'selected' : ''}>Manual Tracking</option></select></label><p class="small muted">${L('GPS וקול בדפדפן אינם מובטחים כשהמסך נעול. Garmin מסנכרן אחרי האימון.', 'GPS and voice in the browser are not guaranteed with the screen locked. Garmin syncs after the workout.')}</p>${pendingWeek ? `<p class="notice">${L('תוכנית הריצה לשבוע זה טרם אושרה.', 'This week’s run plan is not approved yet.')}</p>` : `<button id="gd-start" class="btn primary block">${L('התחלת אימון', 'Start workout')}</button>`}</section>`;
      const warmSec = runSegments(plan).find((x) => x.kind === 'warmup')?.sec,
        coolSec = runSegments(plan).find((x) => x.kind === 'cooldown')?.sec;
      const runSections = intervals
        ? section(`${L('חימום', 'Warm-up')}${warmSec ? ' · ' + minTxt(warmSec / 60) : ''}`, L('הנעת מפרקים · ריצה קלה · תרגילי טכניקה', 'Joint mobility · Easy jog · Drills'), prep) +
          (pendingWeek
            ? section(L('עיקרי', 'Main'), L('ממתין לאישור המאמנת.', 'Waiting for the coach’s approval.'), [])
            : section(
                L('עיקרי', 'Main'),
                `<b dir="ltr" id="gd-main-line">${plan.intervals} × ${plan.work_sec}s · ${paceTxt(plan.pace)}</b><br>${L('התאוששות', 'Recover')} <bdi dir="ltr">${mmss(plan.recovery_sec || 0)}</bdi>`,
                work,
              )) +
          section(`${L('שחרור', 'Cooldown')}${coolSec ? ' · ' + minTxt(coolSec / 60) : ''}`, '', cool)
        : section(`${L('חימום', 'Warm-up')}${warmSec ? ' · ' + minTxt(warmSec / 60) : ''}`, '', prep) +
          section(
            `${L('עיקרי', 'Main')} · ${minTxt(plan.main_min || 0)}`,
            `<span id="gd-main-line">${esc(work[0]?.he || '')}</span>`,
            [],
          ) +
          section(`${L('שחרור', 'Cooldown')}${coolSec ? ' · ' + minTxt(coolSec / 60) : ''}`, '', cool);
      const recoveryCard = () => {
        const opt = (m, title, line, desc) =>
          `<button class="btn secondary block rec-opt" data-mode="${m}"><b dir="ltr">${title}</b><span class="small" dir="ltr">${line}</span></button>`;
        const flowName = workoutTree(b, item.template.id).find((x) => x.items.length)?.name || '';
        return (
          `<section class="card" id="gd-rec-choose"><h2 dir="ltr">Choose Your Recovery</h2>` +
          opt('active', 'Active Recovery', '20–40 min · easy activity') +
          opt('mobility', 'Mobility Flow', '10–15 min · controlled movement') +
          opt('rest', 'Full Rest', 'No workout required') +
          `<p class="small muted" id="gd-rec-note"><span dir="ltr">Recovery Check-in · Optional</span></p><p class="small" id="gd-rec-para" dir="rtl" lang="he">${RECOVERY_APPROVED_HE}</p></section>` +
          `<section class="card" id="gd-rec-flow"><h2 dir="ltr">${esc(flowName)}</h2>${list(flow.map((p) => ({ ...seg(p.exercise?.name || '', p.reps || p.exercise?.notes || '', p.duration_sec || 0, 'mobility'), auto: true })))}</section>`
        );
      };
      main().innerHTML =
        head() +
        `<section class="session-hero${recovery ? ' rec-hero' : ''}" style="background:${recovery ? '#dde6d7' : '#206b58'};color:${recovery ? '#344b38' : 'white'}"><h1 dir="ltr">${esc(recovery ? 'Recovery Day' : item.template.name)}</h1><p dir="ltr">${recovery ? 'Rest. Restore. Recharge.' : intervals ? 'Interval Running' : 'Easy Run'}</p>${heroInfo}</section>${recovery ? recoveryCard() : sourceCard + runSections}`;
      document.getElementById('gd-source')?.addEventListener('change', (e) => {
        source = e.target.value;
        localStorage.setItem(key(), source);
      });
      document.getElementById('gd-start')?.addEventListener('click', start);
      main()
        .querySelectorAll('[data-mode]')
        .forEach(
          (e) =>
            (e.onclick = async () => {
              mode = e.dataset.mode;
              if (mode === 'rest') {
                if (saveBusy) return;
                saveBusy = true;
                try {
                  await ensureSession(item);
                  elapsed = 0;
                  begun = 0;
                  saveBusy = false;
                  await finish();
                } catch (e) {
                  toast(String(e.message || e), true);
                } finally {
                  saveBusy = false;
                }
                return;
              }
              if (mode === 'mobility' && !flow.length) {
                toast(L('תרגול המוביליטי עדיין לא הותאם לתוכנית הפעילה', 'The mobility flow is not set for the active program yet'), true);
                return;
              }
              stages = recoveryStages(mode);
              await start();
            }),
        );
      return;
    }
    const s = stages[index],
      color = { warmup: '#986f35', work: '#206b58', main: '#206b58', recovery: '#315d7a', cooldown: '#686183', mobility: '#526b53' }[
        s.phase
      ];
    const nx = stages[index + 1];
    main().innerHTML =
      head() +
      `<section id="gd-active" class="session-hero" style="background:${color};color:white;text-align:center"><p dir="ltr">${esc(item.template.name)}</p><div style="display:flex;gap:4px;margin:12px 0">${(intervals ? work.filter((x) => x.phase === 'work') : recovery ? stages : [{ phase: 'warmup' }, { phase: 'main' }, { phase: 'cooldown' }]).map((p, i) => `<span style="flex:1;height:6px;border-radius:6px;background:${intervals ? (i < segmentsDone.filter((x) => x.phase === 'work' && x.complete).length ? 'white' : '#ffffff55') : recovery ? (i < index ? 'white' : '#ffffff55') : segmentsDone.some((x) => x.phase === p.phase) && s.phase !== p.phase ? 'white' : '#ffffff55'}"></span>`).join('')}</div><h2 dir="ltr" id="gd-stage">${esc(s.name)}</h2><p id="gd-instr">${esc(s.he)}</p><div id="gd-clock" style="font-size:64px;font-variant-numeric:tabular-nums" dir="ltr">${s.sec ? mmss(left) : '✓'}</div><p id="gd-next-up"><span>${L('הבא', 'UP NEXT')}</span> · <bdi dir="ltr">${esc(nx ? nx.name + (nx.sec ? ' ' + mmss(nx.sec) : '') : 'Finish')}</bdi></p><p id="gd-live" class="small"></p>${paused ? `<p class="small" id="gd-paused">${L('מושהה', 'Paused')}</p>` : ''}<div class="row-actions"><button id="gd-pause" class="btn secondary">${paused ? L('המשך', 'Resume') : L('השהיה', 'Pause')}</button><button id="gd-next" class="btn secondary">${s.sec ? L('דילוג', 'Skip') : L('בוצע', 'Done')}</button><button id="gd-mute" class="btn secondary">${muted ? L('הפעלת קול', 'Unmute') : L('השתקה', 'Mute')}</button></div><button id="gd-finish" class="btn secondary block">${L('סיום אימון', 'End workout')}</button></section>`;
    saveState();
    document.getElementById('gd-pause').onclick = () => {
      if (paused) {
        paused = false;
        end = Date.now() + left * 1000;
        begun = Date.now();
        startGps();
      } else {
        elapsed += Math.max(0, (Date.now() - begun) / 1000);
        paused = true;
        stopGps();
      }
      draw();
    };
    document.getElementById('gd-next').onclick = () => advance(!s.sec || left <= 0);
    document.getElementById('gd-mute').onclick = () => {
      muted = !muted;
      try {
        speechSynthesis.cancel();
      } catch {}
      draw();
    };
    document.getElementById('gd-finish').onclick = finish;
  }
  // Voice: stage start, interval number and length, halfway, final interval, recovery, cooldown (approved cue list).
  function stageCue(st) {
    if (!st) return '';
    const total = plan.intervals || 0;
    if (st.phase === 'work') {
      const n = st.n;
      return (
        (n === total ? L('אינטרוול אחרון. ', 'Final interval. ') : total >= 4 && n === Math.floor(total / 2) + 1 ? L('חצי מהאינטרוולים מאחוריך. ', 'Halfway through the intervals. ') : '') +
        L(`אינטרוול ${n} מתוך ${total}, ${st.sec} שניות.`, `Interval ${n} of ${total}, ${st.sec} seconds.`)
      );
    }
    // The stage instructions are approved Hebrew: spoken in Hebrew only, never read out by an English voice.
    const ins = settings.lang === 'he' ? st.he : '';
    if (st.phase === 'recovery') return L('התאוששות. ', 'Recover. ') + ins;
    const prev = stages[stages.indexOf(st) - 1];
    if (st.phase === 'cooldown' && prev?.phase !== 'cooldown')
      return (easy ? L('סיימת את החלק העיקרי. ', 'Main run done. ') : '') + L('הגענו לשחרור. ', 'Cooldown. ') + ins;
    if (st === stages[0] && st.phase === 'warmup') return L('חימום. ', 'Warm-up. ') + ins;
    return settings.lang === 'he' ? st.he : st.name + '.';
  }
  async function start() {
    if (saveBusy || active) return;
    if (!recovery && plan.weekPending) {
      toast(L('תוכנית הריצה לשבוע זה טרם אושרה', 'This week’s run plan is not approved yet'), true);
      return;
    }
    saveBusy = true;
    try {
      await ensureSession(item);
      active = true;
      begun = Date.now();
      index = 0;
      left = stages[0]?.sec || 0;
      end = Date.now() + left * 1000;
      draw();
      keepAwake(true);
      speak(stageCue(stages[0]));
      saveState();
      if (!recovery) startGps();
      timerId = setInterval(tick, 250);
    } catch (e) {
      toast(String(e.message || e), true);
    } finally {
      saveBusy = false;
    }
  }
  function tick() {
    if (!document.getElementById('gd-active')) {
      stop();
      return;
    }
    if (paused || !active) return;
    const s = stages[index];
    if (s.sec) {
      left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      document.getElementById('gd-clock').textContent = mmss(left);
      if (!left) {
        advance(true);
        return;
      }
      const milestones =
        s.phase === 'main'
          ? [
              { at: 60, msg: L('עוד דקה לסיום החלק העיקרי', 'One minute left of the main run') },
              { at: Math.floor(s.sec / 2), msg: L('הגעת למחצית הריצה. בדוק שהנשימה נוחה', 'Halfway through the run. Check your breathing is comfortable') },
              ...Array.from({ length: Math.max(0, Math.floor((s.sec - 1) / 300)) }, (_, i) => ({
                at: s.sec - (i + 1) * 300,
                msg: L('בדוק את הנשימה. האם אתה יכול לנהל שיחה בנוחות?', 'Check your breathing. Could you hold a conversation?'),
              })),
            ]
          : s.sec > 10
            ? [{ at: 10, msg: stages[index + 1]?.phase === 'work' ? L('עוד עשר שניות עד האינטרוול הבא', 'Ten seconds to the next interval') : L('עוד עשר שניות', 'Ten seconds') }]
            : [];
      for (const m of milestones) {
        if (left === m.at && lastCue !== index + ':' + left) {
          lastCue = index + ':' + left;
          speak(m.msg);
          break;
        }
      }
    }
    const live = document.getElementById('gd-live');
    if (live)
      live.textContent =
        L('זמן ', 'Elapsed ') +
        mmss(elapsed + (paused ? 0 : (Date.now() - begun) / 1000)) +
        (source === 'phone' ? ' · GPS ' + gpsLabel() + (points.length > 1 ? ' · ' + (distance() / 1000).toFixed(2) + ' km' : '') : '');
    if (Date.now() - lastSave > 2000) saveState();
  }
  function advance(complete) {
    if (paused) {
      paused = false;
      begun = Date.now();
      if (!recovery) startGps();
    }
    segmentsDone.push({
      phase: stages[index].phase,
      name: stages[index].name,
      complete,
      duration_sec: stages[index].sec ? Math.max(0, stages[index].sec - left) : null,
      t: Date.now(),
    });
    if (index + 1 >= stages.length) {
      finish();
      return;
    }
    index++;
    left = stages[index].sec || 0;
    end = Date.now() + left * 1000;
    paused = false;
    draw();
    saveState();
    speak(stageCue(stages[index]));
  }
  async function finish() {
    if (saveBusy || finished) return;
    saveBusy = true;
    stop();
    if (!paused && begun) {
      elapsed += Math.max(0, (Date.now() - begun) / 1000);
      begun = 0;
    }
    try {
      item.session = await data.save('workout_sessions', {
        ...item.session,
        status: 'completed',
        completed_at: new Date().toISOString(),
        run_log: {
          ...(item.session.run_log || {}),
          reflection_version: reflectionVersion,
          source: source,
          phone_route: points,
          segments: segmentsDone,
          workout_duration_sec: Math.round(elapsed),
          recovery_mode: mode,
        },
      });
      log = item.session.run_log;
      clearState();
      finished = true;
      if (easy) speak(L('האימון הסתיים. כל הכבוד.', 'Workout complete. Well done.'));
      active = false;
      draw();
    } catch (e) {
      toast(String(e.message || e), true);
    } finally {
      saveBusy = false;
    }
  }
  draw();
  if (active) {
    keepAwake(true);
    if (!paused && !recovery) startGps();
    timerId = setInterval(tick, 250);
  }
}
function renderShare(el,summary){
 // The story image is English (the approved card copy); the controls follow the interface language.
 const statHe={Duration:'משך',Exercises:'תרגילים',Sets:'סטים',Distance:'מרחק','Avg. Pace':'קצב ממוצע'};
 const opt=(v,he,en)=>`<option value="${v}">${esc(L(he,en))}</option>`;
 el.innerHTML=`<label class="field"><span>${L('צילום תמונה','Take photo')}</span><input id="st-camera" type="file" accept="image/*" capture="environment"></label><label class="field"><span>${L('בחירה מהגלריה','Choose photo')}</span><input id="st-photo" type="file" accept="image/*"></label><label class="field"><span>${L('רקע','Background')}</span><select id="st-bg">${opt('photo','תמונה','Photo')}${opt('solid','צבע אחיד','Solid')}${opt('clear','שקוף','Transparent')}</select></label><label class="field"><span>${L('צבע כיתוב','Text color')}</span><select id="st-color"><option value="#ffffff">${esc(L('לבן','White'))}</option><option value="#183d33">${esc(L('כהה','Dark'))}</option></select></label><label class="field"><span>${L('מיקום','Position')}</span><select id="st-pos">${opt('bottom','תחתון','Bottom')}${opt('center','אמצע','Center')}${opt('top','עליון','Top')}</select></label><p class="small muted">${L('מדדים לשיתוף','Metrics to share')}</p>${summary.stats.map(([k])=>`<label class="check-row"><input type="checkbox" data-stat="${esc(k)}" checked>${esc(L(statHe[k]||k,k))}</label>`).join('')}${summary.route?.length>1?`<label class="check-row"><input id="st-route" type="checkbox" checked>${L('צורת המסלול','Route shape')}</label><label class="check-row"><input id="st-trim" type="checkbox" checked>${L('הסתרת תחילת המסלול וסופו','Hide the start and end of the route')}</label>`:''}<canvas width="1080" height="1920" style="width:100%;max-width:320px;display:block;margin:auto;background:repeating-conic-gradient(#ddd 0% 25%,#bbb 0% 50%) 0 0/24px 24px"></canvas><button id="st-export" class="btn primary block">${L('שמירת PNG','Export PNG')}</button><button id="st-native" class="btn secondary block">${L('שיתוף','Share')}</button>`;
 const canvas=el.querySelector('canvas'),g=canvas.getContext('2d');let photo=null;
 // A canvas takes its text direction from the page: in Hebrew it would draw right-to-left from x and cut the text off.
 canvas.dir='ltr';g.direction='ltr';g.textAlign='left';
 const q=id=>el.querySelector('#'+id);
 function paint(){
  const mode=q('st-bg').value,color=q('st-color').value;
  g.clearRect(0,0,1080,1920);
  if(mode==='solid'||(mode==='photo'&&!photo)){g.fillStyle=color==='#ffffff'?'#183d33':'#e7e9e1';g.fillRect(0,0,1080,1920)}
  if(mode==='photo'&&photo){const s=Math.max(1080/photo.width,1920/photo.height);g.drawImage(photo,(1080-photo.width*s)/2,(1920-photo.height*s)/2,photo.width*s,photo.height*s)}
  const hasRoute=!!q('st-route')?.checked;const y={top:100,center:650,bottom:hasRoute?1000:1250}[q('st-pos').value];
  g.fillStyle=color;g.font='36px sans-serif';if(!summary.run)g.fillText('STRENGTH TRAINING',85,y);
  g.font='bold 85px sans-serif';g.fillText(summary.name.toUpperCase(),85,y+120,910);
  if(hasRoute){let ps=summary.route;if(q('st-trim')?.checked){const trim=Math.ceil(ps.length*.15);ps=ps.slice(trim,-trim)}if(ps.length>1){const xx=ps.map(p=>p.lon),yy=ps.map(p=>p.lat),x=Math.min(...xx),z=Math.min(...yy),dx=Math.max(...xx)-x||.00001,dy=Math.max(...yy)-z||.00001;g.strokeStyle=color;g.lineWidth=12;g.beginPath();ps.forEach((p,i)=>{const a=250+(p.lon-x)/dx*580,b=y+390-(p.lat-z)/dy*200;if(!i||p.break)g.moveTo(a,b);else g.lineTo(a,b)});g.stroke()}}
  const offset=hasRoute?220:0;
  const stats=summary.stats.filter(([k])=>el.querySelector('[data-stat="'+k+'"]').checked);
  stats.forEach(([k,v],i)=>{const x=85+i*(910/Math.max(1,stats.length));g.font='34px sans-serif';g.fillText(k,x,y+245+offset);g.font='bold 80px sans-serif';g.fillText(v,x,y+345+offset,285)});
  g.font='bold 65px sans-serif';g.fillText('MOVEMENT.',85,y+505+offset);
 }
 for(const id of ['st-camera','st-photo'])q(id).onchange=async e=>{const file=e.target.files?.[0];if(!file)return;const u=URL.createObjectURL(file);try{const img=new Image();img.src=u;await img.decode();photo=img;q('st-bg').value='photo';paint()}catch{toast(L('לא ניתן לפתוח את התמונה','Could not load image'),true)}finally{URL.revokeObjectURL(u)}};
 el.querySelectorAll('select,input[type=checkbox]').forEach(x=>x.onchange=paint);
 const blob=()=>new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
 q('st-export').onclick=async()=>{const f=await blob();if(!f)return;const u=URL.createObjectURL(f),a=document.createElement('a');a.href=u;a.download='movement-workout.png';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)};
 q('st-native').onclick=async()=>{try{const f=new File([await blob()],'movement-workout.png',{type:'image/png'});if(navigator.canShare?.({files:[f]}))await navigator.share({files:[f]});else toast(L('השתמש ביצוא PNG','Use Export PNG'))}catch(e){if(e.name!=='AbortError')toast(String(e.message),true)}};
 paint();
}

// ---------- strength / hybrid ----------

/** A range in seconds as text: whole minutes as "2–3 min", otherwise "90–120 s" (in the interface language). */
const rangeText = ([a, b]) => (a % 60 === 0 && b % 60 === 0 ? t('rangeMin', a / 60, b / 60) : t('rangeSec', a, b));

/** "1 × 3–5 + 3 × 6–8" for a top set with back-off sets; otherwise "sets × reps". */
function setsText(p) {
  const targets = String(p.reps || '').includes(';') ? repTargets(p) : null;
  if (!targets) return `${p.sets || '?'} × ${p.reps || '?'}`;
  const groups = [];
  for (const r of targets) {
    if (groups.length && groups.at(-1).r === r) groups.at(-1).n++;
    else groups.push({ r, n: 1 });
  }
  return groups.map((g) => `${g.n} × ${g.r}`).join(' + ');
}

/** The prescription as HTML: numbers and ranges are kept left-to-right ("3 × 5–7" must not turn into "7–5 × 3" in Hebrew). */
function prescriptionHtml(p) {
  if (p.status === 'missing' && !p.sets && !p.reps) return esc(t('prescriptionPending'));
  const n = (x) => ltr(esc(x));
  const bits = [];
  if (p.sets || p.reps) bits.push(n(setsText(p)));
  if (p.weight != null) bits.push(`${n(fmt(p.weight))} ${esc(t('kg'))}`);
  if (p.rir) bits.push(n(`RIR ${p.rir}`));
  if (p.rpe) bits.push(n(`RPE ${p.rpe}`));
  const rr = restRange(p);
  if (p.rest_sec || rr) {
    // Top set + back-off: the top set's rest, then the approved back-off range ("3:00; back-off 2–3 min").
    const topBack = String(p.reps || '').includes(';');
    bits.push(`${esc(t('rest'))} ${rr && !topBack ? n(rangeText(rr)) : n(mmss(p.rest_sec))}${rr && topBack ? `; ${esc(t('backoffRest'))} ${n(rangeText(rr))}` : ''}`);
  }
  if (p.tempo) bits.push(`${esc(t('tempo'))} ${n(p.tempo)}`);
  return bits.join(' · ');
}

async function renderSets(body, item) {
  const b = ctx.bundle;
  const tree = workoutTree(b, item.template.id);
  const overrides = item.session?.overrides || {};
  const exFor = (p) => b.exerciseById.get(overrides[p.id] || p.exercise_id) || p.exercise;
  const logs = item.session ? await data.list('set_logs', { session_id: item.session.id }) : [];
  const logKey = (pid, i) => `${pid}:${i}`;
  const logMap = new Map(logs.map((l) => [logKey(l.prescription_id, l.set_index), l]));
  const allEx = tree.flatMap((bl) => bl.items.map((p) => exFor(p)?.id)).filter(Boolean);
  const prev = await previousSets([...new Set(allEx)], item.session?.id);
  // Sets in the preparation and warm-up blocks are warm-up sets: they never count toward volume or records.
  const warmBlock = new Set(tree.filter((bl) => bl.kind === 'prep' || bl.kind === 'warmup').flatMap((bl) => bl.items.map((p) => p.id)));
  const targetsOf = new Map(tree.flatMap((bl) => bl.items).map((p) => [p.id, repTargets(p)]));
  // Last time's working sets are hints for working sets only — not for the ramp-up before them.
  const lastOf = (p, ex) => (warmBlock.has(p.id) ? [] : prev.get(ex.id) || []);
  // A superset rests after the pair: the rest timer starts after the last exercise of the group, not between them.
  const pairEnd = new Set(tree.flatMap((bl) => {
    const last = new Map();
    for (const p of bl.items) if (p.method === 'superset' && p.superset_group) last.set(p.superset_group, p.id);
    return [...last.values()];
  }));
  const restAfter = (p) => (p.method === 'superset' && p.superset_group && !pairEnd.has(p.id) ? 0 : p.rest_sec || 0);

  const setRow = (p, i, ex) => {
    const l = logMap.get(logKey(p.id, i)) || {};
    const warm = l.is_warmup ?? warmBlock.has(p.id);
    const last = lastOf(p, ex);
    const ref = last[i] || last[last.length - 1];
    const target = targetsOf.get(p.id)?.[i];
    const wHint = ref?.weight ?? p.weight ?? '';
    const rHint = ref?.reps ?? (parseInt(target ?? p.reps, 10) || '');
    const rirHint = parseInt(p.rir, 10);
    return `<div class="set-row ${l.done ? 'done' : ''} ${warm ? 'warmup' : ''}" data-p="${p.id}" data-i="${i}">
        <button class="set-num" title="${esc(t('warmupToggle'))}" aria-label="${esc(t('warmupToggle'))}">${warm ? 'W' : i + 1}</button>
        <label class="set-field"><input class="w" type="number" inputmode="decimal" step="0.5" min="0" value="${l.weight ?? ''}" placeholder="${esc(wHint)}"><span>${esc(t('kg'))}</span></label>
        <label class="set-field"><input class="r" type="number" inputmode="numeric" min="0" value="${l.reps ?? ''}" placeholder="${esc(rHint)}"><span>${esc(t('repsShort'))}</span></label>
        <label class="set-field narrow"><input class="rir" type="number" inputmode="numeric" min="0" max="10" value="${l.rir ?? ''}" placeholder="${Number.isFinite(rirHint) ? rirHint : ''}"><span>RIR</span></label>
        <button class="set-check" aria-pressed="${!!l.done}" aria-label="✓">${icon('check')}</button>
      </div>`;
  };

  const exerciseHtml = (p) => {
    const ex = exFor(p);
    const swapped = overrides[p.id] && overrides[p.id] !== p.exercise_id;
    if (p.method === 'mobility') {
      const l = logMap.get(logKey(p.id, 0)) || {};
      return `<div class="mobility-row ${l.done ? 'done' : ''}" data-p="${p.id}">
          <span class="grow"><b>${esc(nameOf(ex))}</b>${p.reps || p.duration_sec ? `<span class="small muted"> ${ltr(esc(p.reps || (holdRange(p) ? rangeText(holdRange(p)) : mmss(p.duration_sec))))}</span>` : ''}
          ${p.notes ? `<div class="small muted" dir="auto">${esc(p.notes)}</div>` : ''}</span>
          <button class="set-check mob" aria-pressed="${!!l.done}" aria-label="✓">${icon('check')}</button>
        </div>`;
    }
    const last = lastOf(p, ex);
    const loggedCount = logs.filter((l) => l.prescription_id === p.id).reduce((m, l) => Math.max(m, l.set_index + 1), 0);
    const rows = Math.max(p.sets || 1, targetsOf.get(p.id)?.length || 0, loggedCount);
    return `<div class="exercise" data-p="${p.id}" data-rest="${restAfter(p)}">
        <div class="ex-head"><h3>${esc(nameOf(ex))}${swapped ? ` <span class="small muted">(${esc(t('swappedFrom', nameOf(p.exercise)))})</span>` : ''}</h3>
          <button class="icon-btn swap" aria-label="${esc(t('swapExercise'))}" title="${esc(t('swapExercise'))}">${icon('swap')}</button></div>
        <p class="small ${p.status === 'missing' ? 'pending' : 'muted'}">${p.method !== 'straight' ? `<span class="method">${esc(t('methods')[p.method])}</span> ` : ''}${prescriptionHtml(p)}</p>
        ${last.length ? `<p class="last small">${esc(t('lastTime'))}: ${ltr(last.map((s) => `${fmt(s.weight)}×${s.reps}${s.rir != null ? ` @${s.rir}` : ''}`).join(', '))}</p>` : ''}
        ${p.notes ? `<p class="muted small" dir="auto">${esc(p.notes)}</p>` : ''}
        ${ex.media_url ? `<a class="small" href="${esc(ex.media_url)}" target="_blank" rel="noopener">${esc(t('demo'))}</a>` : ''}
        <div class="swap-box" hidden><select class="swap-select"><option value="">${esc(t('chooseExercise'))}…</option>
          ${[p.exercise_id, ...b.exercises.filter((e) => ex.alternatives.includes(e.name)).map((e) => e.id)].concat(b.exercises.map((e) => e.id))
            .filter((id, i, a) => a.indexOf(id) === i).map((id) => `<option value="${id}">${esc(nameOf(b.exerciseById.get(id)))}${id === p.exercise_id ? ` (${esc(t('planned'))})` : ''}</option>`).join('')}
        </select></div>
        <div class="sets">${Array.from({ length: rows }, (_, i) => setRow(p, i, ex)).join('')}</div>
        <button class="btn small secondary add-set">${icon('plus')} ${esc(t('addSet'))}</button>
      </div>`;
  };

  body.innerHTML = tree.length
    ? tree.map((bl) => `<section class="card">
        <h2 class="block-title">${esc(t('blockKinds')[bl.kind])}${blockSubtitle(bl) ? ` <span class="muted small">${esc(blockSubtitle(bl))}</span>` : ''}</h2>
        ${bl.items.length ? bl.items.map(exerciseHtml).join('') : `<p class="muted small">${esc(t('blockPending'))}</p>`}
      </section>`).join('')
    : `<section class="card"><p class="muted">${esc(t('blockPending'))}</p></section>`;

  const presById = new Map(tree.flatMap((bl) => bl.items).map((p) => [p.id, p]));
  const orphans = logs.filter((l) => l.done && !presById.has(l.prescription_id));
  if (orphans.length) body.insertAdjacentHTML('beforeend', `<section class="card" id="orphan-sets"><h2>${esc(t('orphanSets'))}</h2><p class="small muted">${esc(t('orphanSetsHint'))}</p>${[...new Set(orphans.map((l) => l.exercise_name || ''))].map((n) => `<div class="list-row"><b dir="ltr">${esc(n)}</b> <bdi dir="ltr" class="small muted">${esc(orphans.filter((l) => (l.exercise_name || '') === n).sort((x, y) => x.set_index - y.set_index).map((l) => (l.weight != null && l.reps != null ? `${fmt(l.weight)}×${l.reps}` : '✓')).join(', '))}</bdi></div>`).join('')}</section>`);

  async function saveSet(pid, i, patch) {
    const s = await ensureSession(item);
    const p = presById.get(pid);
    const ex = exFor(p);
    const key = logKey(pid, i);
    const row = await data.save('set_logs', {
      ...(logMap.get(key) || { session_id: s.id, prescription_id: pid, set_index: i, is_warmup: warmBlock.has(pid), done: false }),
      exercise_id: ex.id,
      exercise_name: ex.name,
      ...patch,
    });
    logMap.set(key, row);
  }

  body.querySelectorAll('.set-row').forEach(bindSetRow);
  function bindSetRow(row) {
    const pid = row.dataset.p;
    const i = +row.dataset.i;
    const w = row.querySelector('.w');
    const r = row.querySelector('.r');
    const rir = row.querySelector('.rir');
    const check = row.querySelector('.set-check');
    const vals = () => ({ weight: numOrNull(w.value), reps: numOrNull(r.value) == null ? null : Math.round(num(r.value)), rir: numOrNull(rir.value) });
    [w, r, rir].forEach((el) => el.addEventListener('change', () => saveSet(pid, i, vals())));
    row.querySelector('.set-num').addEventListener('click', async () => {
      const warm = !row.classList.contains('warmup');
      row.classList.toggle('warmup', warm);
      row.querySelector('.set-num').textContent = warm ? 'W' : i + 1;
      await saveSet(pid, i, { is_warmup: warm });
    });
    check.addEventListener('click', async () => {
      const done = check.getAttribute('aria-pressed') !== 'true';
      if (done) {
        if (w.value === '' && w.placeholder !== '') w.value = w.placeholder;
        if (r.value === '' && r.placeholder !== '') r.value = r.placeholder;
      }
      check.setAttribute('aria-pressed', String(done));
      row.classList.toggle('done', done);
      await saveSet(pid, i, { ...vals(), done });
      const rest = +row.closest('.exercise').dataset.rest;
      if (done && rest && !row.classList.contains('warmup')) startRest(rest);
    });
  }

  body.querySelectorAll('.mobility-row').forEach((row) => {
    const btn = row.querySelector('.set-check');
    btn.addEventListener('click', async () => {
      const done = btn.getAttribute('aria-pressed') !== 'true';
      btn.setAttribute('aria-pressed', String(done));
      row.classList.toggle('done', done);
      await saveSet(row.dataset.p, 0, { done });
    });
  });

  body.querySelectorAll('.add-set').forEach((btn) =>
    btn.addEventListener('click', () => {
      const exEl = btn.closest('.exercise');
      const p = presById.get(exEl.dataset.p);
      const sets = exEl.querySelector('.sets');
      sets.insertAdjacentHTML('beforeend', setRow(p, sets.children.length, exFor(p)));
      bindSetRow(sets.lastElementChild);
    }),
  );

  body.querySelectorAll('.swap').forEach((btn) =>
    btn.addEventListener('click', () => {
      const box = btn.closest('.exercise').querySelector('.swap-box');
      box.hidden = !box.hidden;
    }),
  );
  body.querySelectorAll('.swap-select').forEach((sel) =>
    sel.addEventListener('change', async () => {
      if (!sel.value) return;
      const pid = sel.closest('.exercise').dataset.p;
      const s = await ensureSession(item);
      const ov = { ...(s.overrides || {}) };
      if (sel.value === presById.get(pid).exercise_id) delete ov[pid];
      else ov[pid] = sel.value;
      item.session = await data.save('workout_sessions', { ...s, overrides: ov });
      location.hash = `#workout?s=${item.session.id}`;
      ctx.rerender();
    }),
  );
}

let restTimer;
function startRest(seconds) {
  const el = document.getElementById('rest-timer');
  const end = Date.now() + seconds * 1000;
  clearInterval(restTimer);
  const tick = () => {
    const left = Math.max(0, Math.round((end - Date.now()) / 1000));
    el.textContent = `${t('rest')} ${mmss(left)}`;
    if (!left) {
      clearInterval(restTimer);
      cue(true);
      setTimeout(() => el.classList.remove('show'), 1500);
    }
  };
  el.classList.add('show');
  el.onclick = () => {
    clearInterval(restTimer);
    el.classList.remove('show');
  };
  tick();
  restTimer = setInterval(tick, 500);
}

// ---------- runs ----------

function runSummary(plan, kind) {
  const bits = [];
  if (plan.warmup_min) bits.push(t('warmupN', plan.warmup_min));
  if (kind === 'run_intervals' && plan.intervals) {
    bits.push(`${plan.intervals} × ${mmss(plan.work_sec)}${plan.pace ? ` @ ${plan.pace}` : ''}`);
    if (plan.recovery_sec) bits.push(t('recoveryN', mmss(plan.recovery_sec)));
  }
  if (plan.main_min) bits.push(t('easyRunN', plan.main_min));
  if (plan.rpe) bits.push(`RPE ${plan.rpe}`);
  if (plan.cooldown_min) bits.push(t('cooldownN', plan.cooldown_min));
  return bits.join(' · ');
}

let timer = null; // { segs, idx, segEnd, pausedLeft, iv }

async function renderRun(body, item) {
  const plan = item.plan || item.template?.run_plan || {};
  const kind = item.template.kind;
  const segs = runSegments(plan);
  const total = segs.reduce((a, s) => a + s.sec, 0);
  const log = item.session?.run_log || {};
  const intervals = log.intervals || Array.from({ length: plan.intervals || 0 }, () => ({}));
  const activity = item.session
    ? (await data.list('activities', { athlete_id: data.userId(), matched_session_id: item.session.id }, '-start_time'))[0] || null
    : null;
  const stats = activity ? intervalStats(activity, plan) : null;

  body.innerHTML = `
    <section class="card">
      <p><b>${esc(runSummary(plan, kind))}</b></p>
      ${plan.weekPending ? `<p class="small pending" id="run-week-pending">${esc(t('runWeekPending', plan.week))}</p>` : ''}
      <p class="muted small">${esc(t('totalTime'))}: ${ltr(mmss(total))}${plan.target_main_min ? ` · ${esc(t('progressTo', plan.target_main_min))}` : ''}</p>
      ${plan.warmup_note ? `<p class="small" dir="auto"><b>${esc(t('segKinds').warmup)}:</b> ${esc(plan.warmup_note)}</p>` : ''}
      ${plan.cooldown_note ? `<p class="small" dir="auto"><b>${esc(t('segKinds').cooldown)}:</b> ${esc(plan.cooldown_note)}</p>` : ''}
      ${plan.note ? `<p class="muted small" dir="auto">${esc(plan.note)}</p>` : ''}
    </section>
    ${segs.length ? `<section class="card run-timer" id="run-timer">
      <div class="seg-strip" dir="ltr">${segs.map((s, i) => `<i class="seg ${s.kind}" data-i="${i}" style="flex:${s.sec}"></i>`).join('')}</div>
      <div class="timer-label" id="tm-label">${esc(t('segKinds')[segs[0].kind])}</div>
      <div class="timer-big" id="tm-left" dir="ltr">${mmss(segs[0].sec)}</div>
      <div class="timer-next muted small" id="tm-next"></div>
      <div class="timer-controls">
        <button class="btn primary" id="tm-play">${icon('play')} ${esc(t('start'))}</button>
        <button class="btn secondary" id="tm-skip">${icon('skip')} ${esc(t('nextSeg'))}</button>
        <button class="btn secondary" id="tm-reset">${esc(t('reset'))}</button>
      </div>
      <p class="muted small center">${esc(t('timerHint'))}</p>
    </section>` : ''}
    <section class="card" id="watch-data">
      <h2>${icon('watch')} ${esc(t('watchData'))}</h2>
      ${activity ? `
        <p class="small"><span class="source-chip">${esc(t('sources')[activity.source] || activity.source)}</span>
          ${esc(new Date(activity.start_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}</p>
        <div class="stat-row" dir="ltr">
          <div><small>${esc(t('durationMin'))}</small><b>${activity.duration_sec ? mmss(activity.duration_sec) : '–'}</b></div>
          <div><small>${esc(t('distanceKm'))}</small><b>${activity.distance_m ? fmt(activity.distance_m / 1000, 2) : '–'}</b></div>
          <div><small>${esc(t('avgPace'))}</small><b>${activity.avg_pace_sec_km ? mmss(activity.avg_pace_sec_km) : '–'}</b></div>
          <div><small>${esc(t('avgHr'))}</small><b>${activity.avg_hr ?? '–'}</b></div>
        </div>
        ${activity.detail_status === 'pending' && !(activity.laps || []).length ? `<p class="small muted">${esc(t('detailPending'))}</p>` : ''}
        ${activity.detail_status === 'failed' ? `<p class="small muted">${esc(t('detailFailed'))}</p>` : ''}
        ${runChart(activity)}
        ${kind === 'run_intervals' ? `
          <p class="small">${esc(t('intervalsFound', stats.reps.length, stats.planned ?? '?'))}${stats.recovery_hr != null ? ` · ${esc(t('recoveryHr'))}: ${ltr(`−${stats.recovery_hr}`)}` : ''}</p>
          ${stats.reps.length ? `<div class="table-wrap"><table class="items" dir="ltr" id="watch-intervals"><thead><tr><th>#</th><th>${esc(t('pace'))}</th><th>${esc(t('distanceM'))}</th><th>${esc(t('avgHr'))}</th><th>${esc(t('maxHr'))}</th>${stats.reps.some((r) => r.hr_drop != null) ? `<th>${esc(t('hrDrop'))}</th>` : ''}</tr></thead>
            <tbody>${stats.reps.map((r) => `<tr><td>${r.n}</td><td>${r.pace_sec_km ? mmss(r.pace_sec_km) : '–'}</td><td>${r.distance_m ?? '–'}</td><td>${r.avg_hr ?? '–'}</td><td>${r.max_hr ?? '–'}</td>${stats.reps.some((x) => x.hr_drop != null) ? `<td>${r.hr_drop != null ? `−${r.hr_drop}` : '–'}</td>` : ''}</tr>`).join('')}</tbody></table></div>
            ${stats.reps.some((r) => r.hr_drop != null) ? `<p class="small muted">${esc(t('recoveryHint'))}</p>` : ''}` : ''}
          <div id="watch-chart"></div>` : ''}
        <button class="btn small secondary" id="unlink-activity">${esc(t('notThisRun'))}</button>`
      : `<p class="small muted">${esc(t('watchNotConnected'))}</p>
        <label class="btn secondary file-btn">${icon('upload')} ${esc(t('importTcx'))}<input type="file" id="tcx-file" accept=".tcx,application/vnd.garmin.tcx+xml,application/xml,text/xml" hidden></label>`}
    </section>
    <details class="card" id="run-log" ${activity ? '' : log.source === 'manual' && (log.duration_min || (log.intervals || []).some((i) => i.pace)) ? 'open' : ''}>
      <summary><h2>${esc(t(activity ? 'manualLogAlso' : 'manualLog'))}</h2></summary>
      ${kind === 'run_intervals' ? `<div class="table-wrap"><table class="items intervals" dir="ltr">
          <thead><tr><th>#</th><th>${esc(t('pace'))}</th><th>${esc(t('distanceM'))}</th><th>${esc(t('avgHr'))}</th><th>RPE</th></tr></thead>
          <tbody>${intervals.map((iv, i) => `<tr data-i="${i}"><td>${i + 1}</td>
            <td><input data-k="pace" placeholder="4:35" value="${esc(iv.pace || '')}"></td>
            <td><input data-k="distance_m" type="number" inputmode="numeric" value="${esc(iv.distance_m ?? '')}"></td>
            <td><input data-k="hr" type="number" inputmode="numeric" value="${esc(iv.hr ?? '')}"></td>
            <td><input data-k="rpe" type="number" inputmode="decimal" step="0.5" value="${esc(iv.rpe ?? '')}"></td></tr>`).join('')}</tbody>
        </table></div>
        <div id="interval-chart"></div>` : ''}
      <div class="grid2">
        <label class="field"><span>${esc(t('durationMin'))}</span><input data-sum="duration_min" type="number" inputmode="decimal" value="${esc(log.duration_min ?? '')}"></label>
        <label class="field"><span>${esc(t('distanceKm'))}</span><input data-sum="distance_km" type="number" inputmode="decimal" step="0.01" value="${esc(log.distance_km ?? '')}"></label>
        <label class="field"><span>${esc(t('avgHr'))}</span><input data-sum="avg_hr" type="number" inputmode="numeric" value="${esc(log.avg_hr ?? '')}"></label>
        <label class="field"><span>${esc(t('avgPace'))}</span><input data-sum="avg_pace" placeholder="5:40" value="${esc(log.avg_pace ?? '')}"></label>
      </div>
      <p class="muted small">${esc(t('sourceManual'))}</p>
    </details>`;

  const saveLog = async () => {
    const s = await ensureSession(item);
    const runLog = { ...(s.run_log || {}), source: 'manual' };
    if (kind === 'run_intervals') {
      runLog.intervals = [...body.querySelectorAll('.intervals tbody tr')].map((tr) => {
        const g = (k) => tr.querySelector(`[data-k="${k}"]`).value.trim();
        return { pace: parseMmss(g('pace')) != null ? g('pace') : '', distance_m: numOrNull(g('distance_m')), hr: numOrNull(g('hr')), rpe: numOrNull(g('rpe')) };
      });
    }
    body.querySelectorAll('[data-sum]').forEach((el) => {
      runLog[el.dataset.sum] = el.dataset.sum === 'avg_pace' ? (parseMmss(el.value) != null ? el.value.trim() : '') : numOrNull(el.value);
    });
    item.session = await data.save('workout_sessions', { ...s, run_log: runLog });
    drawIntervals(runLog.intervals);
  };
  body.querySelectorAll('#run-log input').forEach((el) => el.addEventListener('change', saveLog));

  function drawIntervals(list, boxId = 'interval-chart') {
    const box = document.getElementById(boxId);
    if (!box || !list) return;
    const secs = list.map((iv) => parseMmss(iv.pace));
    const valid = secs.filter((x) => x != null);
    if (valid.length < 2) return void (box.innerHTML = '');
    const best = Math.min(...valid);
    const worst = Math.max(...valid);
    box.innerHTML = `<h3 class="sub">${esc(t('intervalConsistency'))}</h3>
      <div class="ivals" dir="ltr">${secs.map((s, i) => `<div class="ival"><span>${i + 1}</span>
        <i style="width:${s == null ? 0 : 40 + 60 * (worst === best ? 1 : (worst - s) / (worst - best))}%"></i>
        <b>${s == null ? '–' : mmss(s)}</b></div>`).join('')}</div>
      <p class="small muted">${esc(t('spread'))}: ${ltr(mmss(worst - best))}</p>`;
  }
  drawIntervals(intervals);
  if (stats?.reps.length >= 2) drawIntervals(stats.reps.map((r) => ({ pace: r.pace_sec_km ? mmss(r.pace_sec_km) : '' })), 'watch-chart');

  document.getElementById('tcx-file')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    let row;
    try {
      row = parseTcx(await file.text());
    } catch {
      return void toast(t('tcxUnreadable'), true);
    }
    const s = await ensureSession(item);
    const dup = row.external_id ? (await data.list('activities', { athlete_id: data.userId(), source: 'file', external_id: row.external_id }))[0] : null;
    await data.save('activities', { ...(dup || {}), ...row, matched_session_id: s.id, match_status: 'confirmed', match_score: null, raw: null, file_path: null });
    toast(t('watchImported'));
    ctx.rerender();
  });
  document.getElementById('unlink-activity')?.addEventListener('click', async () => {
    await data.save('activities', { ...activity, matched_session_id: null, match_status: 'rejected' });
    ctx.rerender();
  });

  if (!segs.length) return;
  // Timer
  const el = (id) => document.getElementById(id);
  const show = () => {
    if (!el('tm-left')) return stop();
    const seg = segs[timer.idx];
    const left = timer.running ? (timer.segEnd - Date.now()) / 1000 : timer.pausedLeft;
    el('tm-left').textContent = mmss(left);
    el('tm-label').textContent = t('segKinds')[seg.kind] + (seg.n ? ` ${seg.n}/${plan.intervals}` : '');
    el('tm-label').className = 'timer-label ' + seg.kind;
    const next = segs[timer.idx + 1];
    el('tm-next').textContent = next ? `${t('next')}: ${t('segKinds')[next.kind]} ${mmss(next.sec)}` : '';
    document.querySelectorAll('.seg').forEach((s, i) => s.classList.toggle('past', i < timer.idx));
    document.querySelectorAll('.seg').forEach((s, i) => s.classList.toggle('now', i === timer.idx));
    el('tm-play').innerHTML = timer.running ? `${icon('pause')} ${esc(t('pause'))}` : `${icon('play')} ${esc(t(timer.started ? 'resume' : 'start'))}`;
  };
  const advance = () => {
    timer.idx++;
    if (timer.idx >= segs.length) {
      timer.idx = segs.length - 1;
      timer.running = false;
      timer.pausedLeft = 0;
      clearInterval(timer.iv);
      cue(true);
      keepAwake(false);
      el('tm-label') && (el('tm-label').textContent = t('runDone'));
      return;
    }
    cue(segs[timer.idx].kind === 'work');
    timer.segEnd = Date.now() + segs[timer.idx].sec * 1000;
    timer.pausedLeft = segs[timer.idx].sec;
  };
  const tick = () => {
    if (!el('tm-left')) return stop();
    if (timer.running && Date.now() >= timer.segEnd) advance();
    show();
  };
  function stop() {
    clearInterval(timer?.iv);
    keepAwake(false);
  }
  if (timer) clearInterval(timer.iv);
  timer = { idx: 0, running: false, started: false, pausedLeft: segs[0].sec, segEnd: 0, iv: null };
  show();

  el('tm-play').addEventListener('click', async () => {
    if (timer.running) {
      timer.pausedLeft = (timer.segEnd - Date.now()) / 1000;
      timer.running = false;
      clearInterval(timer.iv);
      keepAwake(false);
    } else {
      if (!timer.started) {
        timer.started = true;
        await ensureSession(item);
        cue();
      }
      timer.segEnd = Date.now() + timer.pausedLeft * 1000;
      timer.running = true;
      clearInterval(timer.iv);
      timer.iv = setInterval(tick, 250);
      keepAwake(true);
    }
    show();
  });
  el('tm-skip').addEventListener('click', () => {
    advance();
    if (!timer.running) timer.pausedLeft = segs[timer.idx].sec;
    show();
  });
  el('tm-reset').addEventListener('click', () => {
    clearInterval(timer.iv);
    keepAwake(false);
    timer = { idx: 0, running: false, started: false, pausedLeft: segs[0].sec, segEnd: 0, iv: null };
    show();
  });
}

/** For tests: lets a test fast-forward the run timer. */
export const _timer = () => timer;
