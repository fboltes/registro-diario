// Cálculos puros, sin DOM ni almacenamiento. Se prueban con `node --test`.

const AMOUNT = ['No', 'Poco', 'Bastante', 'Mucho'];
const INTENSITY = ['No', 'Leve', 'Moderado', 'Fuerte'];

// count: unidades por día · level: 0 a 3 · bool: sí o no
// occasional: se muestra plegado · legacy: ya no se carga, solo se muestra si hay datos viejos
export const FACTORS = [
  { key: 'coffee', label: 'Café', kind: 'count', unit: 'tazas' },
  { key: 'mate', label: 'Mate', kind: 'level', levels: AMOUNT },
  { key: 'alcohol', label: 'Alcohol', kind: 'count', unit: 'vasos o copas' },
  { key: 'joint', label: 'Dolor o inflamación articular', short: 'Dolor articular', kind: 'level', levels: INTENSITY },
  { key: 'workStress', label: 'Estrés laboral', kind: 'level', levels: INTENSITY },
  { key: 'conflict', label: 'Discusión o conflicto', short: 'Discusión', kind: 'level', levels: INTENSITY },
  { key: 'cigarette', label: 'Cigarrillo', kind: 'count', unit: 'unidades', occasional: true },
  { key: 'cigar', label: 'Habano', kind: 'count', unit: 'unidades', occasional: true },
  { key: 'marijuana', label: 'Marihuana', kind: 'level', levels: AMOUNT, occasional: true },
  { key: 'gym', label: 'Entrené', kind: 'bool' },
  { key: 'heavyMeal', label: 'Comí pesado o tarde', short: 'Comida pesada o tarde', kind: 'bool' },
  { key: 'skippedMeal', label: 'Salteé comidas', kind: 'bool' },
  { key: 'diet', label: 'Comí distinto de lo habitual', short: 'Comida distinta', kind: 'bool', legacy: true },
  { key: 'nap', label: 'Dormí siesta', short: 'Siesta', kind: 'bool' },
];

export const TRAINING = {
  type: [['fuerza', 'Fuerza'], ['cardio', 'Cardio'], ['otro', 'Otro']],
  intensity: [[1, 'Suave'], [2, 'Media'], [3, 'Fuerte']],
  time: [['morning', 'Mañana'], ['afternoon', 'Tarde'], ['night', 'Noche']],
};
const optionLabel = (key, value) => TRAINING[key].find(([v]) => v === value)?.[1] ?? '';
export const trainingParts = (e) =>
  (e.factors.gym ? Object.keys(TRAINING).map((k) => optionLabel(k, e.training[k]).toLowerCase()).filter(Boolean) : []);

// En una cantidad o intensidad, `true` significa "sí, sin detalle": viene de registros
// anteriores, cuando era una casilla. No se le inventa un número.
export const hasFactor = (e, f) => e.factors[f.key] === true || e.factors[f.key] > 0;
export const factorAmount = (e, f) => (f.kind === 'bool' || e.factors[f.key] === true ? null : e.factors[f.key]);

/** Texto de un factor presente, para el resumen: "Café ×3", "Mate poco". */
export function factorText(e, f) {
  const name = f.short || f.label;
  const v = e.factors[f.key];
  if (f.key === 'gym' && trainingParts(e).length) return `${name} (${trainingParts(e).join(', ')})`;
  if (v === true) return name;
  return f.kind === 'count' ? `${name} ×${v}` : `${name} ${f.levels[v].toLowerCase()}`;
}

export const MOMENTS = [
  { key: 'morning', label: 'Mañana' },
  { key: 'afternoon', label: 'Tarde' },
  { key: 'night', label: 'Noche' },
];

export const DEFAULT_MED = 'Clonazepam';

// ---------- Fechas (siempre en hora local, formato AAAA-MM-DD) ----------

export function isoDate(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function parseDate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

export function isValidDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && isoDate(parseDate(s)) === s;
}

export function addDays(s, n) {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return isoDate(d);
}

/** Las últimas `n` fechas terminando en `end`, de la más vieja a la más nueva. */
export function lastDays(end, n) {
  return Array.from({ length: n }, (_, i) => addDays(end, i - n + 1));
}

/** Días sin registro dentro de los últimos `n`, sin contar hoy ni los anteriores al primero. */
export function missingDays(dates, today, n) {
  const have = new Set(dates);
  const first = [...have].sort()[0];
  return first ? lastDays(addDays(today, -1), n - 1).filter((d) => d > first && !have.has(d)) : [];
}

