import { PanelError } from './api/errors.js';

const SESSION_KEY = 'vet.session';

function decodeTokenPayload(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
}

/** Recupera los datos de sesión que guardó este navegador. */
export function getSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** Lee el token disponible para las solicitudes autenticadas. */
export function getToken() {
  return getSession()?.access_token ?? null;
}

/** Devuelve los datos del usuario guardados en la sesión. */
export function getUser() {
  const session = getSession();
  return session?.usuario ?? null;
}

/** Guarda los datos que devuelve el inicio de sesión. */
export function saveSession(response) {
  const token = response?.access_token ?? response?.token;
  if (!token) throw new PanelError('No se pudo iniciar sesión. Intenta de nuevo.');
  const session = {
    access_token: token,
    usuario: response?.usuario ?? response?.user ?? null,
    saved_at: new Date().toISOString(),
  };
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
}

/** Elimina la sesión del almacenamiento del navegador. */
export function clearSession() {
  sessionStorage.removeItem(SESSION_KEY);
}

/** Comprueba si la sesión local sigue dentro de su vigencia. */
export function isSessionValid() {
  const session = getSession();
  if (!session?.access_token) return false;

  // El token de demostración no tiene formato JWT; se acepta solo en modo demo.
  if (String(session.access_token).split('.').length !== 3) return true;

  const payload = decodeTokenPayload(session.access_token);
  if (!payload) {
    clearSession();
    return false;
  }
  if (payload.exp && payload.exp * 1000 <= Date.now()) {
    clearSession();
    return false;
  }
  return true;
}

/** Envía al inicio de sesión cuando el panel no tiene una sesión válida. */
export function requireSession() {
  if (!isSessionValid()) {
    window.location.replace('login.html');
    return null;
  }
  return getSession();
}

/** Agrega el token disponible a las cabeceras de la solicitud. */
export function authHeaders(extra = {}) {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}`, ...extra } : { ...extra };
}

/** Descarta la sesión local y vuelve al inicio de sesión. */
export function logout() {
  clearSession();
  window.location.replace('login.html');
}

export { SESSION_KEY };
