import { fetchApi, redirectToLogin } from '../api/client.js';
import { authHeaders } from '../session.js';
import { $, escapeHtml } from '../utils.js';
import { errorMessage, readApiError } from '../api/errors.js';

const bindings = new WeakMap();

/** Construye el marcador que permite solicitar una fotografía clínica. */
export function privatePhotoMarkup(source, autoload = false) {
  if (!/^\/api\/historial\/\d+\/foto$/.test(source ?? '')) return '';
  return (
    '<div class="case-photos" data-private-photo="' +
    escapeHtml(source) +
    '"' +
    (autoload ? ' data-photo-autoload' : '') +
    '>' +
    '<button type="button" class="secondary-button compact-button">Ver fotografía</button>' +
    '<p class="help-text" role="status"></p></div>'
  );
}

/** Libera los recursos de fotografía asociados al contenido que se va a retirar. */
export function unbindPrivatePhotos(area) {
  bindings.get(area)?.();
}

/** Conecta los marcadores del área con la carga autenticada de fotos. */
export function bindPrivatePhotos(area) {
  unbindPrivatePhotos(area);
  const targets = area.querySelectorAll('[data-private-photo]');
  if (!targets.length) return;
  const detail = $('#detail-content');
  const controller = new AbortController();
  const urls = [];
  function cleanup() {
    controller.abort();
    urls.forEach((url) => URL.revokeObjectURL(url));
    detail.removeEventListener('detail-dismiss', cleanup);
    bindings.delete(area);
  }
  detail.addEventListener('detail-dismiss', cleanup, { once: true });
  bindings.set(area, cleanup);

  for (const target of targets) {
    const button = target.querySelector('button');
    const status = target.querySelector('[role="status"]');
    async function load() {
      button.disabled = true;
      status.textContent = 'Cargando fotografía…';
      try {
        const response = await fetchApi(target.dataset.privatePhoto, {
          headers: authHeaders(),
          signal: controller.signal,
        });
        if (response.status === 401) redirectToLogin();
        if (response.status === 404) {
          status.textContent = 'La fotografía de este caso ya no está disponible.';
          button.hidden = true;
          return;
        }
        if (!response.ok) throw await readApiError(response);
        const photo = await response.blob();
        if (controller.signal.aborted) return;
        const url = URL.createObjectURL(photo);
        urls.push(url);
        const link = document.createElement('a');
        link.className = 'case-photo';
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener';
        const image = document.createElement('img');
        image.src = url;
        image.alt = 'Fotografía adjunta al reporte';
        link.append(image);
        target.replaceChildren(link);
      } catch (error) {
        if (controller.signal.aborted) return;
        status.textContent = 'No se pudo cargar la fotografía. ' + errorMessage(error);
        button.textContent = 'Reintentar fotografía';
        button.disabled = false;
      }
    }
    button.addEventListener('click', load, { signal: controller.signal });
    if (target.hasAttribute('data-photo-autoload')) load();
  }
}
