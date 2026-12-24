import * as L from './logic.js';
import * as store from './store.js';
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

const prefs = { range: 30, split: false, compare: 0 };
let current = null; // entrada abierta en el formulario
let openedToday = false;

// ---------- Formulario diario ----------

const choices = (path, values, selected, cls = '') =>
  `<div class="choices ${cls}">${values.map((v) =>
    `<button type="button" data-set="${path}" data-value="${v}" aria-pressed="${selected === v}">${v}</button>`).join('')}</div>`;

const stepper = (path, value, label) => `
  <div class="stepper">
    <button type="button" data-step="${path}" data-delta="-1" aria-label="Restar: ${label}">−</button>
    <output data-out="${path}">${value ?? '—'}</output>
    <button type="button" data-step="${path}" data-delta="1" aria-label="Sumar: ${label}">+</button>
  </div>`;

const medRow = (m, i) => `
  <div class="med">
    <label class="med-name">Nombre<input type="text" data-med="${i}" data-field="name" value="${esc(m.name)}" list="med-names" autocomplete="off" maxlength="80"></label>
    <label>Dosis (mg)<input type="text" inputmode="decimal" data-med="${i}" data-field="dose" value="${m.dose == null ? '' : String(m.dose).replace('.', ',')}" placeholder="0,5" autocomplete="off"></label>
    <label>Hora<input type="time" data-med="${i}" data-field="time" value="${m.time}"></label>
    <button type="button" class="icon" data-action="del-med" data-index="${i}" aria-label="Quitar toma">✕</button>
  </div>`;

function medNames() {
  const names = new Set([L.DEFAULT_MED]);
  for (const e of store.allEntries()) for (const m of e.meds) if (m.name.trim()) names.add(m.name.trim());
  return [...names];
}

const previousMeds = (date) =>
  store.allEntries().filter((e) => e.date < date && e.meds.some((m) => m.dose != null)).pop();

function renderForm(date) {
  current = store.getEntry(date) || L.emptyEntry(date);
  const e = current;
  const isToday = date === today();
  const saved = !!store.getEntry(date);
  const prev = previousMeds(date);
  const hasMoments = L.MOMENTS.some((m) => e.anxiety[m.key] != null);

  view.innerHTML = `
    <div class="datebar">
      <button type="button" class="icon" data-action="go-day" data-date="${L.addDays(date, -1)}" aria-label="Día anterior">‹</button>
      <div><strong>${isToday ? 'Hoy' : longDate(date)}</strong><span>${isToday ? longDate(date) : L.parseDate(date).getFullYear()}</span></div>
      <button type="button" class="icon" data-action="go-day" data-date="${L.addDays(date, 1)}" aria-label="Día siguiente" ${date >= today() ? 'disabled' : ''}>›</button>
    </div>
    <p id="status" class="status">${saved ? 'Guardado ✓' : 'Sin cargar todavía. Se guarda solo.'}</p>

    <form autocomplete="off">
      <section class="card">
        <h2>Sueño <small>la noche que terminó este día</small></h2>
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
        <h2>Medicación</h2>
        <label class="check"><input type="checkbox" data-action="no-meds" ${e.noMeds ? 'checked' : ''}> Hoy no tomé medicación</label>
        <div id="meds" ${e.noMeds ? 'hidden' : ''}>
          ${e.meds.map(medRow).join('')}
          <div class="row">
            <button type="button" data-action="add-med">+ Agregar toma</button>
            ${prev ? `<button type="button" data-action="copy-meds">Repetir las del ${shortDate(prev.date)}</button>` : ''}
          </div>
        </div>
        <datalist id="med-names">${medNames().map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
        <p class="total">Total del día <strong id="total-mg"></strong></p>
      </section>

      <section class="card">
        <h2>Ansiedad <small>0 nada · 10 máxima</small></h2>
        ${choices('anxiety.level', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], e.anxiety.level, 'scale')}
        <details ${hasMoments ? 'open' : ''}>
          <summary>Por momento del día (opcional)</summary>
          ${L.MOMENTS.map((m) => `<div class="field"><span>${m.label}</span>${choices(`anxiety.${m.key}`, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], e.anxiety[m.key], 'scale')}</div>`).join('')}
        </details>
      </section>

      <section class="card">
        <h2>Factores del día</h2>
        <div class="field inline"><span>Café o mate <small>cantidad</small></span>${stepper('factors.coffee', e.factors.coffee, 'café o mate')}</div>
        <div class="checks">
          ${L.FACTORS.filter((f) => !f.count).map((f) =>
            `<label class="check"><input type="checkbox" data-path="factors.${f.key}" ${e.factors[f.key] ? 'checked' : ''}> ${f.label}</label>`).join('')}
        </div>
      </section>

      <section class="card">
        <h2><label for="note">¿Qué fue distinto hoy?</label></h2>
        <textarea id="note" data-path="note" rows="3" maxlength="5000">${esc(e.note)}</textarea>
      </section>

      ${saved ? '<button type="button" class="danger" data-action="del-day">Borrar este día</button>' : ''}
    </form>`;
  updateTotals();
}

