import { reminderConsent } from '../training-approved.js';
import * as data from '../data.js';
import { ctx, refreshBundle, canEditProgram } from '../ctx.js';
import { seedProgram, startOfWeek } from '../program.js';
import { isoDate, settings, saveSettings } from '../state.js';
import { t, setLang } from '../i18n.js';
import { main, esc, icon, toast, numOrNull, busy, errorText } from '../ui.js';

const L = (he, en) => (settings.lang === 'he' ? he : en);

// ---------- workout reminder (Stage 06) ----------
// Consent first (approved copy), then the time, then — only on "Turn on reminders" — the browser's own permission.
// Off by default; a "Maybe later" is remembered and never followed by another prompt. Preferences stay on this device:
// nothing sends a notification yet (no push server, no VAPID keys) — the card says so.
const C = reminderConsent;
const EN = {
  subtitle: 'Small habits create big change.',
  body: 'We would be glad to remind you of your daily workout at a time that suits you, and help you keep your streak and consistency.',
  benefits: ['Reminders for your planned workouts only', 'At a time you choose', 'No ads or marketing messages', 'Turn off at any time'],
  accept: 'I would like reminders',
  decline: 'Maybe later',
};
function loadReminder(key) {
  let r = { consent: '', enabled: C.defaultEnabled, time: '07:00', recovery: C.defaultRecovery };
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    r = { ...r, ...saved };
    if (!saved.consent && saved.requested) r.consent = 'yes'; // saved by the earlier card
  } catch {}
  return r;
}
function permissionState() {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}
function reminderCard(r) {
  const head = `<h2 dir="ltr">Workout Reminder</h2>`;
  if (r.consent !== 'yes') {
    if (r.consent === 'no')
      return `${head}<p id="reminder-state">${L('התזכורות כבויות.', 'Reminders are off.')}</p><button id="reminder-accept" class="btn secondary block">${esc(L(C.accept, EN.accept))}</button>`;
    return `${head}<h3 dir="ltr">${esc(C.title)}</h3><p>${esc(L(C.subtitle, EN.subtitle))}</p><p>${esc(L(C.body, EN.body))}</p><ul class="reminder-benefits">${(settings.lang === 'he' ? C.benefits : EN.benefits).map((x) => `<li>✓ ${esc(x)}</li>`).join('')}</ul><button id="reminder-accept" class="btn primary block">${esc(L(C.accept, EN.accept))}</button><button id="reminder-decline" class="btn secondary block">${esc(L(C.decline, EN.decline))}</button>`;
  }
  const perm = permissionState();
  const permText = {
    granted: L('הרשאת ההתראות בדפדפן ניתנה.', 'Browser notification permission is granted.'),
    denied: L('הדפדפן חוסם התראות לאפליקציה. אפשר לשנות זאת בהגדרות הדפדפן.', 'The browser blocks notifications for this app. You can change this in the browser settings.'),
    default: L('הרשאת הדפדפן תתבקש רק בלחיצה על "הפעלת תזכורות".', 'The browser permission is asked only when you tap "Turn on reminders".'),
    unsupported: L('הדפדפן הזה לא תומך בהתראות. ב-iPhone נדרשת התקנה למסך הבית.', 'This browser does not support notifications. On iPhone the app must be added to the home screen.'),
  }[perm];
  return `${head}<h3 dir="ltr">Make it your routine.</h3>
    <label class="field"><span>${L('שעת התזכורת', 'Reminder time')}</span><input id="reminder-time" type="time" value="${esc(r.time)}"></label>
    <label class="check-row"><input id="reminder-recovery" type="checkbox" ${r.recovery ? 'checked' : ''}>${L('תזכורות גם בימי התאוששות', 'Reminders on recovery days too')}</label>
    <p id="reminder-state"><b>${r.enabled ? L('התזכורות מופעלות', 'Reminders are on') + ` · <bdi dir="ltr">${esc(r.time)}</bdi>` : L('התזכורות כבויות', 'Reminders are off')}</b></p>
    <p class="small muted" id="reminder-perm">${esc(permText)}</p>
    <p class="notice small" id="reminder-pending">${L('ההעדפות נשמרות במכשיר הזה בלבד. שליחת התזכורות עדיין לא מחוברת לשרת, ולכן בשלב זה לא תתקבל התראה.', 'Preferences are saved on this device only. Sending reminders is not connected to a server yet, so no notification will arrive for now.')}</p>
    <button id="reminder-on" class="btn primary block">${r.enabled ? L('שמירת שינויים', 'Save changes') : L('הפעלת תזכורות', 'Turn on reminders')}</button>
    ${r.enabled ? `<button id="reminder-off" class="btn secondary block">${L('כיבוי תזכורות', 'Turn off reminders')}</button>` : ''}`;
}
function bindReminder(key, r) {
  const store = (patch) => {
    Object.assign(r, patch);
    localStorage.setItem(key, JSON.stringify({ consent: r.consent, enabled: r.enabled, time: r.time, recovery: r.recovery, timezone: r.timezone || '' }));
    document.getElementById('workout-reminder').innerHTML = reminderCard(r);
    bindReminder(key, r);
  };
  const on = (id, fn) => document.getElementById(id)?.addEventListener('click', fn);
  on('reminder-accept', () => store({ consent: 'yes' }));
  on('reminder-decline', () => store({ consent: 'no', enabled: false }));
  on('reminder-off', () => {
    store({ enabled: false });
    toast(L('התזכורות כבויות', 'Reminders are off'));
  });
  on('reminder-on', async () => {
    const time = document.getElementById('reminder-time').value;
    if (!time) return;
    // Ask the operating system only now, and only if it has not answered before.
    if (permissionState() === 'default') {
      try {
        await Notification.requestPermission();
      } catch {}
    }
    store({ enabled: true, time, recovery: document.getElementById('reminder-recovery').checked, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    toast(L('ההעדפות נשמרו', 'Preferences saved'));
  });
}

function profileFields(p) {
  return `
    <label class="field"><span>${esc(t('displayName'))}</span><input name="display_name" value="${esc(p.display_name || '')}" required></label>
    <div class="grid3">
      <label class="field"><span>${esc(t('sex'))}</span><select name="sex"><option value=""></option>
        <option value="male" ${p.sex === 'male' ? 'selected' : ''}>${esc(t('male'))}</option>
        <option value="female" ${p.sex === 'female' ? 'selected' : ''}>${esc(t('female'))}</option></select></label>
      <label class="field"><span>${esc(t('birthDate'))}</span><input name="birth_date" type="date" value="${esc(p.birth_date || '')}"></label>
      <label class="field"><span>${esc(t('heightCm'))}</span><input name="height_cm" type="number" inputmode="numeric" min="100" max="250" value="${esc(p.height_cm ?? '')}"></label>
    </div>`;
}

function readProfile(form, p) {
  const f = new FormData(form);
  return {
    ...p,
    display_name: String(f.get('display_name') || '').trim(),
    sex: f.get('sex') || null,
    birth_date: f.get('birth_date') || null,
    height_cm: numOrNull(f.get('height_cm')),
  };
}

// ---------- first run ----------

export async function renderWelcome() {
  const p = ctx.profile || {};
  if (!canEditProgram()) {
    // A linked coach sets the program up; until then there is nothing to plan here.
    main().innerHTML = `
      <header class="page-head"><h1>${esc(t('welcomeTitle'))}</h1></header>
      <section class="card empty-state" id="wait-for-coach">${icon('coach')}<p>${esc(t('coachSetsUpProgram'))}</p>
        <a class="btn secondary" href="#profile">${esc(t('navProfile'))}</a></section>`;
    return;
  }
  main().innerHTML = `
    <header class="page-head"><h1>${esc(t('welcomeTitle'))}</h1><p class="muted">${esc(t('welcomeText'))}</p></header>
    <form class="card" id="welcome-form">
      ${profileFields(p)}
      <label class="field"><span>${esc(t('programStart'))}</span><input name="start" type="date" required value="${startOfWeek(isoDate())}"></label>
      <p class="muted small">${esc(t('programStartHint'))}</p>
      <button class="btn primary block" type="submit">${esc(t('startProgram'))}</button>
    </form>`;
  const form = document.getElementById('welcome-form');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy(form.querySelector('button'), t('saving'), async () => {
      try {
        ctx.profile = await data.save('profiles', { ...readProfile(form, p), lang: settings.lang });
        await seedProgram(form.start.value);
        await refreshBundle();
        location.hash = '#today';
        ctx.rerender();
      } catch (err) {
        toast(errorText(err), true);
      }
    });
  });
}

