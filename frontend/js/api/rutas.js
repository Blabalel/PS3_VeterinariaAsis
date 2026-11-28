// Rutas que usa el panel cuando la configuración no proporciona una alternativa.
export const RUTAS_PREDETERMINADAS = Object.freeze({
  login: '/api/auth/login',
  pendingCases: '/api/historial/pendientes',
  patients: '/api/pacientes/?skip=0&limit=500',
  patientDetail: (patientId) => `/api/pacientes/${patientId}`,
  patientUpdate: (patientId) => `/api/pacientes/${patientId}`,
  patientHistory: (patientId) => `/api/historial/${patientId}`,
  reviewCase: (historyId) => `/api/historial/${historyId}/revisar`,
  patientHistoryPdf: (patientId) => `/api/historial/paciente/${patientId}/pdf`,
  patientVaccinations: (patientId) => `/api/vacunacion/paciente/${patientId}`,
  vaccinationAlerts: '/api/vacunacion/alertas',
  vaccinationCreate: '/api/vacunacion/',
  vaccinationUpdate: (vaccineId) => `/api/vacunacion/${vaccineId}`,
  vaccinationDelete: (vaccineId) => `/api/vacunacion/${vaccineId}`,
});

/** Genera un mapa independiente con las rutas configuradas que tengan valor. */
export function resolverRutas(rutasConfiguradas) {
  const rutas = { ...RUTAS_PREDETERMINADAS };
  for (const [nombre, ruta] of Object.entries(rutasConfiguradas ?? {})) {
    if (ruta !== undefined) rutas[nombre] = ruta;
  }
  return rutas;
}
