import * as L from './logic.js';
import * as store from './store.js';
import * as cloud from './cloud.js';
import { ICONS } from './icons.js';
import { buildChart, legendHTML, SERIES, shortDate } from './charts.js';

const view = document.getElementById('view');
const toastEl = document.getElementById('toast');
const dataDialog = document.getElementById('data-dialog');

const today = () => L.isoDate(new Date());
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = L.formatNumber;
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const longDate = (d) => cap(L.parseDate(d).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' }));

let toastTimer;
function toast(msg, isError = false) {
  toastEl.textContent = msg;
  toastEl.className = `show${isError ? ' error' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.className = ''; }, isError ? 6000 : 1500);
}

const prefs = { range: 30, split: false, compare: 0, period: 30 };
let current = null; // entrada abierta en el formulario
let openedToday = false;
let removed = []; // tomas borradas del día abierto, para deshacer

// ---------- Formulario diario ----------

const choices = (path, values, selected, cls = '') =>
  `<div class="choices ${cls}">${values.map((v) =>
    `<button type="button" data-set="${path}" data-value="${v}" aria-pressed="${selected === v}">${v}</button>`).join('')}</div>`;

const options = (path, list, selected) =>
  `<div class="choices levels cols-${list.length}">${list.map(([v, label]) =>
    `<button type="button" data-set="${path}" data-value="${v}" ${typeof v === 'string' ? 'data-text' : ''} aria-pressed="${selected === v}">${label}</button>`).join('')}</div>`;

const stepper = (path, value, label) => `
  <div class="stepper">
    <button type="button" data-step="${path}" data-delta="-1" aria-label="Restar: ${label}">−</button>
    <output data-out="${path}">${value ?? '—'}</output>
    <button type="button" data-step="${path}" data-delta="1" aria-label="Sumar: ${label}">+</button>
  </div>`;

const DOSES = [0.25, 0.5, 1];

const medRow = (m, i, isToday) => `
  <div class="med">
    <label class="med-name">Nombre<input type="text" data-med="${i}" data-field="name" value="${esc(m.name)}" list="med-names" autocomplete="off" maxlength="80"></label>
    <label>Dosis (mg)<input type="text" inputmode="decimal" data-med="${i}" data-field="dose" value="${m.dose == null ? '' : String(m.dose).replace('.', ',')}" placeholder="0,5" autocomplete="off"></label>
    <label>Hora<input type="time" data-med="${i}" data-field="time" value="${m.time}"></label>
    <button type="button" class="icon" data-action="del-med" data-index="${i}" aria-label="Quitar toma">✕</button>
    ${m.name.trim().toLowerCase() === L.DEFAULT_MED.toLowerCase() ? `<div class="doses">${DOSES.map((d) =>
      `<button type="button" data-action="dose" data-index="${i}" data-dose="${d}" aria-pressed="${m.dose === d}">${num(d, 3)} mg</button>`).join('')}</div>` : ''}
    ${isToday ? `<button type="button" class="now" data-action="now" data-index="${i}">Poner la hora actual</button>` : ''}
  </div>`;

function medNames() {
  const names = new Set([L.DEFAULT_MED]);
  for (const e of store.allEntries()) for (const m of e.meds) if (m.name.trim()) names.add(m.name.trim());
  return [...names];
}

const previousMeds = (date) =>
  store.allEntries().filter((e) => e.date < date && !e.noMeds && e.meds.some((m) => m.dose != null)).pop();

const factorField = (f, v) => {
  const path = `factors.${f.key}`;
  if (f.kind === 'count') {
    return `<div class="field inline"><span>${f.label} <small>${f.unit}</small></span>${stepper(path, v === true ? 'sí' : v, f.label)}</div>`;
  }
  return `<div class="field"><span>${f.label}</span><div class="choices levels">${f.levels.map((name, n) =>
    `<button type="button" data-set="${path}" data-value="${n}" aria-pressed="${v === n}">${name}</button>`).join('')}</div></div>`;
};

function backupReminder() {
  const config = cloud.getConfig();
  if (config) {
    // Con copia automática solo se avisa si lleva varios días sin poder subir.
    return !!config.error && Date.now() - new Date(config.lastSync || 0) > 3 * 864e5;
  }
  const last = store.lastBackup();
  const old = !last || Date.now() - new Date(last) > 14 * 864e5;
  return old && store.allEntries().length >= 7;
}

/** Aviso corto en "Hoy" si el día anterior quedó a medias. */
function yesterdayReminder(date) {
  const y = L.addDays(date, -1);
  const saved = store.getEntry(y);
  const entry = saved && !L.isEmpty(saved) ? saved : null;
  // Sin historial anterior no hay nada que reclamar (primer uso).
  if (entry ? entry.anxiety.night != null : !store.allEntries().some((e) => e.date < y)) return '';
  const what = entry ? 'sin la ansiedad de la noche' : 'sin cargar';
  return `<button type="button" class="reminder soft" data-action="go-day" data-date="${y}">Ayer quedó ${what}. Tocá para completarlo.</button>`;
}

function dailyBlock(e) {
  const { daily } = store.getSettings();
  // También se muestran las ya tildadas que después se quitaron de la lista.
  const list = [...daily, ...e.daily.filter((n) => !daily.some((d) => d.name === n)).map((name) => ({ name, dose: '' }))];
  return `
    ${list.length ? `<div class="daily-meds">${list.map((d) =>
      `<label class="check"><input type="checkbox" data-daily="${esc(d.name)}" ${e.daily.includes(d.name) ? 'checked' : ''}> <span>${esc(d.name)}${d.dose ? ` <small>${esc(d.dose)}</small>` : ''}</span></label>`).join('')}</div>` : ''}
    <details class="manage">
      <summary>${daily.length ? 'Editar mis tomas diarias' : 'Agregar una toma diaria (para tildar)'}</summary>
      ${daily.map((d) => `<p class="managed"><span>${esc(d.name)}</span><button type="button" class="icon" data-action="del-daily" data-name="${esc(d.name)}" aria-label="Quitar ${esc(d.name)} de la lista">✕</button></p>`).join('')}
      <div class="row">
        <label>Nombre<input type="text" id="daily-name" data-enter="add-daily" maxlength="60"></label>
        <label>Dosis (opcional)<input type="text" id="daily-dose" data-enter="add-daily" maxlength="30"></label>
      </div>
      <button type="button" data-action="add-daily">Agregar a la lista</button>
    </details>`;
}

function anxietySummary(e) {
  const n = L.momentCount(e);
  if (n) return `Promedio <b>${num(L.anxietyValue(e))}</b> · máximo <b>${L.anxietyPeak(e)}</b> · ${n} de 3 momentos`;
  return e.anxiety.level != null ? `Nivel general cargado antes: <b>${e.anxiety.level}</b>` : 'Cargá los momentos que puedas.';
}

function trainingBlock(e) {
  return `<div id="training" class="sub" ${e.factors.gym ? '' : 'hidden'}>
    <div class="field"><span>Tipo</span>${options('training.type', L.TRAINING.type, e.training.type)}</div>
    <div class="field"><span>Intensidad</span>${options('training.intensity', L.TRAINING.intensity, e.training.intensity)}</div>
    <div class="field"><span>Momento</span>${options('training.time', L.TRAINING.time, e.training.time)}</div>
  </div>`;
}

const boolCheck = (f, e) =>
  `<label class="check"><input type="checkbox" data-path="factors.${f.key}" ${e.factors[f.key] ? 'checked' : ''}> ${f.label}</label>${f.key === 'gym' ? trainingBlock(e) : ''}`;

function tagBlock(e) {
  const { tags } = store.getSettings();
  const list = [...new Set([...tags, ...e.tags])];
  return `
    <div class="tags">${list.map((t) => `<button type="button" data-action="tag" data-name="${esc(t)}" aria-pressed="${e.tags.includes(t)}">${esc(t)}</button>`).join('')}</div>
    <div class="row add-tag">
      <input type="text" id="tag-name" data-enter="add-tag" maxlength="40" placeholder="Nueva etiqueta" aria-label="Nueva etiqueta">
      <button type="button" data-action="add-tag">Agregar</button>
    </div>
    ${tags.length ? `<details class="manage"><summary>Editar etiquetas</summary>${tags.map((t) =>
      `<p class="managed"><span>${esc(t)}</span><button type="button" class="icon" data-action="del-tag" data-name="${esc(t)}" aria-label="Quitar ${esc(t)} de la lista">✕</button></p>`).join('')}</details>` : ''}`;
}

const heading = (icon, title, sub = '', section = '') =>
  `<h2>${ICONS[icon]}<span class="title">${title}${sub ? `<small>${sub}</small>` : ''}</span>${section ? `<span class="mark" data-mark="${section}" title="Cargado">${ICONS.done}</span>` : ''}</h2>`;

/** En iPhone, Safari y la app instalada guardan por separado: avisar antes de cargar en el lugar equivocado. */
function installHint() {
  const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent);
  if (!iphone || navigator.standalone || store.allEntries().length) return '';
  return '<p class="reminder">Estás en el navegador. Si ya instalaste la app, abrila desde su ícono: acá los datos se guardan aparte.</p>';
}

const emptyState = (text, link = true) =>
  `<div class="card empty">${ICONS.moon}<span>${text}</span>${link ? '<a href="#/hoy">Cargar el día de hoy</a>' : ''}</div>`;

/** Tilde en el título de las secciones que ya tienen algo cargado. */
function updateMarks() {
  const done = {
    sleep: !!(current.sleep.bed && current.sleep.wake),
    meds: L.totalMg(current) != null,
    anxiety: L.anxietyValue(current) != null,
  };
  for (const [key, on] of Object.entries(done)) view.querySelector(`[data-mark="${key}"]`)?.classList.toggle('on', on);
}

function renderForm(date) {
  if (current?.date !== date) removed = [];
  current = store.getEntry(date) || L.emptyEntry(date);
  const e = current;
  const isToday = date === today();
  const saved = !!store.getEntry(date);
  const prev = previousMeds(date);
  const main = L.FACTORS.filter((f) => !f.occasional && f.kind !== 'bool');
  const bools = L.FACTORS.filter((f) => f.kind === 'bool' && (!f.legacy || e.factors[f.key]));
  const occasional = L.FACTORS.filter((f) => f.occasional);

  view.innerHTML = `
    ${isToday ? installHint() : ''}
    ${isToday && backupReminder() ? `<button type="button" class="reminder" data-action="backup">${cloud.getConfig() ? 'La copia automática está fallando. Tocá para revisarla.' : 'Hace más de 14 días que no hacés un backup. Tocá para guardarlo.'}</button>` : ''}
    <div class="datebar">
      <button type="button" class="icon" data-action="go-day" data-date="${L.addDays(date, -1)}" aria-label="Día anterior">‹</button>
      <div><strong>${isToday ? 'Hoy' : longDate(date)}</strong><span>${isToday ? longDate(date) : L.parseDate(date).getFullYear()}</span></div>
      <button type="button" class="icon" data-action="go-day" data-date="${L.addDays(date, 1)}" aria-label="Día siguiente" ${date >= today() ? 'disabled' : ''}>›</button>
    </div>
    ${isToday && new Date().getHours() < 4 ? `<button type="button" class="reminder" data-action="go-day" data-date="${L.addDays(date, -1)}">Es de madrugada: acá estás cargando el día nuevo. Tocá para completar el de ayer.</button>` : isToday ? yesterdayReminder(date) : ''}
    <p id="status" class="status">${saved ? 'Guardado ✓' : 'Sin cargar todavía. Se guarda solo.'}</p>

    <form autocomplete="off">
      <section class="card">
        ${heading('moon', 'Sueño', 'La noche que terminó este día', 'sleep')}
        <div class="row">
          <label>Me acosté<input type="time" data-path="sleep.bed" value="${e.sleep.bed}"></label>
          <label>Me levanté<input type="time" data-path="sleep.wake" value="${e.sleep.wake}"></label>
        </div>
        <p class="total">Dormí <strong id="hours">${L.formatHours(L.sleepHours(e))}</strong></p>
        <div class="field inline"><span>Despertares de noche</span>${stepper('sleep.awakenings', e.sleep.awakenings, 'despertares')}</div>
        <div class="field"><span>Calidad del sueño <small>1 mala · 5 muy buena</small></span>${choices('sleep.quality', [1, 2, 3, 4, 5], e.sleep.quality)}</div>
        <div class="field"><span>Cómo me levanté <small>1 muy cansado · 5 descansado</small></span>${choices('sleep.feeling', [1, 2, 3, 4, 5], e.sleep.feeling)}</div>
      </section>

      <section class="card">
        ${heading('pill', 'Medicación', '', 'meds')}
        ${dailyBlock(e)}
        <label class="check no-meds"><input type="checkbox" data-action="no-meds" ${e.noMeds ? 'checked' : ''}> Hoy no tomé clonazepam ni otras tomas</label>
        <div id="meds" ${e.noMeds ? 'hidden' : ''}>
          ${e.meds.map((m, i) => medRow(m, i, isToday)).join('')}
          ${removed.length ? '<p class="undo">Toma borrada <button type="button" data-action="undo-med">Deshacer</button></p>' : ''}
          <div class="row">
            <button type="button" data-action="add-med">+ Agregar toma</button>
            ${prev ? `<button type="button" data-action="copy-meds">Repetir las del ${shortDate(prev.date)}</button>` : ''}
          </div>
        </div>
        <datalist id="med-names">${medNames().map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
        <p class="total">Total del día <strong id="total-mg"></strong></p>
      </section>

      <section class="card">
        ${heading('pulse', 'Ansiedad', '0 nada · 10 máxima', 'anxiety')}
        ${L.MOMENTS.map((m) => `<div class="field"><span>${m.label}</span>${choices(`anxiety.${m.key}`, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], e.anxiety[m.key], 'scale')}</div>`).join('')}
        <p class="note-line" id="anxiety-summary">${anxietySummary(e)}</p>
      </section>

      <section class="card">
        ${heading('list', 'Factores del día')}
        <div class="factor-group">${main.map((f) => factorField(f, e.factors[f.key])).join('')}</div>
        <div class="checks">${bools.map((f) => boolCheck(f, e)).join('')}</div>
        <details ${occasional.some((f) => L.hasFactor(e, f)) ? 'open' : ''}>
          <summary>Ocasionales: cigarrillo, habano, marihuana</summary>
          <div class="factor-group">${occasional.map((f) => factorField(f, e.factors[f.key])).join('')}</div>
        </details>
      </section>

      <section class="card">
        ${heading('pencil', '<label for="note">¿Qué fue distinto hoy?</label>')}
        ${tagBlock(e)}
        <textarea id="note" data-path="note" rows="3" maxlength="5000" placeholder="Detalle (opcional)">${esc(e.note)}</textarea>
      </section>

      <button type="button" class="danger" data-action="del-day" ${saved ? '' : 'hidden'}>Borrar este día</button>
    </form>`;
  updateTotals();
}

function updateTotals() {
  document.getElementById('hours').textContent = L.formatHours(L.sleepHours(current));
  const mg = L.totalMg(current);
  document.getElementById('total-mg').textContent = mg == null ? '—' : `${num(mg, 3)} mg`;
  document.getElementById('anxiety-summary').innerHTML = anxietySummary(current);
  updateMarks();
}

function save() {
  const status = document.getElementById('status');
  try {
    store.saveEntry(current);
    status.textContent = 'Guardado ✓';
    status.classList.remove('error');
    view.querySelector('[data-action=del-day]').hidden = false;
  } catch {
    status.textContent = 'No se pudo guardar.';
    status.classList.add('error');
    toast('No se pudo guardar: revisá el espacio libre o el modo privado del navegador.', true);
  }
  updateTotals();
}

const getPath = (path) => path.split('.').reduce((o, k) => o[k], current);
function setPath(path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((o, k) => o[k], current)[last] = value;
}

function onFormInput(el) {
  if (el.dataset.path) {
    setPath(el.dataset.path, el.type === 'checkbox' ? el.checked : el.value);
    if (el.dataset.path === 'factors.gym') {
      document.getElementById('training').hidden = !el.checked;
      if (!el.checked) {
        current.training = { type: '', intensity: null, time: '' };
        for (const b of document.querySelectorAll('#training button')) b.setAttribute('aria-pressed', 'false');
      }
    }
  } else if (el.dataset.daily !== undefined) {
    current.daily = current.daily.filter((n) => n !== el.dataset.daily);
    if (el.checked) current.daily.push(el.dataset.daily);
  } else if (el.dataset.med !== undefined) {
    const med = current.meds[Number(el.dataset.med)];
    if (!med) return redraw(); // la toma cambió desde otro dispositivo
    const { field } = el.dataset;
    if (field === 'dose') {
      med.dose = L.parseDose(el.value);
      for (const b of el.closest('.med').querySelectorAll('.doses button')) b.setAttribute('aria-pressed', String(Number(b.dataset.dose) === med.dose));
      el.classList.toggle('invalid', el.value.trim() !== '' && med.dose == null);
    } else med[field] = el.value;
  } else if (el.dataset.action === 'no-meds') {
    current.noMeds = el.checked;
    document.getElementById('meds').hidden = el.checked;
  } else return;
  save();
}

const redraw = () => {
  const y = scrollY;
  renderForm(current.date);
  scrollTo(0, y);
};
const redrawMeds = () => { save(); redraw(); };

/** Agrega a las listas propias (etiquetas o tomas diarias) y vuelve a dibujar. */
function addOwn(kind) {
  const input = document.getElementById(kind === 'tags' ? 'tag-name' : 'daily-name');
  const name = input.value.trim();
  if (!name) return input.focus();
  const settings = store.getSettings();
  if (kind === 'tags') {
    settings.tags.push(name);
    if (!current.tags.includes(name)) current.tags.push(name);
  } else {
    settings.daily.push({ name, dose: document.getElementById('daily-dose').value });
  }
  try { store.saveSettings(settings); } catch { return toast('No se pudo guardar.', true); }
  if (kind === 'tags') save();
  redraw();
}

function onFormClick(btn) {
  const { set, value, step, delta, action, name } = btn.dataset;
  if (set) {
    const isText = 'text' in btn.dataset;
    const v = isText ? value : Number(value);
    // Tocar de nuevo borra; en los factores, borrar es volver a "No".
    const empty = set.startsWith('factors.') ? 0 : isText ? '' : null;
    const next = getPath(set) === v ? empty : v;
    setPath(set, next);
    for (const b of btn.parentElement.children) b.setAttribute('aria-pressed', String(b.dataset.value === String(next)));
    save();
  } else if (step) {
    const before = getPath(step);
    // Desde "sin dato", el primer toque de − marca 0 y el de + marca 1.
    const next = Math.min(99, Math.max(0, (before === true ? 1 : before ?? 0) + Number(delta)));
    setPath(step, next);
    view.querySelector(`[data-out="${step}"]`).textContent = next;
    save();
  } else if (action === 'tag') {
    const on = !current.tags.includes(name);
    current.tags = current.tags.filter((t) => t !== name);
    if (on) current.tags.push(name);
    btn.setAttribute('aria-pressed', String(on));
    save();
  } else if (action === 'add-tag') addOwn('tags');
  else if (action === 'add-daily') addOwn('daily');
  else if (action === 'del-tag' || action === 'del-daily') {
    if (!confirm(`¿Quitar "${name}" de la lista? Los días ya cargados no se tocan.`)) return;
    const settings = store.getSettings();
    if (action === 'del-tag') settings.tags = settings.tags.filter((t) => t !== name);
    else settings.daily = settings.daily.filter((d) => d.name !== name);
    store.saveSettings(settings);
    redraw();
  } else if (action === 'dose') {
    const i = Number(btn.dataset.index);
    const dose = Number(btn.dataset.dose);
    current.meds[i].dose = dose;
    const input = view.querySelector(`[data-med="${i}"][data-field="dose"]`);
    input.value = String(dose).replace('.', ',');
    input.classList.remove('invalid');
    for (const b of btn.parentElement.children) b.setAttribute('aria-pressed', String(b === btn));
    save();
  } else if (action === 'add-med') {
    current.meds.push({ name: '', dose: null, time: '' });
    redrawMeds();
  } else if (action === 'del-med') {
    const index = Number(btn.dataset.index);
    removed.push({ index, med: current.meds.splice(index, 1)[0] });
    redrawMeds();
  } else if (action === 'undo-med') {
    const { index, med } = removed.pop();
    current.meds.splice(index, 0, med);
    redrawMeds();
  } else if (action === 'now') {
    const time = new Date().toTimeString().slice(0, 5);
    current.meds[Number(btn.dataset.index)].time = time;
    view.querySelector(`[data-med="${btn.dataset.index}"][data-field="time"]`).value = time;
    save();
  } else if (action === 'backup') {
    document.getElementById('data-button').click();
  } else if (action === 'copy-meds') {
    const prev = previousMeds(current.date);
    if (current.meds.some((m) => m.dose != null) && !confirm('¿Reemplazar las tomas cargadas?')) return;
    current.meds = prev.meds.filter((m) => m.dose != null);
    removed = [];
    redrawMeds();
  } else if (action === 'del-day') {
    if (!confirm(`¿Borrar el registro del ${longDate(current.date).toLowerCase()}? No se puede deshacer.`)) return;
    store.deleteEntry(current.date);
    removed = [];
    toast('Día borrado');
    renderForm(current.date);
  }
}

// ---------- Historial ----------

const monthName = (d) => cap(L.parseDate(d).toLocaleDateString('es-AR', { month: 'long', year: 'numeric' }));

function dayItem(e) {
  const d = L.parseDate(e.date);
  return `<li><a href="#/dia/${e.date}" aria-label="${longDate(e.date)}">
    <span class="day-badge"><small>${d.toLocaleDateString('es-AR', { weekday: 'short' }).replace('.', '')}</small><b>${d.getDate()}</b></span>
    <span class="day-body">
      <span class="chips">
        <span><i class="key key-hours"></i>${L.formatHours(L.sleepHours(e))}</span>
        <span><i class="key key-anx"></i>Ansiedad ${num(L.anxietyValue(e))}${L.momentCount(e) > 1 ? ` (máx. ${L.anxietyPeak(e)})` : ''}</span>
        <span><i class="key key-mg"></i>${SERIES[2].fmt(L.clonazepamMg(e))}</span>
      </span>
      ${e.note || e.tags.length ? `<em>${esc([...e.tags, e.note].filter(Boolean).join(' · '))}</em>` : ''}
    </span>
  </a></li>`;
}

function missingCard() {
  const missing = L.missingDays(store.allEntries().map((e) => e.date), today(), 14);
  if (!missing.length) return '';
  return `<div class="card missing"><h2>Sin cargar <small>en los últimos 14 días</small></h2><p>${missing.reverse().map((d) =>
    `<a href="#/dia/${d}" aria-label="${longDate(d)}">${L.parseDate(d).toLocaleDateString('es-AR', { weekday: 'short' }).replace('.', '')} ${shortDate(d)}</a>`).join('')}</p></div>`;
}

function renderHistory() {
  const months = new Map();
  for (const e of store.allEntries().reverse()) {
    const key = e.date.slice(0, 7);
    if (!months.has(key)) months.set(key, []);
    months.get(key).push(e);
  }
  view.innerHTML = `
    <h1>Historial</h1>
    <div class="card">
      <label>Cargar o editar otro día<input type="date" id="pick-day" max="${today()}"></label>
    </div>
    ${months.size ? missingCard() : emptyState('Todavía no hay días cargados.')}
    ${[...months.values()].map((list) => `<h3>${monthName(list[0].date)}</h3><ul class="days">${list.map(dayItem).join('')}</ul>`).join('')}`;
}

// ---------- Gráficos ----------

const segmented = (name, options, selected) =>
  `<div class="segmented">${options.map(([v, label]) =>
    `<button type="button" data-pref="${name}" data-value="${v}" aria-pressed="${selected === v}">${label}</button>`).join('')}</div>`;

const entryMap = () => new Map(store.allEntries().map((e) => [e.date, e]));

function renderCharts() {
  if (!store.allEntries().length) {
    view.innerHTML = `<h1>Gráficos</h1>${emptyState('Cuando cargues días, acá vas a ver sueño, ansiedad y clonazepam.')}`;
    return;
  }
  const dates = L.lastDays(today(), prefs.range);
  const byDate = entryMap();
  view.innerHTML = `
    <h1>Gráficos</h1>
    ${segmented('range', [[14, '14 días'], [30, '30 días'], [90, '90 días']], prefs.range)}
    ${segmented('split', [[false, 'Superpuestos'], [true, 'Separados']], prefs.split)}
    <div class="card">
      ${legendHTML()}
      <div id="chart"></div>
      <div id="readout" class="readout" aria-live="polite"></div>
    </div>`;

  const holder = document.getElementById('chart');
  const { svg, xs } = buildChart(dates, byDate, { width: Math.max(280, holder.clientWidth), split: prefs.split });
  holder.innerHTML = svg;
  const el = holder.querySelector('svg');
  const cursor = el.querySelector('.cursor');
  const readout = document.getElementById('readout');

  const select = (i) => {
    const d = dates[i], e = byDate.get(d);
    cursor.setAttribute('x1', xs[i]);
    cursor.setAttribute('x2', xs[i]);
    cursor.setAttribute('visibility', 'visible');
    readout.innerHTML = `<strong>${longDate(d)}</strong>
      ${e ? SERIES.map((s) => `<span><i class="key key-${s.key}"></i>${s.label}: <b>${s.fmt(s.get(e))}</b></span>`).join('') +
        `<a href="#/dia/${d}">Abrir el día</a>` : '<span>Sin registro.</span>'}`;
  };
  const pick = (ev) => {
    const box = el.getBoundingClientRect();
    const x = ((ev.clientX - box.left) / box.width) * el.viewBox.baseVal.width;
    select(xs.reduce((best, v, i) => (Math.abs(v - x) < Math.abs(xs[best] - x) ? i : best), 0));
  };
  el.addEventListener('pointerdown', pick);
  el.addEventListener('pointermove', pick);

  const last = dates.findLastIndex((d) => byDate.has(d));
  if (last >= 0) select(last);
  else readout.textContent = 'No hay registros en este período.';
}

// ---------- Comparación ----------

function renderCompare() {
  let list = store.allEntries();
  if (prefs.compare) {
    const from = L.addDays(today(), 1 - prefs.compare);
    list = list.filter((e) => e.date >= from);
  }
  const r = L.compareGroups(list);
  const bar = (ratio) => `<svg class="bar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect class="track" width="100" height="6"/><rect class="fill" width="${ratio * 100}" height="6"/></svg>`;
  const metric = (s, total) => `<td><b>${num(s.value, 2)}</b>${s.value != null && s.n < total ? `<small>${s.n} de ${total} días con dato</small>` : ''}</td>`;
  const factor = (s, f) => `<td>${s.ratio == null ? '<b>—</b>' : `<b>${Math.round(s.ratio * 100)}%</b><small>${s.days} de ${s.total} días</small>${bar(s.ratio)}${f.kind === 'bool' || s.average == null ? '' : `<small>promedio ${num(s.average, 1)}</small>`}${s.detail ? `<small>${s.detail}</small>` : ''}`}</td>`;
  const measure = (f) => (f.kind === 'count' ? `<small>promedio en ${f.unit} por día</small>` : f.kind === 'level' ? `<small>promedio de 0 (no) a 3 (${f.levels[3].toLowerCase()})</small>` : '');
  const head = `<thead><tr><th></th><th>Ansiedad alta<small>algún momento 7 o más · ${r.high} ${r.high === 1 ? 'día' : 'días'}</small></th><th>Ansiedad baja<small>ninguno más de 3 · ${r.low} ${r.low === 1 ? 'día' : 'días'}</small></th></tr></thead>`;

  view.innerHTML = `
    <h1>Comparación</h1>
    ${segmented('compare', [[30, '30 días'], [90, '90 días'], [0, 'Todo']], prefs.compare)}
    ${r.high + r.low === 0 ? emptyState('Todavía no hay días con algún momento de 7 o más, ni días que no pasen de 3, en este período.', !store.allEntries().length) : `
    <div class="card">
      <h2>Promedios</h2>
      <table class="compare">${head}<tbody>
        ${r.metrics.map((m) => `<tr><th scope="row">${m.label}</th>${metric(m.high, r.high)}${metric(m.low, r.low)}</tr>`).join('')}
      </tbody></table>
    </div>
    <div class="card">
      <h2>Factores <small>en qué porcentaje de los días estuvo</small></h2>
      <table class="compare">${head}<tbody>
        ${r.factors.map((f) => `<tr><th scope="row">${esc(f.label)}${measure(f.factor)}</th>${factor(f.high, f.factor)}${factor(f.low, f.factor)}</tr>`).join('')}
      </tbody></table>
    </div>`}
    <p class="hint">Los factores y la ansiedad son del mismo día; el sueño es el de la noche que terminó ese día. Un día cuenta con los momentos que hayas cargado.</p>`;
}

// ---------- Resumen para la consulta ----------

function renderSummary() {
  const days = prefs.period;
  const dates = L.lastDays(today(), days);
  const byDate = entryMap();
  const list = dates.map((d) => byDate.get(d)).filter(Boolean);
  const n = list.length;
  const avg = (get) => L.mean(list.map(get));
  const clona = list.map(L.clonazepamMg).filter((v) => v != null);

  const others = new Map();
  for (const e of list) {
    if (e.noMeds) continue;
    for (const m of e.meds) {
      const name = m.name.trim() || 'Sin nombre';
      if (m.dose == null || name.toLowerCase() === L.DEFAULT_MED.toLowerCase()) continue;
      const o = others.get(name.toLowerCase()) || { name, days: new Set(), mg: 0 };
      o.days.add(e.date);
      o.mg += m.dose;
      others.set(name.toLowerCase(), o);
    }
  }

  const stat = (label, value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
  const v = (x) => (x == null ? '—' : x);
  const count = (n) => `<b>${n}</b> ${n === 1 ? 'día' : 'días'}`;
  const dailyNames = [...new Set([...store.getSettings().daily.map((d) => d.name), ...list.flatMap((e) => e.daily)])];
  const tags = [...new Set(list.flatMap((e) => e.tags))];
  const training = L.trainingDetail(list);
  const factorLine = (f) => {
    const days = list.filter((e) => L.hasFactor(e, f)).length;
    const average = L.mean(list.map((e) => L.factorAmount(e, f)));
    if (f.key === 'gym') return `<li>${f.label}: ${count(days)}${training ? ` · ${training}` : ''}</li>`;
    const extra = !days || average == null ? '' : f.kind === 'count' ? ` · ${num(average)} por día en promedio` : ` · promedio ${num(average)} de 3`;
    return `<li>${f.label}: <b>${days}</b> ${days === 1 ? 'día' : 'días'}${extra}</li>`;
  };

  view.innerHTML = `
    <div class="no-print actions">
      ${segmented('period', [[30, '30 días'], [60, '60 días'], [90, '90 días']], days)}
      <button type="button" class="primary" data-action="print">Imprimir o guardar PDF</button>
      <div class="row">
        <button type="button" data-action="csv" data-scope="${days}">CSV ${days} días</button>
        <button type="button" data-action="csv" data-scope="all">CSV completo</button>
      </div>
    </div>
    <article class="report">
      <h1>Resumen de los últimos ${days} días</h1>
      <p>${shortDate(dates[0])}/${dates[0].slice(0, 4)} al ${shortDate(dates.at(-1))}/${dates.at(-1).slice(0, 4)} · ${n} de ${days} días registrados</p>
      ${n === 0 ? emptyState('No hay registros en este período.') : `
      <dl class="stats">
        ${stat('Sueño promedio', L.formatHours(avg(L.sleepHours)))}
        ${stat('Despertares promedio', num(avg((e) => e.sleep.awakenings)))}
        ${stat('Calidad del sueño (1-5)', num(avg((e) => e.sleep.quality)))}
        ${stat('Cómo me levanté (1-5)', num(avg((e) => e.sleep.feeling)))}
        ${stat('Ansiedad promedio (0-10)', num(avg(L.anxietyValue)))}
        ${stat('Días con algún momento de 7 o más', list.filter((e) => L.anxietyPeak(e) >= 7).length)}
        ${stat('Clonazepam promedio por día', clona.length ? `${num(L.mean(clona), 3)} mg` : '—')}
        ${stat('Clonazepam total del período', clona.length ? `${num(clona.reduce((a, b) => a + b, 0), 3)} mg` : '—')}
      </dl>
      ${others.size ? `<h2>Otra medicación</h2><ul>${[...others.values()].map((o) => `<li>${esc(o.name)}: ${o.days.size} ${o.days.size === 1 ? 'día' : 'días'}, ${num(o.mg, 3)} mg en total</li>`).join('')}</ul>` : ''}
      ${dailyNames.length ? `<h2>Tomas diarias <small>sobre ${n} días registrados</small></h2><ul>${dailyNames.map((name) =>
        `<li>${esc(name)}: ${count(list.filter((e) => e.daily.includes(name)).length)}</li>`).join('')}</ul>` : ''}
      <h2>Factores <small>días sobre ${n} registrados</small></h2>
      <ul class="factor-list">${L.FACTORS.filter((f) => !f.legacy || list.some((e) => L.hasFactor(e, f))).map(factorLine).join('')}${tags.map((t) =>
        `<li>${esc(t)}: ${count(list.filter((e) => e.tags.includes(t)).length)}</li>`).join('')}</ul>
      <section class="evolution">
        <h2>Evolución</h2>
        ${legendHTML()}
        <div class="screen-only">${buildChart(dates, byDate, { width: Math.max(280, Math.min(600, view.clientWidth - 58)), split: true }).svg}</div>
        <div class="print-only">${buildChart(dates, byDate, { width: 700, split: true }).svg}</div>
      </section>
      <h2>Día por día</h2>
      <div class="scroll"><table class="daily">
        <thead><tr><th>Día</th><th>Acosté</th><th>Levanté</th><th>Sueño</th><th>Desp.</th><th>Calidad</th><th>Al levantarme</th><th>Ansiedad<small>prom. (M/T/N)</small></th><th>Medicación</th><th>Factores</th></tr></thead>
        <tbody>${list.map((e) => {
          const moments = L.MOMENTS.some((m) => e.anxiety[m.key] != null)
            ? ` (${L.MOMENTS.map((m) => v(e.anxiety[m.key])).join('/')})` : '';
          const factors = [...L.FACTORS.filter((f) => L.hasFactor(e, f)).map((f) => L.factorText(e, f)), ...e.tags];
          const meds = [L.medsText(e), ...e.daily].filter(Boolean).join(' + ');
          return `<tr><td>${shortDate(e.date)}</td><td>${e.sleep.bed || '—'}</td><td>${e.sleep.wake || '—'}</td><td>${L.formatHours(L.sleepHours(e))}</td><td>${v(e.sleep.awakenings)}</td><td>${v(e.sleep.quality)}</td><td>${v(e.sleep.feeling)}</td><td>${num(L.anxietyValue(e))}${moments}</td><td>${esc(meds || '—')}</td><td>${esc(factors.join(', ')) || '—'}</td></tr>`;
        }).join('')}</tbody>
      </table></div>
      ${list.some((e) => e.note) ? `<h2>Notas</h2><ul class="notes">${list.filter((e) => e.note).map((e) => `<li><b>${shortDate(e.date)}</b> ${esc(e.note)}</li>`).join('')}</ul>` : ''}`}
    </article>`;
}

// ---------- Archivos: CSV y backup ----------

/** En el celular abre el menú de compartir; si no se puede, descarga el archivo. */
async function deliver(name, content, type) {
  const file = new File([content], name, { type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (err) { if (err.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return true;
}

async function exportCSV(scope) {
  let list = store.allEntries();
  if (scope !== 'all') {
    const from = L.addDays(today(), 1 - Number(scope));
    list = list.filter((e) => e.date >= from && e.date <= today());
  }
  if (!list.length) return toast('No hay datos para exportar.', true);
  await deliver(`registro-diario-${today()}.csv`, '\uFEFF' + L.toCSV(list), 'text/csv');
}

function updateDataDialog() {
  const last = store.lastBackup();
  const count = store.allEntries().length;
  document.getElementById('data-info').textContent =
    `${count} ${count === 1 ? 'día guardado' : 'días guardados'} en este dispositivo. ` +
    (last ? `Último backup manual: ${new Date(last).toLocaleDateString('es-AR')}.` : 'Todavía no hiciste ningún backup manual.');
  updateCloud();
}

function updateCloud() {
  const c = cloud.getConfig();
  const when = c?.lastSync ? new Date(c.lastSync).toLocaleString('es-AR', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '';
  const status = document.getElementById('cloud-status');
  status.textContent = !c ? 'Sin activar.'
    : c.error ? `No se pudo subir: ${c.error}${when ? ` Última copia: ${when}.` : ''}`
    : `Activada. Última copia: ${when || 'todavía no se subió nada'}.`;
  status.classList.toggle('error', !!c?.error);
  document.getElementById('cloud-form').hidden = !!c;
  document.getElementById('cloud-on').hidden = !c;
}

document.getElementById('data-button').addEventListener('click', () => { updateDataDialog(); dataDialog.showModal(); });

document.getElementById('export-json').addEventListener('click', async () => {
  if (store.hasLoadError()) return toast('No se pudieron leer los datos guardados.', true);
  if (await deliver(`registro-diario-backup-${today()}.json`, store.backupJSON(), 'application/json')) {
    store.markBackup();
    updateDataDialog();
  }
});

document.getElementById('import-json').addEventListener('change', async (ev) => {
  const file = ev.target.files[0];
  ev.target.value = '';
  if (!file) return;
  try {
    const p = store.previewImport(await file.text());
    const msg = `Días nuevos: ${p.added}\nDías que se actualizan: ${p.updated}\nDías que se dejan como están: ${p.kept}` +
      (p.skipped ? `\nEntradas inválidas que se ignoran: ${p.skipped}` : '') + '\n\n¿Importar?';
    if (!confirm(msg)) return;
    store.applyImport(p);
    dataDialog.close();
    route();
    toast('Backup importado');
  } catch (err) {
    toast(err.message || 'No se pudo importar.', true);
  }
});

// ---------- Copia automática ----------

const showPass = (on) => {
  document.getElementById('cloud-pass').type = on ? 'text' : 'password';
  document.getElementById('cloud-show').checked = on;
};
document.getElementById('cloud-show').addEventListener('change', (ev) => showPass(ev.target.checked));

document.getElementById('cloud-connect').addEventListener('click', async (ev) => {
  const button = ev.currentTarget;
  const url = document.getElementById('cloud-url').value.trim();
  const pass = document.getElementById('cloud-pass').value.trim();
  const status = document.getElementById('cloud-status');
  button.disabled = true;
  status.classList.remove('error');
  status.textContent = 'Conectando…';
  try {
    const restored = await cloud.connect(url, pass);
    document.getElementById('cloud-pass').value = '';
    showPass(false);
    updateDataDialog();
    route();
    toast(restored ? `Copia activada. Se recuperaron ${restored} días.` : 'Copia automática activada');
  } catch (err) {
    updateCloud();
    status.textContent = err.message;
    status.classList.add('error');
  } finally {
    button.disabled = false;
  }
});

document.getElementById('cloud-now').addEventListener('click', async () => {
  cloud.schedule();
  await cloud.flush();
  await cloud.flush(); // por si ya había una subida en curso
  updateCloud();
});

document.getElementById('cloud-off').addEventListener('click', () => {
  if (confirm('¿Desactivar la copia automática? Lo que ya está en tu Drive no se borra.')) cloud.disconnect();
});

store.onChange(() => cloud.schedule());
cloud.onStatus(updateCloud);
addEventListener('online', () => cloud.flush(true));
document.addEventListener('visibilitychange', () => cloud.flush(!document.hidden));
// Llegaron cambios de otro dispositivo o pestaña: mostrarlos sin cortar lo que se está escribiendo.
function refresh() {
  if (!current) return route();
  current = store.getEntry(current.date) || L.emptyEntry(current.date);
  removed = [];
  if (!view.querySelector('input:not([type=checkbox]):focus, textarea:focus')) redraw();
}
cloud.onMerge(refresh);
store.onExternal(refresh);

// ---------- Navegación y eventos ----------

const screens = { historial: renderHistory, graficos: renderCharts, comparar: renderCompare, resumen: renderSummary };

function route() {
  const [, name = '', arg] = location.hash.split('/');
  openedToday = false;
  if (screens[name]) {
    current = null;
    screens[name]();
  } else {
    const date = name === 'dia' && L.isValidDate(arg) && arg <= today() ? arg : today();
    openedToday = name !== 'dia';
    renderForm(date);
  }
  const tab = screens[name] ? name : name === 'dia' && current.date !== today() ? 'historial' : 'hoy';
  for (const a of document.querySelectorAll('nav a')) {
    a.toggleAttribute('aria-current', a.dataset.tab === tab);
  }
  if (store.hasLoadError()) toast('No se pudieron leer los datos guardados. No se va a sobrescribir nada.', true);
}

view.addEventListener('input', (ev) => { if (current) onFormInput(ev.target); });
view.addEventListener('submit', (ev) => ev.preventDefault());
view.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' && ev.target.dataset.enter) {
    ev.preventDefault();
    addOwn(ev.target.dataset.enter === 'add-tag' ? 'tags' : 'daily');
  }
});
view.addEventListener('change', (ev) => {
  if (ev.target.id === 'pick-day' && L.isValidDate(ev.target.value) && ev.target.value <= today()) {
    location.hash = `#/dia/${ev.target.value}`;
  }
});

view.addEventListener('click', (ev) => {
  const btn = ev.target.closest('button');
  if (!btn) return;
  const { action, pref, value, date, scope } = btn.dataset;
  if (pref) {
    prefs[pref] = value === 'true' ? true : value === 'false' ? false : Number(value);
    route();
  } else if (action === 'go-day') location.hash = date === today() ? '#/hoy' : `#/dia/${date}`;
  else if (action === 'print') print();
  else if (action === 'csv') exportCSV(scope);
  else if (current) onFormClick(btn);
});

addEventListener('hashchange', () => { route(); scrollTo(0, 0); });

// Si la app quedó abierta de un día para otro, "Hoy" pasa al día nuevo.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && openedToday && current && current.date !== today()) route();
});

let lastWidth = innerWidth;
addEventListener('resize', () => {
  if (innerWidth !== lastWidth && location.hash.startsWith('#/graficos')) renderCharts();
  lastWidth = innerWidth;
});

route();
cloud.flush(true);

navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
