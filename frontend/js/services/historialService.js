/**
 * Historial Service - API calls related to clinical history/triaje.
 */
import { requestJson, fetchApi, mockApi, redirectToLogin } from '../api/client.js';
import { ROUTES } from '../api/endpoints.js';
import { MOCK_MODE } from '../config.js';
import { authHeaders } from '../session.js';
import { PanelError, readApiError } from '../api/errors.js';

/**
 * Fetches pending cases (triaje queue).
 * @returns {Promise<Array>} List of pending cases
 */
export async function getPendingCases() {
  if (MOCK_MODE) return mockApi.getPendingCases();
  return requestJson(ROUTES.pendingCases);
}

/** Consulta los casos que ya fueron revisados. */
export async function getReviewedCases() {
  if (MOCK_MODE) return mockApi.getReviewedCases();
  return requestJson('/api/historial/revisados');
}

/** Consulta los datos completos del caso solicitado. */
export async function getCase(historyId) {
  if (MOCK_MODE) return mockApi.getCase(historyId);
  return requestJson(`/api/historial/${historyId}/caso`);
}

/**
 * Marks a case as reviewed.
 * @param {number} historyId - History/Case ID
 * @param {Object} data - Review data { estado, notas_veterinario }
 * @returns {Promise<Object>} Updated case
 */
export async function markCaseReviewed(historyId, data) {
  if (MOCK_MODE) return mockApi.markCaseReviewed(historyId, data.notas_veterinario);
  return requestJson(ROUTES.reviewCase(historyId), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

/**
 * Downloads patient PDF.
 * @param {number} patientId - Patient ID
 * @returns {Promise<Object>} { blob, filename }
 */
export async function downloadPatientPdf(patientId) {
  if (MOCK_MODE) return mockApi.downloadPatientPdf(patientId);
  const response = await fetchApi(ROUTES.patientHistoryPdf(patientId), {
    headers: authHeaders({ Accept: 'application/pdf' }),
  });
  if (response.status === 401) redirectToLogin();
  if (!response.ok) throw await readApiError(response);
  if (!/^application\/pdf(?:;|$)/i.test(response.headers.get('content-type') ?? '')) {
    throw new PanelError('El archivo recibido no es un PDF válido. Intenta descargarlo de nuevo.');
  }
  try {
    return { blob: await response.blob(), filename: `historial-paciente-${patientId}.pdf` };
  } catch (error) {
    throw new PanelError('La descarga se interrumpió. Intenta descargar el historial de nuevo.', {
      cause: error,
    });
  }
}

export { ROUTES };
