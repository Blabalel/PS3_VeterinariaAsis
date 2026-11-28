import { API_BASE_URL, API_ROUTES, MOCK_MODE } from '../config.js';
import { authHeaders, clearSession } from '../session.js';
import { PanelError, readApiError } from './errors.js';
import { resolverRutas } from './rutas.js';

const ROUTES = resolverRutas(API_ROUTES);

/**
 * Construye la URL absoluta de una ruta de la API.
 */
export function apiUrl(path) {
  if (typeof path !== 'string' || !path.trim()) {
    throw new PanelError('No se pudo abrir esta sección. Recarga el panel e inténtalo de nuevo.');
  }
  return new URL(path, API_BASE_URL);
}

/** Envía una solicitud con tiempo límite y respeta la cancelación del llamador. */
export async function fetchApi(path, options = {}) {
  const timeout = AbortSignal.timeout(15000);
  const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
  try {
    return await fetch(apiUrl(path), { ...options, signal });
  } catch (error) {
    if (timeout.aborted)
      throw new PanelError('El servidor tardó demasiado en responder. Intenta de nuevo.');
    if (options.signal?.aborted) throw error;
    throw new PanelError('No se pudo conectar con el servidor. Comprueba tu conexión.', {
      cause: error,
    });
  }
}

/**
 * Envía una solicitud autenticada e interpreta la respuesta JSON o el error.
 */
export async function requestJson(path, options = {}) {
  const response = await fetchApi(path, {
    ...options,
    headers: {
      Accept: 'application/json',
      ...authHeaders(),
      ...(options.headers ?? {}),
    },
  });
  if (!response.ok) {
    const login = String(path).includes('/auth/login');
    if (response.status === 401 && !login) redirectToLogin();
    throw await readApiError(response, { login });
  }
  if (response.status === 204) return null;
  try {
    return await response.json();
  } catch (error) {
    if (error.name === 'TimeoutError') {
      throw new PanelError('El servidor tardó demasiado en responder. Intenta de nuevo.', {
        cause: error,
      });
    }
    throw new PanelError('El servidor envió una respuesta que no se pudo leer. Intenta de nuevo.', {
      cause: error,
    });
  }
}

/**
 * Redirige al inicio de sesión cuando la sesión caducó.
 */
function redirectToLogin() {
  clearSession();
  const loginUrl = new URL('login.html', API_BASE_URL);
  loginUrl.searchParams.set('expired', '1');
  if (
    !window.location.pathname.endsWith('/login.html') &&
    !window.location.pathname.endsWith('/login')
  ) {
    window.location.replace(loginUrl);
  }
}

export { mockApi } from './demo.js';
export { MOCK_MODE, ROUTES, redirectToLogin };
