import { CLINIC_ZONE, dateKey } from './calendar-model.js';

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

let toastTimer;

export function escapeHtml(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character],
  );
}

export function formatDate(value, includeTime = false) {
  if (!value) return '—';
  const date = new Date(!includeTime && dateKey(value) ? `${dateKey(value)}T12:00:00-04:00` : value);
  if (Number.isNaN(date.getTime())) return '—';
  const options = includeTime
    ? { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { day: '2-digit', month: 'short', year: 'numeric' };
  return new Intl.DateTimeFormat('es-BO', { ...options, timeZone: CLINIC_ZONE }).format(date);
}

export function initials(name) {
  return (
    String(name ?? '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0]?.toUpperCase() ?? '')
      .join('') || 'SF'
  );
}

function normalizeSeverity(value) {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/** Normaliza el nivel de riesgo devuelto por los casos clínicos. */
export function severityOf(item) {
  return normalizeSeverity(item?.nivel_gravedad ?? item?.gravedad ?? item);
}

/** Traduce el nivel de riesgo a su etiqueta visible. */
export function severityLabel(value) {
  return (
    {
      critica: 'Crítica',
      moderada: 'Moderada',
      leve: 'Leve',
    }[normalizeSeverity(value)] || 'Sin clasificar'
  );
}

/** Elige el estilo asociado al nivel de riesgo. */
export function severityClass(value) {
  const key = normalizeSeverity(value);
  return ['critica', 'moderada', 'leve'].includes(key) ? key : 'sin-dato';
}

/** Extrae el puntaje de riesgo disponible para el caso. */
export function score(item) {
  const value = item?.puntaje_riesgo ?? item?.score;
  return value != null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null;
}

/** Devuelve el puntaje de riesgo en el formato visible. */
export function scoreLabel(item) {
  const points = score(item);
  return points === null ? 'Sin puntaje' : points === 1 ? '1 punto' : `${points} puntos`;
}

/** Traduce el estado de una dosis a su etiqueta visible. */
export function vaccineStatusLabel(value) {
  return (
    {
      aplicada: 'Aplicada',
      vencida: 'Vencida',
      proxima: 'Próxima',
      programada: 'Pendiente',
      cancelada: 'Cancelada',
    }[String(value ?? '').toLowerCase()] || 'Pendiente'
  );
}

/** Elige el estilo asociado al estado de la dosis. */
export function vaccineStatusClass(value) {
  const key = String(value ?? '').toLowerCase();
  return ['aplicada', 'vencida', 'proxima', 'programada', 'cancelada'].includes(key)
    ? key
    : 'programada';
}

/** Resuelve la referencia de una foto para mostrarla en el panel. */
export function resolvePhotoUrl(source) {
  if (!source) return null;
  let raw = String(source).trim().replaceAll('\\', '/');
  if (!raw) return null;
  // Algunos registros antiguos guardaron literalmente "undefined" o "null".
  if (['undefined', 'null', 'none'].includes(raw.toLocaleLowerCase('es'))) return null;

  try {
    if (/^(https?:)?\/\//i.test(raw)) {
      const absolute = new URL(raw, window.location.origin);
      return ['http:', 'https:'].includes(absolute.protocol) ? absolute.href : null;
    }

    // Las fotos antiguas se guardaron como ../dataset/nuevas/archivo.jpg.
    raw = raw.replace(/^(\.\.\/)+/, '').replace(/^\.\//, '');
    if (raw.startsWith('dataset/')) raw = `/${raw}`;
    if (!raw.startsWith('/')) raw = `/${raw}`;

    const url = new URL(raw, window.location.origin);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** Calcula la edad visible usando la fecha de nacimiento. */
export function ageFromBirthDate(value) {
  if (!value) return null;
  const birth = new Date(value);
  if (Number.isNaN(birth.getTime())) return null;
  const today = new Date();
  let months = (today.getFullYear() - birth.getFullYear()) * 12 + (today.getMonth() - birth.getMonth());
  if (today.getDate() < birth.getDate()) months -= 1;
  months = Math.max(months, 0);
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (years === 0) return `${rest} ${rest === 1 ? 'mes' : 'meses'}`;
  if (rest === 0) return `${years} ${years === 1 ? 'año' : 'años'}`;
  return `${years} años y ${rest} meses`;
}

export function toast(message) {
  const element = $('#toast');
  if (!element) return;
  element.textContent = message;
  element.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.add('hidden'), 4000);
}

/** Inicia la descarga del contenido con el nombre indicado. */
export function triggerDownload({ blob, filename }) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

let detailDirty = false;
let detailBusy = false;
let returnFocus = null;
/** Marca si hay cambios pendientes en el detalle abierto. */
export function setDetailDirty(value) {
  detailDirty = value;
}
/** Marca si el detalle abierto está guardando cambios. */
export function setDetailBusy(value) {
  detailBusy = value;
  $('#detail-dialog')?.setAttribute('aria-busy', String(value));
  if ($('#close-dialog')) $('#close-dialog').disabled = value;
}
/** Comprueba si el detalle se puede cerrar o necesita confirmación. */
export function confirmDetailClose() {
  if (detailBusy) return false;
  return !detailDirty || window.confirm('Tienes cambios sin guardar. ¿Quieres descartarlos?');
}
window.addEventListener('beforeunload', (event) => {
  if (!detailDirty && !detailBusy) return;
  event.preventDefault();
  event.returnValue = '';
});
/** Abre un diálogo de detalle y coloca su contenido. */
export function openDetail(title, kicker, content) {
  if (!confirmDetailClose()) return false;
  detailDirty = false;
  setDetailBusy(false);
  if (!$('#detail-dialog')?.open) returnFocus = document.activeElement;
  const dialog = $('#detail-dialog');
  if (!dialog) return;
  $('#detail-title').textContent = title;
  $('#detail-kicker').textContent = kicker;
  $('#detail-content').dispatchEvent(new Event('detail-dismiss'));
  $('#detail-content').innerHTML = `<div class="dialog-body">${content}</div>`;
  if (!dialog.open) dialog.showModal();
  return true;
}

/** Cierra el diálogo de detalle cuando su estado permite hacerlo. */
export function closeDetail() {
  if (!confirmDetailClose()) return false;
  detailDirty = false;
  const dialog = $('#detail-dialog');
  if (dialog?.open) {
    $('#detail-content').dispatchEvent(new Event('detail-dismiss'));
    dialog.close();
  }
  if (returnFocus?.isConnected) returnFocus.focus();
  return true;
}