// ---------- Entradas ----------

export function emptyEntry(date) {
  const factors = {};
  for (const f of FACTORS) factors[f.key] = f.kind === 'bool' ? false : 0;
  return {
    date,
    sleep: { bed: '', wake: '', awakenings: null, quality: null, feeling: null },
    meds: [{ name: DEFAULT_MED, dose: null, time: '' }],
    noMeds: false,
    daily: [],
    anxiety: { level: null, morning: null, afternoon: null, night: null },
    factors,
    training: { type: '', intensity: null, time: '' },
    tags: [],
    note: '',
    updatedAt: 0,
  };
}

/** true si no quedó nada cargado, por ejemplo tras tocar algo y volver a destocarlo. */
export function isEmpty(e) {
  const blank = emptyEntry(e.date);
  const noMeds = e.meds.every((m) => m.dose == null && !m.time && ['', DEFAULT_MED].includes(m.name.trim()));
  return noMeds && !e.noMeds && !e.note.trim() && !e.daily.length && !e.tags.length &&
    ['sleep', 'anxiety', 'factors', 'training'].every((key) => Object.keys(blank[key]).every((k) => e[key][k] === blank[key][k]));
}

const intIn = (v, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : null);
const timeStr = (v) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : '');
const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

/** Limpia una entrada de origen externo (backup). Devuelve null si no sirve. */
export function normalizeEntry(raw) {
  if (!raw || typeof raw !== 'object' || !isValidDate(raw.date)) return null;
  const e = emptyEntry(raw.date);
  const s = raw.sleep || {};
  e.sleep = {
    bed: timeStr(s.bed),
    wake: timeStr(s.wake),
    awakenings: intIn(s.awakenings, 0, 99),
    quality: intIn(s.quality, 1, 5),
    feeling: intIn(s.feeling, 1, 5),
  };
  if (Array.isArray(raw.meds)) {
    e.meds = raw.meds.filter((m) => m && typeof m === 'object').map((m) => ({
      name: text(m.name, 80),
      dose: Number.isFinite(m.dose) && m.dose >= 0 ? m.dose : null,
      time: timeStr(m.time),
    }));
  }
  e.noMeds = raw.noMeds === true;
  e.daily = names(raw.daily, 20);
  e.tags = names(raw.tags, 40);
  const t = raw.training || {};
  for (const k of Object.keys(TRAINING)) {
    if (TRAINING[k].some(([v]) => v === t[k])) e.training[k] = t[k];
  }
  const a = raw.anxiety || {};
  for (const k of Object.keys(e.anxiety)) e.anxiety[k] = intIn(a[k], 0, 10);
  const f = raw.factors || {};
  for (const x of FACTORS) {
    // "tobacco" era la casilla única de cigarrillo o habano.
    const v = x.key === 'cigarette' && f.cigarette === undefined ? f.tobacco : f[x.key];
    if (x.kind === 'bool') e.factors[x.key] = v === true;
    else e.factors[x.key] = v === true ? true : intIn(v, 0, x.kind === 'level' ? 3 : 99) ?? 0;
  }
  e.note = text(raw.note, 5000);
  e.updatedAt = Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0;
  return e;
}

const names = (list, max) =>
  [...new Set((Array.isArray(list) ? list : []).map((n) => text(n, 60).trim()).filter(Boolean))].slice(0, max);

/** Fechas de cambios { clave: milisegundos }, descartando lo que no sirva. */
export function normalizeStamps(raw) {
  return Object.fromEntries(Object.entries(raw && typeof raw === 'object' ? raw : {})
    .filter(([, t]) => Number.isFinite(t) && t > 0));
}
const latest = (a, b) => {
  const out = { ...a };
  for (const [k, t] of Object.entries(b)) if (!(out[k] >= t)) out[k] = t;
  return out;
};

/**
 * Ajustes propios del usuario: etiquetas y tomas diarias. No están en el código publicado.
 * `added` y `removed` guardan cuándo cambió cada una, para juntar dos dispositivos.
 */
export function normalizeSettings(raw) {
  const added = normalizeStamps(raw?.added);
  const removed = normalizeStamps(raw?.removed);
  const present = (key) => (added[key] ?? 0) >= (removed[key] ?? 0);
  const daily = new Map();
  for (const d of Array.isArray(raw?.daily) ? raw.daily : []) {
    const name = text(d?.name, 60).trim();
    if (name && !daily.has(name) && present(`daily:${name}`)) daily.set(name, { name, dose: text(d.dose, 30).trim() });
  }
  return {
    tags: names(raw?.tags, 80).filter((t) => present(`tag:${t}`)).slice(0, 40),
    daily: [...daily.values()].slice(0, 20),
    added,
    removed,
  };
}

