import { getPatients } from './patientService.js';
import {
  getCalendarVaccinations,
  getVaccinationAlerts,
  getPatientVaccinations,
} from './vaccinationService.js';

let cache = null;
let pending = null;
let generation = 0;

/** Invalida la carga guardada después de modificar una dosis. */
export function invalidateCalendar() {
  cache = null;
  generation += 1;
}
window.addEventListener('vaccinations:changed', invalidateCalendar);

async function loadCalendar() {
  const [calendar, directory] = await Promise.allSettled([getCalendarVaccinations(), getPatients()]);
  const patients = directory.status === 'fulfilled' ? directory.value : [];
  const warnings = [];
  if (directory.status === 'rejected') warnings.push('No se pudo cargar el directorio de pacientes.');
  if (calendar.status === 'rejected') throw calendar.reason;
  if (calendar.value !== null) return { items: calendar.value, patients, warnings };

  return loadCalendarFromIndividualRoutes(patients, warnings, directory.status);
}

async function loadCalendarFromIndividualRoutes(patients, warnings, directoryStatus) {
  // Los backends anteriores y el modo de demostración usan las rutas por paciente.
  const items = new Map();
  let alertError;
  try {
    const result = await getVaccinationAlerts();
    const alerts = Array.isArray(result) ? result : (result.items ?? []);
    alerts.forEach((item) => items.set(String(item.id), item));
  } catch (error) {
    alertError = error;
    warnings.push('No se pudo cargar la consulta global de pendientes.');
  }

  // Cada cargador toma el siguiente paciente antes de esperar la respuesta.
  let nextPatientIndex = 0;
  let failed = 0;
  async function loadNextPatientHistories() {
    while (nextPatientIndex < patients.length) {
      const patient = patients[nextPatientIndex++];
      try {
        const vaccines = await getPatientVaccinations(patient.id);
        for (const item of vaccines) {
          items.set(String(item.id), {
            ...items.get(String(item.id)),
            ...item,
            paciente_nombre: patient.nombre,
            especie: patient.especie,
            tutor_nombre: patient.tutor_nombre,
          });
        }
      } catch {
        failed += 1;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, patients.length) }, loadNextPatientHistories));
  if (alertError && (directoryStatus === 'rejected' || (failed > 0 && failed === patients.length)))
    throw alertError;
  if (failed)
    warnings.push(
      `No se pudo cargar el historial de ${failed} ${failed === 1 ? 'paciente' : 'pacientes'}.`,
    );
  return { items: [...items.values()], patients, warnings };
}

/** Obtiene las dosis y alertas que comparten las vistas del calendario. */
export async function getCalendarData({ force = false } = {}) {
  if (!force && cache && Date.now() - cache.loadedAt < 60000) return cache;
  if (!force && pending?.generation === generation) return pending.job;
  const request = { generation, job: null };
  request.job = loadCalendar().then((result) => {
    const loaded = { ...result, loadedAt: Date.now() };
    // Una carga vieja no debe reemplazar los datos tras editar una dosis.
    if (!loaded.warnings.length && pending === request && request.generation === generation)
      cache = loaded;
    return loaded;
  });
  pending = request;
  try {
    return await request.job;
  } finally {
    if (pending === request) pending = null;
  }
}
