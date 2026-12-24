// Cálculos puros, sin DOM ni almacenamiento. Se prueban con `node --test`.

export const FACTORS = [
  { key: 'coffee', label: 'Café o mate', short: 'Café/mate', count: true },
  { key: 'tobacco', label: 'Cigarrillo o habano', short: 'Tabaco' },
  { key: 'marijuana', label: 'Marihuana', short: 'Marihuana' },
  { key: 'alcohol', label: 'Alcohol', short: 'Alcohol' },
  { key: 'gym', label: 'Gimnasio', short: 'Gimnasio' },
  { key: 'joint', label: 'Dolor o inflamación articular', short: 'Dolor articular' },
  { key: 'workStress', label: 'Estrés laboral', short: 'Estrés laboral' },
  { key: 'conflict', label: 'Discusión o conflicto', short: 'Discusión' },
  { key: 'diet', label: 'Comí distinto de lo habitual', short: 'Comida distinta' },
  { key: 'nap', label: 'Dormí siesta', short: 'Siesta' },
];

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

// ---------- Entradas ----------

export function emptyEntry(date) {
  const factors = {};
  for (const f of FACTORS) factors[f.key] = f.count ? 0 : false;
  return {
    date,
    sleep: { bed: '', wake: '', awakenings: null, quality: null, feeling: null },
    meds: [{ name: DEFAULT_MED, dose: null, time: '' }],
    noMeds: false,
    anxiety: { level: null, morning: null, afternoon: null, night: null },
    factors,
    note: '',
    updatedAt: 0,
  };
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
  const a = raw.anxiety || {};
  for (const k of Object.keys(e.anxiety)) e.anxiety[k] = intIn(a[k], 0, 10);
  const f = raw.factors || {};
  for (const x of FACTORS) e.factors[x.key] = x.count ? intIn(f[x.key], 0, 99) ?? 0 : f[x.key] === true;
  e.note = text(raw.note, 5000);
  e.updatedAt = Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0;
  return e;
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

/** Nivel general; si no se cargó, el promedio de los momentos cargados. */
export function anxietyValue(e) {
  if (e.anxiety.level != null) return e.anxiety.level;
  return mean(MOMENTS.map((m) => e.anxiety[m.key]));
}

export const METRICS = [
  { key: 'hours', label: 'Horas de sueño', get: sleepHours },
  { key: 'awakenings', label: 'Despertares', get: (e) => e.sleep.awakenings },
  { key: 'quality', label: 'Calidad del sueño (1 a 5)', get: (e) => e.sleep.quality },
  { key: 'feeling', label: 'Cómo me levanté (1 a 5)', get: (e) => e.sleep.feeling },
  { key: 'clona', label: 'Clonazepam (mg)', get: clonazepamMg },
  { key: 'coffee', label: 'Café o mate (cantidad)', get: (e) => e.factors.coffee },
];

export function compareGroups(entries) {
  const high = entries.filter((e) => anxietyValue(e) != null && anxietyValue(e) >= 7);
  const low = entries.filter((e) => anxietyValue(e) != null && anxietyValue(e) <= 3);
  const stat = (group, get) => {
    const values = group.map(get).filter((v) => v != null);
    return { value: mean(values), n: values.length };
  };
  const metrics = METRICS.map((m) => ({ label: m.label, high: stat(high, m.get), low: stat(low, m.get) }));
  const share = (group, key) => {
    const days = group.filter((e) => e.factors[key]).length;
    return { days, total: group.length, ratio: group.length ? days / group.length : null };
  };
  const factors = FACTORS.map((f) => ({ label: f.label, high: share(high, f.key), low: share(low, f.key) }));
  return { high: high.length, low: low.length, metrics, factors };
}

// ---------- CSV ----------

/** Formato para Excel en español: separador ";" y coma decimal. */
export function toCSV(entries) {
  const head = ['Fecha', 'Me acosté', 'Me levanté', 'Horas de sueño', 'Despertares', 'Calidad (1-5)',
    'Cómo me levanté (1-5)', 'Ansiedad', 'Ansiedad mañana', 'Ansiedad tarde', 'Ansiedad noche',
    'Clonazepam mg', 'Total mg', 'Tomas', ...FACTORS.map((f) => f.label), 'Nota'];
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
    e.anxiety.level, e.anxiety.morning, e.anxiety.afternoon, e.anxiety.night,
    clonazepamMg(e), totalMg(e), medsText(e),
    ...FACTORS.map((f) => (f.count ? e.factors[f.key] : e.factors[f.key] ? 'Sí' : 'No')),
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