export function mergeSettings(current, incoming) {
  const a = normalizeSettings(current), b = normalizeSettings(incoming);
  return normalizeSettings({
    tags: [...a.tags, ...b.tags],
    daily: [...a.daily, ...b.daily],
    added: latest(a.added, b.added),
    removed: latest(a.removed, b.removed),
  });
}

/**
 * Junta dos dispositivos: por día gana lo último que se hizo, sea editar o borrar.
 * `deleted` es { fecha: cuándo se borró }.
 */
export function mergeSync(local, remote) {
  const deletedAt = latest(local.deleted, remote.deleted);
  const incoming = Object.fromEntries(remote.entries.map((e) => [e.date, e]));
  const entries = {}, deleted = {};
  for (const date of [...new Set([...Object.keys(local.entries), ...Object.keys(incoming), ...Object.keys(deletedAt)])].sort()) {
    const mine = local.entries[date], theirs = incoming[date];
    const e = theirs && (!mine || theirs.updatedAt > mine.updatedAt) ? theirs : mine;
    if (e && !(deletedAt[date] >= e.updatedAt)) entries[date] = e;
    else if (deletedAt[date]) deleted[date] = deletedAt[date];
  }
  return { entries, deleted };
}

/** Junta un backup con lo que ya hay: por cada día queda la versión editada más tarde. */
export function mergeEntries(current, incoming) {
  const merged = { ...current };
  let added = 0, updated = 0, kept = 0;
  for (const e of incoming) {
    const prev = merged[e.date];
    if (!prev) { merged[e.date] = e; added++; }
    else if (e.updatedAt > prev.updatedAt) { merged[e.date] = e; updated++; }
    else kept++;
  }
  return { merged, added, updated, kept };
}

// ---------- Cálculos ----------

/** Horas entre acostarse y levantarse; cruza la medianoche si hace falta. */
export function sleepHours(e) {
  const { bed, wake } = e.sleep;
  if (!bed || !wake) return null;
  const min = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const diff = (min(wake) - min(bed) + 1440) % 1440;
  return diff === 0 ? null : diff / 60;
}

export function formatHours(h) {
  if (h == null) return '—';
  const total = Math.round(h * 60);
  return `${Math.floor(total / 60)} h ${String(total % 60).padStart(2, '0')}`;
}

/** Acepta coma o punto decimal. */
export function parseDose(str) {
  const clean = String(str).trim().replace(',', '.');
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(clean)) return null;
  return Number(clean);
}

const round3 = (n) => Math.round(n * 1000) / 1000;
const takenMeds = (e) => (e.noMeds ? [] : e.meds.filter((m) => m.dose != null));

/** Total de mg del día. null = no se registró medicación. */
export function totalMg(e) {
  if (e.noMeds) return 0;
  const taken = takenMeds(e);
  return taken.length ? round3(taken.reduce((s, m) => s + m.dose, 0)) : null;
}

export function clonazepamMg(e) {
  if (totalMg(e) == null) return null;
  return round3(takenMeds(e)
    .filter((m) => m.name.trim().toLowerCase() === DEFAULT_MED.toLowerCase())
    .reduce((s, m) => s + m.dose, 0));
}