function updateTotals() {
  document.getElementById('hours').textContent = L.formatHours(L.sleepHours(current));
  const mg = L.totalMg(current);
  document.getElementById('total-mg').textContent = mg == null ? '—' : `${num(mg, 3)} mg`;
}

function save() {
  const status = document.getElementById('status');
  try {
    store.saveEntry(current);
    status.textContent = 'Guardado ✓';
    status.classList.remove('error');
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
  } else if (el.dataset.med !== undefined) {
    const med = current.meds[Number(el.dataset.med)];
    const { field } = el.dataset;
    if (field === 'dose') {
      med.dose = L.parseDose(el.value);
      el.classList.toggle('invalid', el.value.trim() !== '' && med.dose == null);
    } else med[field] = el.value;
  } else if (el.dataset.action === 'no-meds') {
    current.noMeds = el.checked;
    document.getElementById('meds').hidden = el.checked;
  } else return;
  save();
}

const redrawMeds = () => {
  save();
  const y = scrollY;
  renderForm(current.date);
  scrollTo(0, y);
};

function onFormClick(btn) {
  const { set, value, step, delta, action } = btn.dataset;
  if (set) {
    const v = Number(value);
    const next = getPath(set) === v ? null : v; // tocar de nuevo borra
    setPath(set, next);
    for (const b of btn.parentElement.children) b.setAttribute('aria-pressed', String(Number(b.dataset.value) === next));
    save();
  } else if (step) {
    const before = getPath(step);
    // Desde "sin dato", el primer toque de − marca 0 y el de + marca 1.
    const next = Math.min(99, Math.max(0, (before ?? 0) + Number(delta)));
    setPath(step, next);
    view.querySelector(`[data-out="${step}"]`).textContent = next;
    save();
  } else if (action === 'add-med') {
    current.meds.push({ name: '', dose: null, time: '' });
    redrawMeds();
  } else if (action === 'del-med') {
    current.meds.splice(Number(btn.dataset.index), 1);
    redrawMeds();
  } else if (action === 'copy-meds') {
    const prev = previousMeds(current.date);
    if (current.meds.some((m) => m.dose != null) && !confirm('¿Reemplazar las tomas cargadas?')) return;
    current.meds = prev.meds.filter((m) => m.dose != null);
    redrawMeds();
  } else if (action === 'del-day') {
    if (!confirm(`¿Borrar el registro del ${longDate(current.date).toLowerCase()}? No se puede deshacer.`)) return;
    store.deleteEntry(current.date);
    toast('Día borrado');
    renderForm(current.date);
  }
}

// ---------- Historial ----------

function renderHistory() {
  const list = store.allEntries().reverse();
  view.innerHTML = `
    <h1>Historial</h1>
    <div class="card row end">
      <label>Cargar otro día<input type="date" id="pick-day" max="${today()}"></label>
    </div>
    ${list.length ? '' : '<p class="empty">Todavía no hay días cargados.</p>'}
    <ul class="days">
      ${list.map((e) => `
        <li><a href="#/dia/${e.date}">
          <strong>${longDate(e.date)} <small>${L.parseDate(e.date).getFullYear()}</small></strong>
          <span>Sueño ${L.formatHours(L.sleepHours(e))} · Ansiedad ${num(L.anxietyValue(e))} · Clonazepam ${SERIES[2].fmt(L.clonazepamMg(e))}</span>
          ${e.note ? `<em>${esc(e.note)}</em>` : ''}
        </a></li>`).join('')}
    </ul>`;
}

// ---------- Gráficos ----------

const segmented = (name, options, selected) =>
  `<div class="segmented">${options.map(([v, label]) =>
    `<button type="button" data-pref="${name}" data-value="${v}" aria-pressed="${selected === v}">${label}</button>`).join('')}</div>`;

const entryMap = () => new Map(store.allEntries().map((e) => [e.date, e]));

function renderCharts() {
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
  const factor = (s) => `<td>${s.ratio == null ? '<b>—</b>' : `<b>${Math.round(s.ratio * 100)}%</b><small>${s.days} de ${s.total} días</small>${bar(s.ratio)}`}</td>`;
  const head = `<thead><tr><th></th><th>Ansiedad alta<small>7 o más · ${r.high} ${r.high === 1 ? 'día' : 'días'}</small></th><th>Ansiedad baja<small>3 o menos · ${r.low} ${r.low === 1 ? 'día' : 'días'}</small></th></tr></thead>`;

  view.innerHTML = `
    <h1>Comparación</h1>
    ${segmented('compare', [[30, '30 días'], [90, '90 días'], [0, 'Todo']], prefs.compare)}
    ${r.high + r.low === 0 ? '<p class="empty">Todavía no hay días con ansiedad de 7 o más, ni de 3 o menos, en este período.</p>' : `
    <div class="card">
      <h2>Promedios</h2>
      <table class="compare">${head}<tbody>
        ${r.metrics.map((m) => `<tr><th scope="row">${m.label}</th>${metric(m.high, r.high)}${metric(m.low, r.low)}</tr>`).join('')}
      </tbody></table>
    </div>
    <div class="card">
      <h2>Factores <small>en qué porcentaje de los días estuvo</small></h2>
      <table class="compare">${head}<tbody>
        ${r.factors.filter((f) => f.label !== L.FACTORS[0].label).map((f) => `<tr><th scope="row">${f.label}</th>${factor(f.high)}${factor(f.low)}</tr>`).join('')}
      </tbody></table>
    </div>`}
    <p class="hint">Los factores y la ansiedad son del mismo día; el sueño es el de la noche que terminó ese día. Si no cargaste el nivel general, se usa el promedio de mañana, tarde y noche.</p>`;
}

