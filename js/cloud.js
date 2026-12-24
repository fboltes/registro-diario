// Copia automática, cifrada en el teléfono, en el Google Drive del propio usuario
// a través de un script de Google Apps que instala una sola vez.
import * as L from './logic.js';
import * as store from './store.js';

const CONFIG_KEY = 'registro-diario:nube';
const ITERATIONS = 310000;
export const URL_RE = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;

const enc = new TextEncoder();
const toB64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const material = (pass) => crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey', 'deriveBits']);
const params = (salt) => ({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS });

// Derivar la clave tarda: se guarda en memoria mientras la app está abierta.
const cache = new Map();
const cached = (id, make) => {
  if (!cache.has(id)) cache.set(id, make().catch((err) => { cache.delete(id); throw err; }));
  return cache.get(id);
};
const aesKey = (pass, salt) => cached(`k:${pass}:${toB64(salt)}`, async () =>
  crypto.subtle.deriveKey(params(salt), await material(pass), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']));
let salt; // el mismo durante la sesión; el vector inicial cambia en cada copia

/** Contraseña de acceso al script, derivada de la clave: la clave nunca sale del teléfono. */
export const accessToken = (pass) => cached(`t:${pass}`, async () => {
  const bits = await crypto.subtle.deriveBits(params(enc.encode('registro-diario:acceso')), await material(pass), 256);
  return toB64(new Uint8Array(bits));
});

export async function encrypt(pass, plain) {
  salt ??= crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(pass, salt), enc.encode(plain));
  return JSON.stringify({ v: 1, salt: toB64(salt), iv: toB64(iv), data: toB64(new Uint8Array(data)) });
}

export async function decrypt(pass, payload) {
  try {
    const p = JSON.parse(payload);
    const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(p.iv) }, await aesKey(pass, fromB64(p.salt)), fromB64(p.data));
    return new TextDecoder().decode(data);
  } catch {
    throw new Error('No se pudo abrir la copia: revisá la clave.');
  }
}

/** El día está completo cuando tiene el sueño y la ansiedad de la noche. */
export const dayComplete = (e) => !!e && L.sleepHours(e) != null && e.anxiety.night != null;

export function getConfig() {
  try { return JSON.parse(localStorage.getItem(CONFIG_KEY)); } catch { return null; }
}
const setConfig = (c) => localStorage.setItem(CONFIG_KEY, JSON.stringify(c));
const patch = (values) => { const c = getConfig(); if (c) setConfig({ ...c, ...values }); };

let listener = () => {};
export const onStatus = (fn) => { listener = fn; };

const ERRORS = {
  token: 'La clave no coincide con la de la copia que ya existe.',
};

async function call(url, body) {
  let res;
  try {
    // text/plain evita la consulta previa de CORS, que Apps Script no responde.
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    res = await r.json();
  } catch {
    throw new Error('No se pudo conectar con el script. Revisá la dirección y la conexión.');
  }
  if (!res.ok) throw new Error(ERRORS[res.error] || 'El script devolvió un error.');
  return res;
}

let merged = () => {};
/** Se llama cuando la copia trajo cambios de otro dispositivo. */
export const onMerge = (fn) => { merged = fn; };

/** Primero junta lo que haya en la copia, después sube. Así un dispositivo no pisa a otro. */
async function send() {
  const config = getConfig();
  if (!config) return;
  const version = config.version || 0;
  try {
    const token = await accessToken(config.pass);
    const { payload } = await call(config.url, { action: 'load', token });
    if (!getConfig()) return; // se desactivó mientras tanto
    if (payload && store.sync(await decrypt(config.pass, payload))) merged();
    const today = L.isoDate(new Date());
    const backup = store.backupJSON();
    const { entries, deleted } = JSON.parse(backup);
    // Sin nada cargado ni borrado no se sube: una app recién instalada no pisa la copia.
    if (entries.length || Object.keys(deleted).length) {
      await call(config.url, {
        action: 'save',
        token,
        payload: await encrypt(config.pass, backup),
        date: today,
        done: dayComplete(store.getEntry(today)),
      });
    }
    patch({ sent: version, lastSync: new Date().toISOString(), error: '' });
  } catch (err) {
    patch({ error: err.message });
    throw err;
  } finally {
    listener();
  }
}

let running = null;
let lastRun = 0;
/**
 * Sincroniza si hay cambios sin enviar, o si `pull` y pasó un minuto (para traer lo de otro
 * dispositivo). Nunca lanza: el error queda en el estado.
 */
export async function flush(pull = false) {
  if (running) return running;
  const c = getConfig();
  if (!c) return;
  const pending = (c.version || 0) !== (c.sent || 0);
  if (!pending && !(pull && Date.now() - lastRun > 60000)) return;
  lastRun = Date.now();
  running = send().catch(() => {}).finally(() => { running = null; });
  await running;
  const after = getConfig();
  if (after && !after.error && after.version !== after.sent) schedule(false);
}

let timer;
export function schedule(changed = true) {
  const c = getConfig();
  if (!c) return;
  if (changed) setConfig({ ...c, version: (c.version || 0) + 1 });
  clearTimeout(timer);
  timer = setTimeout(flush, 3000);
}

/** Conecta: comprueba la clave contra la copia, junta los datos y sube. */
export async function connect(url, pass) {
  if (!URL_RE.test(url)) throw new Error('La dirección tiene que empezar con https://script.google.com/macros/s/ y terminar en /exec.');
  if (pass.length < 8) throw new Error('La clave tiene que tener al menos 8 caracteres.');
  const { payload } = await call(url, { action: 'load', token: await accessToken(pass) });
  const before = store.allEntries().length;
  if (payload) store.sync(await decrypt(pass, payload));
  const restored = Math.max(0, store.allEntries().length - before);
  setConfig({ url, pass, version: 1, sent: 0, lastSync: '', error: '' });
  await send();
  return restored;
}

export const disconnect = () => { localStorage.removeItem(CONFIG_KEY); listener(); };