export function mean(values) {
  const v = values.filter((x) => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

const momentValues = (e) => MOMENTS.map((m) => e.anxiety[m.key]).filter((v) => v != null);
export const momentCount = (e) => momentValues(e).length;

/** Promedio de los momentos cargados; en registros anteriores, el nivel general. */
export function anxietyValue(e) {
  return mean(momentValues(e)) ?? e.anxiety.level;
}

export function anxietyPeak(e) {
  const v = momentValues(e);
  return v.length ? Math.max(...v) : e.anxiety.level;
}

export const METRICS = [
  { key: 'hours', label: 'Horas de sueño', get: sleepHours },
  { key: 'awakenings', label: 'Despertares', get: (e) => e.sleep.awakenings },
  { key: 'quality', label: 'Calidad del sueño (1 a 5)', get: (e) => e.sleep.quality },
  { key: 'feeling', label: 'Cómo me levanté (1 a 5)', get: (e) => e.sleep.feeling },
  { key: 'clona', label: 'Clonazepam (mg)', get: clonazepamMg },
];

/** "intensidad 2,5 de 3 · fuerza 2 · cardio 1" para un grupo de días. */
export function trainingDetail(group) {
  const days = group.filter((e) => e.factors.gym);
  const intensity = mean(days.map((e) => e.training.intensity));
  const parts = intensity == null ? [] : [`intensidad ${formatNumber(intensity)} de 3`];
  for (const key of ['type', 'time']) {
    for (const [value, label] of TRAINING[key]) {
      const n = days.filter((e) => e.training[key] === value).length;
      if (n) parts.push(`${label.toLowerCase()} ${n}`);
    }
  }
  return parts.join(' · ');
}

/** Alto: algún momento llegó a 7. Bajo: ninguno pasó de 3. */
export function compareGroups(entries) {
  const high = entries.filter((e) => anxietyPeak(e) != null && anxietyPeak(e) >= 7);
  const low = entries.filter((e) => anxietyPeak(e) != null && anxietyPeak(e) <= 3);
  const stat = (group, get) => {
    const values = group.map(get).filter((v) => v != null);
    return { value: mean(values), n: values.length };
  };
  const metrics = METRICS.map((m) => ({ label: m.label, high: stat(high, m.get), low: stat(low, m.get) }));
  const share = (group, f) => {
    const has = f.kind === 'tag' ? (e) => e.tags.includes(f.label) : (e) => hasFactor(e, f);
    const days = group.filter(has).length;
    const average = f.kind === 'tag' ? null : mean(group.map((e) => factorAmount(e, f)));
    const detail = f.key === 'gym' ? trainingDetail(group) : '';
    return { days, total: group.length, ratio: group.length ? days / group.length : null, average, detail };
  };
  const tags = [...new Set(entries.flatMap((e) => e.tags))].map((label) => ({ key: `tag:${label}`, label, kind: 'tag' }));
  const factors = [...FACTORS.filter((f) => !f.legacy || entries.some((e) => hasFactor(e, f))), ...tags]
    .map((f) => ({ factor: f, label: f.label, high: share(high, f), low: share(low, f) }));
  return { high: high.length, low: low.length, metrics, factors };
}

// ---------- CSV ----------

/** Formato para Excel en español: separador ";" y coma decimal. */
export function toCSV(entries) {
  const head = ['Fecha', 'Me acosté', 'Me levanté', 'Horas de sueño', 'Despertares', 'Calidad (1-5)',
    'Cómo me levanté (1-5)', 'Ansiedad promedio', 'Ansiedad máxima', 'Ansiedad mañana', 'Ansiedad tarde', 'Ansiedad noche',
    'Clonazepam mg', 'Total mg', 'Tomas', 'Tomas diarias', ...FACTORS.map((f) => (f.unit ? `${f.label} (${f.unit})` : f.label)),
    'Entrenamiento', 'Intensidad', 'Momento del entrenamiento', 'Etiquetas', 'Nota'];
  const cell = (v) => {
    if (v == null) return '';
    if (typeof v === 'number') return String(Math.round(v * 1000) / 1000).replace('.', ',');
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // que la planilla no lo ejecute como fórmula
    return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = entries.map((e) => [
    e.date, e.sleep.bed, e.sleep.wake,
    sleepHours(e) == null ? null : Math.round(sleepHours(e) * 100) / 100,
    e.sleep.awakenings, e.sleep.quality, e.sleep.feeling,
    anxietyValue(e), anxietyPeak(e), e.anxiety.morning, e.anxiety.afternoon, e.anxiety.night,
    clonazepamMg(e), totalMg(e), medsText(e), e.daily.join(', '),
    ...FACTORS.map((f) => {
      const v = e.factors[f.key];
      if (f.kind === 'bool' || v === true) return v ? 'Sí' : 'No';
      return f.kind === 'count' ? v : f.levels[v];
    }),
    ...Object.keys(TRAINING).map((k) => (e.factors.gym ? optionLabel(k, e.training[k]) : '')),
    e.tags.join(', '),
    e.note,
  ]);
  return [head, ...rows].map((r) => r.map(cell).join(';')).join('\r\n');
}

export function formatNumber(n, decimals = 1) {
  return n == null ? '—' : n.toLocaleString('es-AR', { maximumFractionDigits: decimals });
}

export function medsText(e) {
  if (e.noMeds) return 'No tomé';
  return takenMeds(e)
    .map((m) => `${m.name || 'Sin nombre'} ${formatNumber(m.dose, 3)} mg${m.time ? ` (${m.time})` : ''}`)
    .join(' + ');
}
