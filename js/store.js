// Persistencia en localStorage: un solo usuario, una entrada por día.
import { mergeEntries, mergeSettings, normalizeEntry, normalizeSettings } from './logic.js';

const KEY = 'registro-diario:v1';
const BACKUP_KEY = 'registro-diario:ultimo-backup';
const SETTINGS_KEY = 'registro-diario:ajustes';
let changed = () => {};
export const onChange = (fn) => { changed = fn; };

let entries = {};
let loadError = false;

function load() {
  loadError = false;
  entries = {};
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    for (const item of Object.values(JSON.parse(raw).entries)) {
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
globalThis.addEventListener?.('storage', (ev) => { if (ev.key === KEY) load(); });

function persist(next) {
  if (loadError) throw new Error('No se pudieron leer los datos guardados.');
  localStorage.setItem(KEY, JSON.stringify({ version: 1, entries: next }));
  entries = next;
  changed();
}

export function getSettings() {
  try { return normalizeSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY))); } catch { return normalizeSettings(null); }
}

export function saveSettings(settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(normalizeSettings(settings)));
  changed();
}

export const hasLoadError = () => loadError;
export const getEntry = (date) => entries[date] ? structuredClone(entries[date]) : null;
export const allEntries = () => Object.values(entries).sort((a, b) => a.date.localeCompare(b.date));

export function saveEntry(entry) {
  persist({ ...entries, [entry.date]: structuredClone({ ...entry, updatedAt: Date.now() }) });
}

export function deleteEntry(date) {
  const next = { ...entries };
  delete next[date];
  persist(next);
}

export function backupJSON() {
  return JSON.stringify({ app: 'registro-diario', version: 1, exportedAt: new Date().toISOString(), entries: allEntries(), settings: getSettings() }, null, 2);
}

/** Valida un backup y calcula el resultado, sin guardar todavía. */
export function previewImport(jsonText) {
  let data;
  try { data = JSON.parse(jsonText); } catch { throw new Error('El archivo no es un JSON válido.'); }
  if (data?.app !== 'registro-diario' || !Array.isArray(data.entries)) {
    throw new Error('El archivo no es un backup de esta app.');
  }
  const valid = data.entries.map(normalizeEntry).filter(Boolean);
  return {
    ...mergeEntries(entries, valid),
    settings: mergeSettings(getSettings(), data.settings),
    skipped: data.entries.length - valid.length,
  };
}

export function applyImport(preview) {
  persist(preview.merged);
  saveSettings(preview.settings);
}

export const lastBackup = () => localStorage.getItem(BACKUP_KEY);
export const markBackup = () => localStorage.setItem(BACKUP_KEY, new Date().toISOString());
