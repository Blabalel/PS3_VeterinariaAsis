/**
 * qa-guard.js
 * Capa transversal de resiliencia, validación de entradas, protección anti-doble clic
 * y manejo de desconexión para todo el Panel Veterinario (Login + SPA).
 */
(() => {
  if (window.__VET_QA_GUARD_INSTALLED__) return;
  window.__VET_QA_GUARD_INSTALLED__ = true;

  const REQUEST_TIMEOUT_MS = 35000;
  const SLOW_NOTICE_MS = 4500;
  const CLICK_COOLDOWN_MS = 700;

  // ---------------------------------------------------------------------------
  // 1. ESTILOS Y BANNER DE CONECTIVIDAD / ESTADO DE RED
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
        z-index: 99999;
        padding: 10px 16px;
        font-family: 'DM Sans', system-ui, sans-serif;
        font-size: 0.9rem;
        font-weight: 600;
        text-align: center;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
        transition: transform 0.2s ease, opacity 0.2s ease;
      }
      .qa-net-banner.hidden {
        display: none;
      }
      .qa-net-banner.offline {
        background: #991b1b;
        color: #ffffff;
      }
      .qa-net-banner.slow {
        background: #92400e;
        color: #ffffff;
      }
      .qa-net-banner.online {
        background: #166534;
        color: #ffffff;
      }
    `;
    document.head.appendChild(style);
  }

  let bannerEl = null;
  let onlineHideTimer = null;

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
    clearTimeout(onlineHideTimer);
    el.className = `qa-net-banner ${type}`;
    el.textContent = text;
    if (autoHideMs > 0) {
      onlineHideTimer = setTimeout(() => {
        if (navigator.onLine) el.classList.add('hidden');
      }, autoHideMs);
    }
  }

  function hideSlowBannerIfOnline() {
    if (!bannerEl) return;
    if (navigator.onLine && bannerEl.classList.contains('slow')) {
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
      if (!navigator.onLine) handleOffline();
    });
  } else if (!navigator.onLine) {
    handleOffline();
  }

  // ---------------------------------------------------------------------------
  // 2. ESCUDO GLOBAL DE RED (TIMEOUT + COLD START + CORTE EN PLENO SERVICIO)
  // ---------------------------------------------------------------------------
  const originalFetch = window.fetch.bind(window);
  let activeRequests = 0;

  window.fetch = async function guardedFetch(input, init = {}) {
    if (!navigator.onLine) {
      handleOffline();
      const err = new Error(
        'Sin conexión a internet. Verifica tu red e intenta nuevamente.'
      );
      err.code = 'OFFLINE';
      throw err;
    }

    const controller = new AbortController();
    const externalSignal = init?.signal;
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', () => controller.abort(), {
          once: true,
        });
      }
    }

    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);

    activeRequests += 1;
    const slowTimerId = setTimeout(() => {
      if (navigator.onLine && activeRequests > 0) {
        showBanner(
          'slow',
          'Conectando con el servidor en la nube, por favor espera un momento…'
        );
      }
    }, SLOW_NOTICE_MS);

    try {
      const response = await originalFetch(input, {
        ...init,
        signal: controller.signal,
      });
      return response;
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
      if (activeRequests === 0) {
        hideSlowBannerIfOnline();
      }
    }
  };

  // ---------------------------------------------------------------------------
  // 3. PROTECCIÓN ANTI-DOBLE PULSACIÓN EN BOTONES CRÍTICOS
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

  document.addEventListener(
    'click',
    (event) => {
      const btn = event.target?.closest?.('button');
      if (!btn) return;

      // No frenar botones de cancelar, cerrar diálogo, mostrar contraseña ni controles de FullCalendar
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
  // 4. SANITIZACIÓN Y VALIDACIÓN ESTRICTA DE INPUTS
  // ---------------------------------------------------------------------------
  // 4.1 Bloquear caracteres inválidos en inputs numéricos (peso, temperatura, etc.)
  document.addEventListener(
    'keydown',
    (event) => {
      const el = event.target;
      if (!(el instanceof HTMLInputElement) || el.type !== 'number') return;
      const blocked = ['e', 'E', '+'];
      const minVal = el.min !== '' ? Number(el.min) : null;
      if (minVal !== null && !Number.isNaN(minVal) && minVal >= 0) {
        blocked.push('-');
      }
      if (blocked.includes(event.key)) {
        event.preventDefault();
      }
    },
    true
  );

  // 4.2 Limpiar caracteres de control y etiquetas <script> al perder foco o enviar
  function sanitizeTextValue(value, isTextarea = false) {
    if (typeof value !== 'string') return value;
    let cleaned = isTextarea
      ? value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      : value.replace(/[\u0000-\u001F\u007F]/g, '');
    // Neutraliza intentos básicos de inyección HTML/Script en campos clínicos
    cleaned = cleaned.replace(/<\s*\/?\s*script[^>]*>/gi, '');
    return cleaned;
  }

  document.addEventListener(
    'blur',
    (event) => {
      const el = event.target;
      if (
        !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)
      ) {
        return;
      }
      if (
        el.type === 'password' ||
        el.type === 'file' ||
        el.type === 'date' ||
        el.type === 'checkbox' ||
        el.type === 'radio'
      ) {
        return;
      }
      const isTextarea = el instanceof HTMLTextAreaElement;
      const cleaned = sanitizeTextValue(el.value, isTextarea).trim();
      if (cleaned !== el.value) {
        el.value = cleaned;
      }
    },
    true
  );

  // 4.3 Protección previa al envío de cualquier formulario (bloqueo offline + limpieza)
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

      const inputs = form.querySelectorAll('input, textarea');
      for (const el of inputs) {
        if (
          el.type === 'password' ||
          el.type === 'file' ||
          el.type === 'date' ||
          el.type === 'checkbox' ||
          el.type === 'radio'
        ) {
          continue;
        }
        const isTextarea = el instanceof HTMLTextAreaElement;
        const cleaned = sanitizeTextValue(el.value, isTextarea).trim();
        if (cleaned !== el.value) {
          el.value = cleaned;
        }
      }
    },
    true
  );

  // ---------------------------------------------------------------------------
  // 5. RED DE SEGURIDAD CONTRA PROMESAS RECHAZADAS NO CAPTURADAS
  // ---------------------------------------------------------------------------
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    if (
      reason?.code === 'OFFLINE' ||
      reason?.code === 'TIMEOUT' ||
      reason?.code === 'NETWORK_ERROR'
    ) {
      event.preventDefault();
      showBanner('offline', reason.message, 5000);
    }
  });
})();