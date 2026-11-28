import { RUTAS_PREDETERMINADAS } from './api/rutas.js';

// true = demo local sin backend; false = usa la API real en el mismo origen.
const MOCK_MODE = false;
const API_BASE_URL = window.VET_API_BASE_URL || window.location.origin;

const API_ROUTES = Object.freeze({ ...RUTAS_PREDETERMINADAS });

export { MOCK_MODE, API_BASE_URL, API_ROUTES };