// ---------- Resumen para la consulta ----------

function renderSummary() {
  const dates = L.lastDays(today(), 30);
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
  const coffee = L.FACTORS.find((f) => f.count);

  view.innerHTML = `
    <div class="no-print">
      <div class="row">
        <button type="button" class="primary" data-action="print">Imprimir o guardar PDF</button>
      </div>
      <div class="row">
        <button type="button" data-action="csv" data-scope="30">CSV 30 días</button>
        <button type="button" data-action="csv" data-scope="all">CSV completo</button>
      </div>
    </div>
    <article class="report">
      <h1>Resumen de los últimos 30 días</h1>
      <p>${shortDate(dates[0])}/${dates[0].slice(0, 4)} al ${shortDate(dates[29])}/${dates[29].slice(0, 4)} · ${n} de 30 días registrados</p>
      ${n === 0 ? '<p class="empty">No hay registros en este período.</p>' : `
      <dl class="stats">
        ${stat('Sueño promedio', L.formatHours(avg(L.sleepHours)))}
        ${stat('Despertares promedio', num(avg((e) => e.sleep.awakenings)))}
        ${stat('Calidad del sueño (1-5)', num(avg((e) => e.sleep.quality)))}
        ${stat('Cómo me levanté (1-5)', num(avg((e) => e.sleep.feeling)))}
        ${stat('Ansiedad promedio (0-10)', num(avg(L.anxietyValue)))}
        ${stat('Clonazepam promedio por día', clona.length ? `${num(L.mean(clona), 3)} mg` : '—')}
        ${stat('Clonazepam total del período', clona.length ? `${num(clona.reduce((a, b) => a + b, 0), 3)} mg` : '—')}
        ${stat('Café o mate por día', num(avg((e) => e.factors.coffee)))}
      </dl>
      ${others.size ? `<h2>Otra medicación</h2><ul>${[...others.values()].map((o) => `<li>${esc(o.name)}: ${o.days.size} ${o.days.size === 1 ? 'día' : 'días'}, ${num(o.mg, 3)} mg en total</li>`).join('')}</ul>` : ''}
      <h2>Factores <small>días sobre ${n} registrados</small></h2>
      <p>${L.FACTORS.filter((f) => f !== coffee).map((f) => `${f.label}: <b>${list.filter((e) => e.factors[f.key]).length}</b>`).join(' · ')}</p>
      <section class="evolution">
        <h2>Evolución</h2>
        ${legendHTML()}
        ${buildChart(dates, byDate, { width: 700, split: true }).svg}
      </section>
      <h2>Día por día</h2>
      <div class="scroll"><table class="daily">
        <thead><tr><th>Día</th><th>Acosté</th><th>Levanté</th><th>Sueño</th><th>Desp.</th><th>Calidad</th><th>Al levantarme</th><th>Ansiedad<small>gral (M/T/N)</small></th><th>Medicación</th><th>Factores</th></tr></thead>
        <tbody>${list.map((e) => {
          const moments = L.MOMENTS.some((m) => e.anxiety[m.key] != null)
            ? ` (${L.MOMENTS.map((m) => v(e.anxiety[m.key])).join('/')})` : '';
          const factors = L.FACTORS.filter((f) => e.factors[f.key]).map((f) => (f.count ? `${f.short} ×${e.factors[f.key]}` : f.short));
          return `<tr><td>${shortDate(e.date)}</td><td>${e.sleep.bed || '—'}</td><td>${e.sleep.wake || '—'}</td><td>${L.formatHours(L.sleepHours(e))}</td><td>${v(e.sleep.awakenings)}</td><td>${v(e.sleep.quality)}</td><td>${v(e.sleep.feeling)}</td><td>${v(e.anxiety.level)}${moments}</td><td>${esc(L.medsText(e) || '—')}</td><td>${factors.join(', ') || '—'}</td></tr>`;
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
  if (scope === '30') {
    const from = L.addDays(today(), -29);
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
    (last ? `Último backup: ${new Date(last).toLocaleDateString('es-AR')}.` : 'Todavía no hiciste ningún backup.');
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

navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
