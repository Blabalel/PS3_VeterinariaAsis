/**
 * Login page logic.
 */
import { MOCK_MODE } from './config.js';
import { isSessionValid, saveSession } from './session.js';
import { login as apiLogin } from './api/auth.js';
import { validEmail } from './validation.js';
import { errorMessage, PanelError } from './api/errors.js';

const $ = (selector) => document.querySelector(selector);
const PANEL_ROLES = new Set(['veterinario', 'admin']);

const form = $('#login-form');
const emailInput = $('#email');
const passwordInput = $('#password');
const submitButton = $('#login-submit');
const errorBox = $('#login-error');
const noticeBox = $('#login-notice');
const togglePassword = $('#toggle-password');

if (isSessionValid()) {
  window.location.replace('/#/resumen');
}

const params = new URLSearchParams(window.location.search);
if (params.get('expired') === '1') {
  showNotice('Tu sesión expiró. Vuelve a iniciar sesión.');
}

togglePassword?.addEventListener('click', () => {
  emailInput?.addEventListener('input', clearError);
  passwordInput?.addEventListener('input', clearError);
  const show = passwordInput.type === 'password';
  passwordInput.type = show ? 'text' : 'password';
  togglePassword.textContent = show ? 'Ocultar' : 'Mostrar';
  togglePassword.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
});

function showError(message) {
  errorBox.textContent = message;
  errorBox.classList.remove('hidden');
}

function clearError() {
  errorBox.textContent = '';
  errorBox.classList.add('hidden');
}

function showNotice(message) {
  noticeBox.textContent = message;
  noticeBox.classList.remove('hidden');
}

function setLoading(loading) {
  submitButton.disabled = loading;
  submitButton.textContent = loading ? 'Verificando…' : 'Iniciar sesión';
  emailInput.disabled = loading;
  passwordInput.disabled = loading;
}

function redirectToPanel() {
  window.location.replace('/#/resumen');
}

form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (submitButton.disabled) return;
  clearError();

  if (!navigator.onLine) {
    showError('Sin conexión a internet. Verifica tu red e intenta nuevamente.');
    return;
  }

  const email = emailInput.value.trim();
  const password = passwordInput.value;

  if (!validEmail(email) || !emailInput.validity.valid) {
    showError('Ingresa un correo electrónico válido.');
    emailInput.focus();
    return;
  }
  if (!password || !password.trim()) {
    showError('Ingresa tu contraseña.');
    passwordInput.focus();
    return;
  }

  setLoading(true);
  try {
    if (MOCK_MODE) {
      saveSession({
        access_token: 'demo-token',
        usuario: {
          id: 0,
          nombre: 'Equipo veterinario',
          email,
          rol: 'admin',
        },
      });
      redirectToPanel();
      return;
    }

    const payload = await apiLogin(email, password);

    const role = String(payload?.usuario?.rol ?? '').toLowerCase();
    if (!PANEL_ROLES.has(role)) {
      throw new PanelError('Esta cuenta no tiene acceso al panel veterinario.');
    }

    saveSession(payload);
    redirectToPanel();
  } catch (error) {
    const firstField = error.fields?.[0];
    showError(
      firstField?.message ?? errorMessage(error, 'No se pudo iniciar sesión. Intenta de nuevo.'),
    );
    if (firstField?.field === 'email') emailInput.focus();
    else passwordInput.select();
  } finally {
    setLoading(false);
  }
});
