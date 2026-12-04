/**
 * qa-guard.js — Blindaje Total QA
 * Validaciones estrictas (celulares bolivianos 7/8, fechas/calendarios, pesos, correos, nombres),
 * anti-doble clic, protección de modales en curso, anti-XSS y escudo de red offline/timeout.
 */
(() => {
  if (window.__VET_QA_GUARD_INSTALLED__) return;
  window.__VET_QA_GUARD_INSTALLED__ = true;

  const REQUEST_TIMEOUT_MS = 35000;
  const SLOW_NOTICE_MS = 4500;
  const CLICK_COOLDOWN_MS = 800;

  // Fecha actual en zona horaria de Bolivia (America/La_Paz) en formato YYYY-MM-DD
  function boliviaToday() {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/La_Paz',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(new Date());
      const y = parts.find((p) => p.type === 'year')?.value;
      const m = parts.find((p) => p.type === 'month')?.value;
      const d = parts.find((p) => p.type === 'day')?.value;
      if (y && m && d) return `${y}-${m}-${d}`;
    } catch {
      /* fallback local */
    }
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  // ---------------------------------------------------------------------------
  // 1. ESTILOS Y BANNER GLOBAL DE ALERTAS / CONECTIVIDAD
  // ---------------------------------------------------------------------------
  function injectStyles() {
    if (document.getElementById('qa-guard-styles')) return;
    const style = document.createElement('style');
    style.id = 'qa-guard-styles';
    style.textContent = `
      .qa-net-banner {
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        z-index: 999999;
        padding: 11px 16px;
        font-family: 'DM Sans', system-ui, sans-serif;
        font-size: 0.9rem;
        font-weight: 600;
        text-align: center;
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.16);
      }
      .qa-net-banner.hidden { display: none; }
      .qa-net-banner.offline,
      .qa-net-banner.error { background: #991b1b; color: #ffffff; }
      .qa-net-banner.slow,
      .qa-net-banner.warn { background: #92400e; color: #ffffff; }
      .qa-net-banner.online { background: #166534; color: #ffffff; }
      .qa-inline-error {
        display: block;
        margin-top: 4px;
        font-size: 0.8rem;
        font-weight: 600;
        color: #b91c1c;
      }
      [aria-invalid="true"] {
        border-color: #dc2626 !important;
        outline-color: #dc2626 !important;
      }
    `;
    document.head.appendChild(style);
  }

  let bannerEl = null;
  let bannerTimer = null;

  function ensureBanner() {
    if (bannerEl && bannerEl.isConnected) return bannerEl;
    injectStyles();
    bannerEl = document.createElement('div');
    bannerEl.id = 'qa-net-banner';
    bannerEl.className = 'qa-net-banner hidden';
    bannerEl.setAttribute('role', 'alert');
    bannerEl.setAttribute('aria-live', 'assertive');
    document.body.prepend(bannerEl);
    return bannerEl;
  }

  function showBanner(type, text, autoHideMs = 0) {
    const el = ensureBanner();
    clearTimeout(bannerTimer);
    el.className = `qa-net-banner ${type}`;
    el.textContent = text;
    if (autoHideMs > 0) {
      bannerTimer = setTimeout(() => {
        if (navigator.onLine) el.classList.add('hidden');
      }, autoHideMs);
    }
  }

  function hideSlowBannerIfOnline() {
    if (bannerEl && navigator.onLine && bannerEl.classList.contains('slow')) {
      bannerEl.classList.add('hidden');
    }
  }

  function handleOffline() {
    showBanner(
      'offline',
      'Sin conexión a internet. Tus datos escritos siguen en pantalla; reconecta antes de guardar.'
    );
  }

  function handleOnline() {
    showBanner('online', 'Conexión a internet restablecida.', 3500);
  }

  window.addEventListener('offline', handleOffline);
  window.addEventListener('online', handleOnline);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      injectStyles();
      if (!navigator.onLine) handleOffline();
    });
  } else {
    injectStyles();
    if (!navigator.onLine) handleOffline();
  }

  // ---------------------------------------------------------------------------
  // 2. ESCUDO GLOBAL DE RED (TIMEOUT + COLD START + DESCONEXIÓN)
  // ---------------------------------------------------------------------------
  const originalFetch = window.fetch.bind(window);
  let activeRequests = 0;

  window.fetch = async function guardedFetch(input, init = {}) {
    if (!navigator.onLine) {
      handleOffline();
      const err = new Error('Sin conexión a internet. Verifica tu red e intenta nuevamente.');
      err.code = 'OFFLINE';
      throw err;
    }

    const controller = new AbortController();
    const externalSignal = init?.signal;
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener('abort', () => controller.abort(), { once: true });
    }

    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);

    activeRequests += 1;
    const slowTimerId = setTimeout(() => {
      if (navigator.onLine && activeRequests > 0) {
        showBanner('slow', 'Conectando con el servidor en la nube, por favor espera un momento…');
      }
    }, SLOW_NOTICE_MS);

    try {
      return await originalFetch(input, { ...init, signal: controller.signal });
    } catch (error) {
      if (timedOut) {
        const timeoutErr = new Error(
          'El servidor tardó demasiado en responder. Intenta nuevamente en unos segundos.'
        );
        timeoutErr.code = 'TIMEOUT';
        throw timeoutErr;
      }
      if (!navigator.onLine) {
        handleOffline();
        const netErr = new Error(
          'Se perdió la conexión a internet durante la operación. Tus datos siguen en pantalla.'
        );
        netErr.code = 'OFFLINE';
        throw netErr;
      }
      if (error?.name === 'TypeError') {
        const connErr = new Error(
          'No se pudo establecer comunicación con el servidor. Verifica tu conexión e intenta de nuevo.'
        );
        connErr.code = 'NETWORK_ERROR';
        throw connErr;
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
      clearTimeout(slowTimerId);
      activeRequests = Math.max(0, activeRequests - 1);
      if (activeRequests === 0) hideSlowBannerIfOnline();
    }
  };

  // Evitar que el usuario cierre o recargue la pestaña mientras se está guardando algo
  window.addEventListener('beforeunload', (event) => {
    const busyForm = document.querySelector('form[aria-busy="true"]');
    if (busyForm || activeRequests > 0) {
      event.preventDefault();
      event.returnValue = '';
    }
  });

  // ---------------------------------------------------------------------------
  // 3. PROTECCIÓN ANTI-DOBLE CLIC, BLOQUEO EN CURSO Y ACCIONES DESTRUCTIVAS
  // ---------------------------------------------------------------------------
  const lastClickTime = new WeakMap();
  const GUARDED_BUTTON_SELECTOR = [
    '#refresh-button',
    '#new-patient-button',
    '#new-vaccine-button',
    '.js-logout',
    'button[type="submit"]',
    'button[data-action]',
  ].join(',');

  // No permitir cerrar el diálogo con Escape mientras un formulario está guardando
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && document.querySelector('form[aria-busy="true"]')) {
        event.preventDefault();
        event.stopImmediatePropagation();
        showBanner('warn', 'No puedes cerrar la ventana mientras se están guardando los datos.', 3500);
      }
    },
    true
  );

  document.addEventListener(
    'click',
    (event) => {
      const btn = event.target?.closest?.('button');
      if (!btn) return;

      // Impedir cerrar diálogo o cancelar mientras hay un guardado en curso
      if (
        (btn.id === 'close-dialog' || btn.id === 'cancel-vaccine' || btn.id === 'cancel-patient-registration' || btn.id === 'cancel-profile-form') &&
        document.querySelector('form[aria-busy="true"]')
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        showBanner('warn', 'Espera a que termine el guardado antes de cancelar o cerrar.', 3500);
        return;
      }

      // No frenar controles de navegación normales ni calendario
      if (
        btn.id === 'close-dialog' ||
        btn.id === 'cancel-vaccine' ||
        btn.id === 'toggle-password' ||
        btn.classList.contains('fc-button')
      ) {
        return;
      }

      if (btn.disabled || btn.getAttribute('aria-busy') === 'true') {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }

      // Bloquear cierre de sesión si hay un guardado activo
      if (btn.classList.contains('js-logout') && document.querySelector('form[aria-busy="true"]')) {
        event.preventDefault();
        event.stopImmediatePropagation();
        showBanner('warn', 'No puedes cerrar sesión mientras se guarda un registro.', 3500);
        return;
      }

      // Anti-doble pulsación en botones críticos
      if (btn.matches(GUARDED_BUTTON_SELECTOR)) {
        const now = Date.now();
        const prev = lastClickTime.get(btn) || 0;
        if (now - prev < CLICK_COOLDOWN_MS) {
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        }
        lastClickTime.set(btn, now);
      }
    },
    true
  );

  // ---------------------------------------------------------------------------
  // 4. VALIDACIONES ESTRICTAS (BOLIVIA 7/8, FECHAS, PESO, CORREO, NOMBRES, XSS)
  // ---------------------------------------------------------------------------
  const EMAIL_REGEX = /^[^\s@]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;
  const NAME_REGEX = /^\p{L}[\p{L}\p{M}]*(?:[ '’-]+\p{L}[\p{L}\p{M}]*)*$/u;
  const BOLIVIA_PHONE_REGEX = /^[567]\d{7}$/;
  const DATE_ISO_REGEX = /^\d{4}-\d{2}-\d{2}$/;

  function isPhoneField(el) {
    return (
      el instanceof HTMLInputElement &&
      (el.type === 'tel' ||
        el.id.includes('phone') ||
        el.name.includes('telefono'))
    );
  }

  function isWeightField(el) {
    return (
      el instanceof HTMLInputElement &&
      (el.id.includes('weight') || el.name === 'peso_kg')
    );
  }

  function isNameField(el) {
    return (
      el instanceof HTMLInputElement &&
      ['new-patient-name', 'new-tutor-name', 'edit-tutor-name'].includes(el.id)
    );
  }

  function sanitizeText(value, isTextarea = false) {
    if (typeof value !== 'string') return value;
    let cleaned = isTextarea
      ? value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      : value.replace(/[\u0000-\u001F\u007F]/g, '');
    cleaned = cleaned
      .replace(/<\s*\/?\s*(script|iframe|object|embed)[^>]*>/gi, '')
      .replace(/javascript\s*:/gi, '')
      .replace(/on\w+\s*=/gi, '');
    return cleaned;
  }

  function setFieldError(el, message) {
    const form = el.closest('form');
    if (!form || !el.id) return;
    let errEl = form.querySelector(`#${CSS.escape(el.id)}-error`) || form.querySelector(`#${CSS.escape(el.id)}-qa-error`);
    if (!errEl && message) {
      errEl = document.createElement('small');
      errEl.id = `${el.id}-qa-error`;
      errEl.className = 'qa-inline-error field-error';
      el.insertAdjacentElement('afterend', errEl);
    }
    if (errEl) errEl.textContent = message;
    el.setAttribute('aria-invalid', String(Boolean(message)));
  }

  function validateFieldStrict(el) {
    if (
      !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) ||
      el.disabled ||
      el.type === 'hidden'
    ) {
      return '';
    }

    const raw = el.value ?? '';
    const value = el.type === 'password' ? raw : raw.trim();

    // 1. Obligatorios y anti-espacios
    if (el.required && !value) {
      return 'Este campo es obligatorio y no puede quedar vacío.';
    }
    if (el.required && el.type === 'password' && !raw.trim()) {
      return 'La contraseña no puede contener solo espacios en blanco.';
    }
    if (!value) return '';

    // 2. Celular boliviano (8 dígitos, inicia con 5, 6 o 7)
    if (isPhoneField(el)) {
      if (!BOLIVIA_PHONE_REGEX.test(value)) {
        return 'El celular boliviano debe tener exactamente 8 dígitos e iniciar con 5, 6 o 7 (ej. 71234567).';
      }
      return '';
    }

    // 3. Correo electrónico
    if (el instanceof HTMLInputElement && el.type === 'email') {
      if (value.length > 100 || !EMAIL_REGEX.test(value) || value.includes('..')) {
        return 'Ingresa un correo electrónico válido (ej. nombre@dominio.com).';
      }
      return '';
    }

    // 4. Nombres (mascota y tutor)
    if (isNameField(el)) {
      if (value.length < 2) return 'El nombre debe tener al menos 2 caracteres.';
      if (!NAME_REGEX.test(value)) return 'El nombre solo puede contener letras y espacios (sin números ni símbolos).';
      return '';
    }

    // 5. Peso (kg)
    if (isWeightField(el)) {
      if (!/^(?:\d+(?:[.,]\d{1,2})?|[.,]\d{1,2})$/.test(value)) {
        return 'Ingresa un peso válido con máximo 2 decimales (ej. 12.5).';
      }
      const num = Number(value.replace(',', '.'));
      if (!Number.isFinite(num) || num <= 0) return 'El peso debe ser mayor a 0 kg.';
      if (num > 250) return 'El peso no puede superar los 250 kg.';
      return '';
    }

    // 6. Fechas / Calendarios
    if (el instanceof HTMLInputElement && el.type === 'date') {
      if (!DATE_ISO_REGEX.test(value)) {
        return 'Ingresa una fecha válida con año de 4 dígitos.';
      }
      const today = boliviaToday();
      if (el.id === 'vaccine-date' || el.id === 'reschedule-date') {
        if (value < today) {
          return 'No puedes programar ni reprogramar una vacuna en una fecha pasada. Elige hoy o una fecha futura.';
        }
      } else if (el.id === 'apply-date') {
        if (value > today) {
          return 'No puedes registrar la aplicación de una vacuna en una fecha futura.';
        }
      } else if (el.id === 'new-patient-birth') {
        if (value > today) return 'La fecha de nacimiento no puede ser futura.';
        if (value < '1980-01-01') return 'La fecha de nacimiento debe ser igual o posterior a 1980.';
      }
      if (el.min && value < el.min) {
        return `La fecha no puede ser anterior a ${el.min}.`;
      }
      if (el.max && value > el.max) {
        return `La fecha no puede ser posterior a ${el.max}.`;
      }
      return '';
    }

    // 7. Contraseña nueva
    if (el.id === 'new-tutor-password' && raw.length < 8) {
      return 'La contraseña debe tener al menos 8 caracteres.';
    }

    return '';
  }

  // Bloqueo de teclas inválidas en tiempo real (teléfono boliviano, peso y números)
  document.addEventListener(
    'keydown',
    (event) => {
      const el = event.target;
      if (!(el instanceof HTMLInputElement)) return;

      const navKeys = ['Backspace', 'Delete', 'Tab', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter'];
      if (navKeys.includes(event.key) || event.ctrlKey || event.metaKey) return;

      if (isPhoneField(el)) {
        if (!/^[0-9]$/.test(event.key)) {
          event.preventDefault();
          return;
        }
        // Si ya tiene 8 dígitos y no hay texto seleccionado, bloquear más dígitos
        const hasSelection = el.selectionStart !== el.selectionEnd;
        if (el.value.length >= 8 && !hasSelection) {
          event.preventDefault();
        }
        return;
      }

      if (isWeightField(el)) {
        if (!/^[0-9.,]$/.test(event.key)) {
          event.preventDefault();
        }
        return;
      }

      if (el.type === 'number') {
        const blocked = ['e', 'E', '+'];
        const minVal = el.min !== '' ? Number(el.min) : null;
        if (minVal !== null && !Number.isNaN(minVal) && minVal >= 0) blocked.push('-');
        if (blocked.includes(event.key)) event.preventDefault();
      }
    },
    true
  );

  // Limpiar automáticamente al pegar en teléfono (deja solo 8 dígitos)
  document.addEventListener(
    'input',
    (event) => {
      const el = event.target;
      if (isPhoneField(el)) {
        const digits = el.value.replace(/\D/g, '').slice(0, 8);
        if (digits !== el.value) el.value = digits;
      }
    },
    true
  );

  // Sanitizar y validar al perder foco
  document.addEventListener(
    'blur',
    (event) => {
      const el = event.target;
      if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) {
        return;
      }
      if (
        (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) &&
        !['password', 'file', 'date', 'checkbox', 'radio'].includes(el.type)
      ) {
        const cleaned = sanitizeText(el.value, el instanceof HTMLTextAreaElement).trim();
        if (cleaned !== el.value) el.value = cleaned;
      }
      const msg = validateFieldStrict(el);
      if (msg) setFieldError(el, msg);
    },
    true
  );

  // Compuerta estricta antes de enviar cualquier formulario
  document.addEventListener(
    'submit',
    (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;

      if (!navigator.onLine) {
        event.preventDefault();
        event.stopImmediatePropagation();
        handleOffline();
        return;
      }

      const controls = form.querySelectorAll('input, textarea, select');
      let firstInvalid = null;
      let firstMessage = '';

      for (const el of controls) {
        if (
          (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) &&
          !['password', 'file', 'date', 'checkbox', 'radio'].includes(el.type)
        ) {
          const cleaned = sanitizeText(el.value, el instanceof HTMLTextAreaElement).trim();
          if (cleaned !== el.value) el.value = cleaned;
        }
        const msg = validateFieldStrict(el);
        if (msg) {
          setFieldError(el, msg);
          if (!firstInvalid) {
            firstInvalid = el;
            firstMessage = msg;
          }
        }
      }

      if (firstInvalid) {
        event.preventDefault();
        event.stopImmediatePropagation();
        showBanner('error', `No se puede guardar: ${firstMessage}`, 5000);
        firstInvalid.focus();
      }
    },
    true
  );

  // ---------------------------------------------------------------------------
  // 5. RED DE SEGURIDAD GLOBAL
  // ---------------------------------------------------------------------------
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    if (['OFFLINE', 'TIMEOUT', 'NETWORK_ERROR'].includes(reason?.code)) {
      event.preventDefault();
      showBanner('offline', reason.message, 5000);
    }
  });
})();