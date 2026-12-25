// Persistencia en localStorage: un solo usuario, una entrada por día.
import { isEmpty, mergeEntries, mergeSettings, mergeSync, normalizeEntry, normalizeSettings, normalizeStamps } from './logic.js';

const KEY = 'registro-diario:v1';
const BACKUP_KEY = 'registro-diario:ultimo-backup';
const SETTINGS_KEY = 'registro-diario:ajustes';
let changed = () => {};
export const onChange = (fn) => { changed = fn; };

let entries = {};
let deleted = {}; // fecha → cuándo se borró, para que otro dispositivo no la reviva
let loadError = false;

function load() {
  loadError = false;
  entries = {};
  deleted = {};
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    deleted = normalizeStamps(data.deleted);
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

function persist(next, nextDeleted = deleted, notify = true) {
  if (loadError) throw new Error('No se pudieron leer los datos guardados.');
  localStorage.setItem(KEY, JSON.stringify({ version: 1, entries: next, deleted: nextDeleted }));
  entries = next;
  deleted = nextDeleted;
  if (notify) changed();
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
  changed();
}

export const hasLoadError = () => loadError;
export const getEntry = (date) => entries[date] ? structuredClone(entries[date]) : null;
const sorted = () => Object.values(entries).sort((a, b) => a.date.localeCompare(b.date));
/** Los días con algo cargado, ordenados. */
export const allEntries = () => sorted().filter((e) => !isEmpty(e));

export function saveEntry(entry) {
  const { [entry.date]: deletedAt = 0, ...rest } = deleted;
  const updatedAt = Math.max(Date.now(), deletedAt + 1);
  persist({ ...entries, [entry.date]: structuredClone({ ...entry, updatedAt }) }, rest);
}

export function deleteEntry(date) {
  const next = { ...entries };
  delete next[date];
  persist(next, { ...deleted, [date]: Date.now() });
}

export function backupJSON() {
  return JSON.stringify({ app: 'registro-diario', version: 1, exportedAt: new Date().toISOString(), entries: sorted(), deleted, settings: getSettings() }, null, 2);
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

/** Importación manual: calcula el resultado sin guardar. Trae de vuelta los días borrados. */
export function previewImport(jsonText) {
  const { data, valid } = parseBackup(jsonText);
  // Un día borrado que se recupera cuenta como editado ahora, para que no se vuelva a borrar.
  const revived = valid.map((e) => (deleted[e.date] ? { ...e, updatedAt: Date.now() } : e));
  return {
    ...mergeEntries(entries, revived),
    settings: mergeSettings(getSettings(), data.settings),
    skipped: data.entries.length - valid.length,
  };
}

export function applyImport(preview) {
  const stillDeleted = Object.fromEntries(Object.entries(deleted).filter(([date]) => !preview.merged[date]));
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(preview.settings));
  persist(preview.merged, stillDeleted);
}

/** Junta la copia de la nube con lo local. Devuelve true si cambió algo acá. */
export function sync(jsonText) {
  const { data, valid } = parseBackup(jsonText);
  const merged = mergeSync({ entries, deleted }, { entries: valid, deleted: normalizeStamps(data.deleted) });
  const settings = mergeSettings(getSettings(), data.settings);
  const signature = (e, d, st) => JSON.stringify([Object.keys(e).sort().map((k) => e[k]), Object.entries(d).sort(), st.tags, st.daily]);
  if (signature(entries, deleted, getSettings()) === signature(merged.entries, merged.deleted, settings)) return false;
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  persist(merged.entries, merged.deleted, false);
  return true;
}

export const lastBackup = () => localStorage.getItem(BACKUP_KEY);
export const markBackup = () => localStorage.setItem(BACKUP_KEY, new Date().toISOString());