// ---------- profile ----------

export async function renderProfile(params) {
  const p = ctx.profile || {};
  const prog = ctx.bundle?.program;
  const garmin = (await data.list('integrations', { athlete_id: data.userId(), provider: 'garmin' }))[0];
  const gStatus = garmin?.status || 'not_connected';
  const reminderKey='movement-reminder:'+data.userId();
  const reminder = loadReminder(reminderKey);
  const sourceKey='movement-source:'+data.userId();const source=localStorage.getItem(sourceKey)||(gStatus==='connected'?'garmin':'manual');
  main().innerHTML = `
    <header class="page-head"><h1>${esc(t('navProfile'))}</h1>${data.mode === 'local' ? `<p class="notice small">${esc(t('localMode'))}</p>` : ''}</header>
    ${ctx.coach ? `<section class="card" id="coach-account">
      <h2>${esc(t('coachAccount'))}</h2>
      <p><b>${esc(ctx.me.display_name || '')}</b></p>
      ${ctx.coach.current ? `<p class="small muted">${esc(t('coachOfAthlete', ctx.coach.current.display_name || t('athlete')))}</p>` : ''}
    </section>` : ''}
    ${ctx.coach && !ctx.coach.current ? '' : `<form class="card" id="profile-form">
      <h2>${esc(t('athleteProfile'))}</h2>
      ${profileFields(p)}
      ${ctx.coach?.current ? `<label class="field"><span>${settings.lang === 'he' ? 'יעד צעדים יומי' : 'Daily step goal'}</span><input name="step_goal" type="number" min="1" max="100000" step="1" required value="${esc(p.settings?.step_goal ?? 10000)}"></label>` : ''}
      <button class="btn primary" type="submit">${esc(t('save'))}</button>
    </form>`}

    <section class="card">
      <h2>${esc(t('language'))}</h2>
      <div class="segmented">
        <button data-lang="he" class="${settings.lang === 'he' ? 'on' : ''}">עברית</button>
        <button data-lang="en" class="${settings.lang === 'en' ? 'on' : ''}">English</button>
      </div>
    </section>

    ${prog && canEditProgram() ? `<section class="card">
      <h2>${esc(t('program'))}</h2>
      <p><b>${esc(prog.name)}</b></p>
      <label class="field"><span>${esc(t('programStart'))}</span><input id="prog-start" type="date" value="${esc(prog.start_date)}"></label>
      <p class="muted small">${esc(t('programStartHint'))}</p>
    </section>` : ''}

    <section class="card">
      <h2>Connected Devices</h2>
      <div class="report-row"><span>${icon('watch')} Garmin Connect</span><span class="status-pill ${gStatus === 'connected' ? 'completed' : 'planned'}">${esc(t('garminStatus')[gStatus])}</span></div>
      <p class="small"><a class="link" href="#progress-running">${esc(t('garminManage'))}</a></p>
      ${!ctx.coach?`<label class="field"><span>${L('מקור נתוני ריצה','Run data source')}</span><select id="run-source"><option value="garmin" ${source==='garmin'?'selected':''} ${gStatus!=='connected'?'disabled':''}>Garmin Connect</option><option value="phone" ${source==='phone'?'selected':''}>Phone GPS</option><option value="manual" ${source==='manual'?'selected':''}>Manual Tracking</option></select></label>`:''}
    </section>

    ${!ctx.coach ? `<section class="card" id="workout-reminder">${reminderCard(reminder)}</section>` : ''}
    <section class="card">
      <h2>${esc(t('aiPasscode'))}</h2>
      <p class="muted small">${esc(t('aiPasscodeHint'))}</p>
      <input id="passcode" type="password" autocomplete="off" value="${esc(settings.passcode || '')}">
    </section>

    <section class="card">
      <h2>${esc(t('yourData'))}</h2>
      <p class="muted small">${esc(t('exportHint'))}</p>
      <button class="btn secondary" id="export">${esc(t('exportData'))}</button>
    </section>

    ${data.mode === 'supabase' ? `<section class="card">
      <h2>${esc(t('account'))}</h2>
      ${params.get('reset') ? `<form class="inline-form" id="pw-form"><input name="pw" type="password" minlength="8" required placeholder="${esc(t('newPassword'))}" autocomplete="new-password">
        <button class="btn primary" type="submit">${esc(t('save'))}</button></form>` : ''}
      <button class="btn danger" id="sign-out">${esc(t('signOut'))}</button>
    </section>` : ''}`;

  document.getElementById('run-source')?.addEventListener('change',e=>{localStorage.setItem(sourceKey,e.target.value);toast(t('saved'))});
  bindReminder(reminderKey, reminder);
  document.getElementById('profile-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const patch = readProfile(e.target, p);
    if (ctx.coach?.current && e.target.elements.step_goal) {
      const goal = Number(e.target.elements.step_goal.value);
      if (!Number.isInteger(goal) || goal < 1 || goal > 100000) return;
      patch.settings = { ...(p.settings || {}), step_goal: goal };
    }
    ctx.profile = await data.save('profiles', patch);
    if (ctx.coach?.current) ctx.coach.current = ctx.profile;
    toast(t('saved'));
  });
  main().querySelectorAll('[data-lang]').forEach((b) =>
    b.addEventListener('click', async () => {
      setLang(b.dataset.lang);
      // The language is the signed-in person's own (a coach's choice does not change the athlete's app).
      // An athlete's own profile is ctx.profile (the latest copy: Welcome and Profile save there); ctx.me can be older.
      const me = await data.save('profiles', { ...(ctx.coach ? (ctx.me || ctx.profile) : (ctx.profile || ctx.me)), lang: b.dataset.lang });
      if (ctx.coach) ctx.me = me; else ctx.profile = ctx.me = me;
      ctx.renderShell();
      ctx.rerender();
    }),
  );
  document.getElementById('prog-start')?.addEventListener('change', async (e) => {
    if (!e.target.value) return;
    await data.save('programs', { ...prog, start_date: e.target.value });
    await refreshBundle();
    toast(t('saved'));
  });
  document.getElementById('passcode').addEventListener('change', (e) => {
    saveSettings({ passcode: e.target.value.trim() });
    toast(t('saved'));
  });
  document.getElementById('export').addEventListener('click', exportData);
  document.getElementById('sign-out')?.addEventListener('click', async () => {
    if ((await data.queueState()).pending && !confirm(t('signOutPending'))) return;
    await data.signOut();
    location.hash = '';
    location.reload();
  });
  document.getElementById('pw-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await data.updatePassword(e.target.pw.value);
      toast(t('saved'));
      location.hash = '#profile';
    } catch (err) {
      toast(errorText(err), true);
    }
  });
}

