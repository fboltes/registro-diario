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
const aesKey = async (pass, salt) => crypto.subtle.deriveKey(params(salt), await material(pass), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

/** Contraseña de acceso al script, derivada de la clave: la clave nunca sale del teléfono. */
export async function accessToken(pass) {
  const bits = await crypto.subtle.deriveBits(params(enc.encode('registro-diario:acceso')), await material(pass), 256);
  return toB64(new Uint8Array(bits));
}

export async function encrypt(pass, plain) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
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

let running = null;
async function send() {
  const config = getConfig();
  // Sin días cargados no se sube nada: una app recién instalada no debe pisar la copia.
  if (!config) return;
  const version = config.version || 0;
  if (!store.allEntries().length) return patch({ sent: version });
  const today = L.isoDate(new Date());
  try {
    await call(config.url, {
      action: 'save',
      token: await accessToken(config.pass),
      payload: await encrypt(config.pass, store.backupJSON()),
      date: today,
      done: dayComplete(store.getEntry(today)),
    });
    patch({ sent: version, lastSync: new Date().toISOString(), error: '' });
  } catch (err) {
    patch({ error: err.message });
    throw err;
  } finally {
    listener();
  }
}

/** Sube si hay cambios sin enviar. Nunca lanza: el error queda en el estado. */
export async function flush() {
  if (running) return running;
  const c = getConfig();
  if (!c || (c.version || 0) === (c.sent || 0)) return;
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

/** Conecta: primero junta lo que haya en la copia con lo del teléfono y después sube. */
export async function connect(url, pass) {
  if (!URL_RE.test(url)) throw new Error('La dirección tiene que empezar con https://script.google.com/macros/s/ y terminar en /exec.');
  if (pass.length < 8) throw new Error('La clave tiene que tener al menos 8 caracteres.');
  const { payload } = await call(url, { action: 'load', token: await accessToken(pass) });
  let restored = 0;
  if (payload) {
    const preview = store.previewImport(await decrypt(pass, payload));
    restored = preview.added + preview.updated;
    store.applyImport(preview);
  }
  setConfig({ url, pass, version: 1, sent: 0, lastSync: '', error: '' });
  await send();
  return restored;
}

export const disconnect = () => { localStorage.removeItem(CONFIG_KEY); listener(); };
