const DEFAULT_VIEW = 'resumen';

/** Interpreta el fragmento de navegación del panel. */
export function parseRoute(hash = window.location.hash) {
  const raw = String(hash || '')
    .replace(/^#\/?/, '')
    .replace(/\/+$/, '');
  const [section, id] = raw.split('/');

  if (section === 'pacientes') {
    return { view: 'pacientes', id: id || null, caseId: null };
  }
  if (['vacunacion', 'telemedicina', 'reportes'].includes(section)) {
    return { view: section, id: null, caseId: null };
  }
  if (section === 'caso' && id) {
    return { view: 'resumen', id: null, caseId: id };
  }
  return { view: DEFAULT_VIEW, id: null, caseId: null };
}

/** Convierte la ruta del panel al fragmento de la URL. */
export function routeToHash(path) {
  return `#/${String(path ?? '').replace(/^#?\/?/, '')}`;
}

/** Cambia la ruta activa para que el enrutador procese la navegación. */
export function navigate(path) {
  const hash = routeToHash(path);
  if (window.location.hash !== hash) window.location.hash = hash;
}

/** Actualiza la URL de un detalle que el panel ya abrió. */
export function setRouteSilently(path) {
  const hash = routeToHash(path);
  if (window.location.hash !== hash) history.replaceState(null, '', hash);
  window.dispatchEvent(new Event('vet:route-silent'));
}

/** Devuelve la ruta que representa la URL actual. */
export function currentRoute() {
  return parseRoute();
}

/** Conecta los cambios en la URL con las vistas del panel. */
export function initRouter(onRoute) {
  const handle = () => onRoute(parseRoute());
  window.addEventListener('hashchange', handle);
  if (!window.location.hash) {
    history.replaceState(null, '', routeToHash(DEFAULT_VIEW));
  }
  handle();
}