async function exportData() {
  const uid = data.userId();
  const out = { app: 'coach-talya', exported_at: new Date().toISOString(), note: 'Photos are stored separately and are not included.' };
  for (const table of data.TABLES) {
    out[table] = table === 'profiles' ? [ctx.profile] : await data.list(table, { athlete_id: uid });
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' }));
  a.download = `coach-talya-${isoDate()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---------- login ----------

export function renderAuth() {
  let signUp = false;
  const draw = () => {
    main().innerHTML = `
      <div class="auth">
        <img src="/icons/icon-192.png" alt="" width="72" height="72">
        <h1>${esc(t('appName'))}</h1>
        <p class="muted">${esc(t('authTagline'))}</p>
        <form class="card" id="auth-form">
          ${signUp ? `<label class="field"><span>${esc(t('displayName'))}</span><input name="name" required autocomplete="name"></label>` : ''}
          <label class="field"><span>${esc(t('email'))}</span><input name="email" type="email" required autocomplete="email" dir="ltr"></label>
          <label class="field"><span>${esc(t('password'))}</span><input name="password" type="password" required minlength="8" autocomplete="${signUp ? 'new-password' : 'current-password'}" dir="ltr"></label>
          <button class="btn primary block" type="submit">${esc(signUp ? t('createAccount') : t('signIn'))}</button>
          <div class="auth-links">
            <button type="button" class="link" id="toggle">${esc(signUp ? t('haveAccount') : t('noAccount'))}</button>
            ${signUp ? '' : `<button type="button" class="link" id="forgot">${esc(t('forgotPassword'))}</button>`}
          </div>
        </form>
        <div class="segmented">
          <button data-lang="he" class="${settings.lang === 'he' ? 'on' : ''}">עברית</button>
          <button data-lang="en" class="${settings.lang === 'en' ? 'on' : ''}">English</button>
        </div>
      </div>`;
    const form = document.getElementById('auth-form');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(form.querySelector('[type=submit]'), '…', async () => {
        try {
          if (signUp) {
            const r = await data.signUp(form.email.value.trim(), form.password.value, form.name.value.trim());
            if (r.needsConfirmation) return toast(t('checkEmail'));
          } else {
            await data.signIn(form.email.value.trim(), form.password.value);
          }
          ctx.afterLogin();
        } catch (err) {
          toast(errorText(err), true);
        }
      });
    });
    document.getElementById('toggle').addEventListener('click', () => {
      signUp = !signUp;
      draw();
    });
    document.getElementById('forgot')?.addEventListener('click', async () => {
      const email = form.email.value.trim();
      if (!email) return toast(t('enterEmailFirst'), true);
      try {
        await data.resetPassword(email);
        toast(t('checkEmail'));
      } catch (err) {
        toast(errorText(err), true);
      }
    });
    main().querySelectorAll('[data-lang]').forEach((b) =>
      b.addEventListener('click', () => {
        setLang(b.dataset.lang);
        ctx.renderShell();
        draw();
      }),
    );
  };
  draw();
}
