// Persistencia en localStorage: un solo usuario, una entrada por día.
import { isEmpty, mergeEntries, mergeSettings, normalizeEntry, normalizeSettings } from './logic.js';

const KEY = 'registro-diario:v1';
const BACKUP_KEY = 'registro-diario:ultimo-backup';
const SETTINGS_KEY = 'registro-diario:ajustes';

let entries = {};
let loadError = false;

function load() {
  loadError = false;
  entries = {};
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    for (const item of Object.values(data.entries)) {
      const e = normalizeEntry(item);
      if (e) entries[e.date] = e;
    }
  } catch {
    // Si los datos no se pueden leer, no se pisan: se bloquea el guardado.
    loadError = true;
  }
}

load();
// Si la app está abierta en otra pestaña, no pisar lo que se guardó allá.
let external = () => {};
export const onExternal = (fn) => { external = fn; };
globalThis.addEventListener?.('storage', (ev) => { if (ev.key === KEY) { load(); external(); } });

function persist(next) {
  if (loadError) throw new Error('No se pudieron leer los datos guardados.');
  localStorage.setItem(KEY, JSON.stringify({ version: 1, entries: next }));
  entries = next;
}

export function getSettings() {
  try { return normalizeSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY))); } catch { return normalizeSettings(null); }
}

export function saveSettings(settings) {
  const before = getSettings();
  const now = Date.now();
  const keys = (x) => [...x.tags.map((t) => `tag:${t.trim()}`), ...x.daily.map((d) => `daily:${d.name.trim()}`)];
  const had = keys(before), has = keys(settings);
  const added = { ...before.added }, removed = { ...before.removed };
  for (const k of has) if (!had.includes(k)) added[k] = now;
  for (const k of had) if (!has.includes(k)) removed[k] = now;
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(normalizeSettings({ ...settings, added, removed })));
}

export const hasLoadError = () => loadError;
export const getEntry = (date) => entries[date] ? structuredClone(entries[date]) : null;
const sorted = () => Object.values(entries).sort((a, b) => a.date.localeCompare(b.date));
/** Los días con algo cargado, ordenados. */
export const allEntries = () => sorted().filter((e) => !isEmpty(e));

export function saveEntry(entry) {
  persist({ ...entries, [entry.date]: structuredClone({ ...entry, updatedAt: Date.now() }) });
}

export function deleteEntry(date) {
  const next = { ...entries };
  delete next[date];
  persist(next);
}

export function backupJSON() {
  return JSON.stringify({ app: 'registro-diario', version: 1, exportedAt: new Date().toISOString(), entries: sorted(), settings: getSettings() }, null, 2);
}

function parseBackup(jsonText) {
  let data;
  try { data = JSON.parse(jsonText); } catch { throw new Error('El archivo no es un JSON válido.'); }
  if (data?.app !== 'registro-diario' || !Array.isArray(data.entries)) {
    throw new Error('El archivo no es un backup de esta app.');
  }
  const valid = data.entries.map(normalizeEntry).filter(Boolean);
  return { data, valid };
}

/** Calcula el resultado de importar un backup, sin guardar. */
export function previewImport(jsonText) {
  const { data, valid } = parseBackup(jsonText);
  return {
    ...mergeEntries(entries, valid),
    settings: mergeSettings(getSettings(), data.settings),
    skipped: data.entries.length - valid.length,
  };
}

export function applyImport(preview) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(preview.settings));
  persist(preview.merged);
}

export const lastBackup = () => localStorage.getItem(BACKUP_KEY);
export const markBackup = () => localStorage.setItem(BACKUP_KEY, new Date().toISOString());
