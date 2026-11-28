import { API_ROUTES } from '../config.js';
import { resolverRutas, RUTAS_PREDETERMINADAS as DEFAULT_ROUTES } from './rutas.js';

// Los servicios comparten este mapa de rutas configuradas.
const ROUTES = resolverRutas(API_ROUTES);

export { ROUTES, DEFAULT_ROUTES };
