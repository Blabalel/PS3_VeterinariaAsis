import { errorMessage } from '../api/errors.js';
/**
 * Pacientes view - Patient directory and detail.
 */
import {
  deleteVaccination,
  downloadPatientPdf,
  getPatientDetail,
  getPatientHistory,
  getPatientVaccinations,
  getPatients,
  restoreVaccination,
  setPatientArchived,
  MOCK_MODE,
} from '../api.js';
import {
  $,
  ageFromBirthDate,
  escapeHtml,
  formatDate,
  initials,
  openDetail,
  resolvePhotoUrl,
  severityClass,
  severityLabel,
  scoreLabel,
  setDetailBusy,
  severityOf,
  toast,
  triggerDownload,
  vaccineStatusClass,
  vaccineStatusLabel,
} from '../utils.js';
import { setRouteSilently } from '../router.js';
import {
  bindPrivatePhotos,
  privatePhotoMarkup,
  unbindPrivatePhotos,
} from '../components/clinical-photo.js';
import {
  openAnotherPatient,
  openPatientEditor,
  openPatientRegistration,
  openTutorEditor,
} from '../patient-registration.js';
import { getUser } from '../session.js';
import { openApplyVaccineDialog, openScheduleVaccineDialog } from '../vaccine-actions.js';

let patients = [];
let initialized = false;
let activePatientTab = 'consultas';
let patientVersion = 0;
let directoryVersion = 0;

function normalizeList(result) {
  if (Array.isArray(result)) return result;
  return result?.items ?? [];
}

function relativeDays(item) {
  const days = item.dias_restantes;
  if (days === null || days === undefined) return '';
  if (days === 0) return 'Hoy';
  if (days < 0) {
    const count = Math.abs(days);
    return `Hace ${count} ${count === 1 ? 'día' : 'días'}`;
  }
  return `En ${days} ${days === 1 ? 'día' : 'días'}`;
}

function renderPatients() {
  const query = $('#patient-search').value.trim().toLocaleLowerCase('es');
  const filtered = patients.filter((patient) =>
    `${patient.nombre} ${patient.especie} ${patient.raza ?? ''} ${patient.tutor_nombre ?? ''}`
      .toLocaleLowerCase('es')
      .includes(query),
  );

  const showingArchived = $('#patient-status').value === 'archivados';
  $('#patients-empty strong').textContent = patients.length
    ? 'No hay pacientes con esta búsqueda'
    : showingArchived
      ? 'No hay pacientes archivados'
      : 'No hay pacientes activos';
  $('#patients-empty p').textContent = patients.length
    ? 'Prueba con otro nombre, tutor o especie.'
    : showingArchived
      ? 'Los pacientes archivados se pueden restaurar desde su ficha.'
      : 'Los nuevos pacientes aparecerán en este directorio.';
  $('#patients-count').textContent =
    `${filtered.length} ${filtered.length === 1 ? 'paciente' : 'pacientes'}`;
  $('#patients-empty').classList.toggle('hidden', filtered.length !== 0);
  $('#patients-table').classList.toggle('hidden', filtered.length === 0);

  $('#patients-table').innerHTML = filtered
    .map(
      (patient) => `
    <tr>
      <td><div class="patient-cell"><span class="pet-avatar">♡</span><span class="patient-info"><strong>${escapeHtml(patient.nombre)}</strong><small>${escapeHtml(patient.tutor_nombre ?? 'Tutor')} · #${escapeHtml(patient.id)}</small></span></div></td>
      <td>${escapeHtml(patient.especie)}</td><td>${escapeHtml(patient.raza || '—')}</td>
      <td>${escapeHtml(patient.sexo || '—')}</td><td class="date-cell">${formatDate(patient.fecha_registro)}</td>
      <td><button class="secondary-button table-action" data-patient-id="${escapeHtml(patient.id)}" aria-label="Ver ficha de ${escapeHtml(patient.nombre)}" title="Ver ficha">Ver ficha</button></td>
    </tr>`,
    )
    .join('');

  $('#patients-table')
    .querySelectorAll('[data-patient-id]')
    .forEach((button) => {
      button.addEventListener('click', () => {
        const patient = patients.find((item) => String(item.id) === button.dataset.patientId);
        if (!patient) return;
        showPatientDetail(patient);
        setRouteSilently(`pacientes/${patient.id}`);
      });
    });
}

function photoMarkup(detail) {
  const url = resolvePhotoUrl(detail.foto_url);
  if (url) {
    return `<img class="profile-photo" src="${escapeHtml(url)}" alt="Foto de ${escapeHtml(detail.nombre)}">`;
  }
  return `<span class="profile-avatar">${escapeHtml(initials(detail.nombre))}</span>`;
}

function historyMarkup(history) {
  if (!history.length) {
    return '<div class="empty-state"><span>♡</span><strong>Sin consultas registradas</strong><p>Este paciente aún no tiene entradas en su historial.</p></div>';
  }

  return `<div class="consultation-list">${history
    .map((record) => {
      const risk = severityOf(record);
      return `
      <article class="detail-block">
        <div class="detail-meta">
          <span class="priority ${severityClass(risk)}">${severityLabel(risk)}</span>
          <span class="score-chip">${escapeHtml(scoreLabel(record))}</span>
          ${record.estado ? `<span class="score-chip">${record.revisado || record.estado === 'revisado' ? 'Revisado' : escapeHtml(record.estado)}</span>` : ''}
        </div>
        <small>${formatDate(record.fecha_consulta ?? record.fecha, true)}</small>
        <p>${escapeHtml(record.motivo)}</p>
        ${record.respuestas?.observaciones ? `<p>${escapeHtml(record.respuestas.observaciones)}</p>` : ''}
        ${record.notas_veterinario ? `<small>NOTAS DEL VETERINARIO</small><p>${escapeHtml(record.notas_veterinario)}</p>` : ''}
        ${privatePhotoMarkup(record.foto_url)}
      </article>`;
    })
    .join('')}</div>`;
}

function vaccineMarkup(item, patientArchived) {
  const visual = item.estado_visual ?? item.estado ?? 'programada';
  const status = vaccineStatusClass(visual);
  const archived = Boolean(item.archivada_en);
  const relative = archived ? '' : relativeDays(item);
  const canApply = !archived && !['aplicada', 'cancelada'].includes(visual);
  return `
    <article class="vaccine-item">
      <div class="vaccine-item-main">
        <div class="vaccine-item-title">
          <strong>${escapeHtml(item.nombre_vacuna)}</strong>
          <span class="vaccine-status ${status}">${archived ? 'Archivada' : vaccineStatusLabel(visual)}</span>
        </div>
        <small class="vaccine-meta">Programada: ${formatDate(item.fecha_programada)}${relative ? ` · ${escapeHtml(relative)}` : ''}</small>
        ${item.fecha_aplicada ? `<small class="vaccine-meta">Aplicada: ${formatDate(item.fecha_aplicada)}${item.lote ? ` · Lote ${escapeHtml(item.lote)}` : ''}</small>` : ''}
        ${item.notas ? `<p class="vaccine-notes">${escapeHtml(item.notas)}</p>` : ''}
      </div>
      ${
        patientArchived
          ? ''
          : `<div class="vaccine-item-actions">
        ${canApply ? `<button class="secondary-button table-action" data-apply-vaccine="${escapeHtml(item.id)}" type="button">Aplicar</button>` : ''}
        ${
          archived
            ? `<button class="secondary-button table-action" data-restore-vaccine="${escapeHtml(item.id)}" type="button">Restaurar</button>`
            : visual !== 'aplicada'
              ? `<button class="secondary-button table-action" data-archive-vaccine="${escapeHtml(item.id)}" type="button">Archivar</button>`
              : ''
        }
      </div>`
      }
    </article>`;
}

function renderVaccinationTab(container, detail, vaccinations) {
  container.innerHTML = `
      <div class="tab-toolbar">
        <p>${vaccinations.length} ${vaccinations.length === 1 ? 'vacuna registrada' : 'vacunas registradas'} en la ficha.</p>
        ${detail.archivado_en ? '' : '<button class="primary-button compact-button" id="schedule-patient-vaccine" type="button">＋ Programar refuerzo</button>'}
      </div>
      ${
        vaccinations.length
          ? `<div class="vaccine-list">${vaccinations.map((item) => vaccineMarkup(item, Boolean(detail.archivado_en))).join('')}</div>`
          : '<div class="empty-state compact-empty"><span>✚</span><strong>Sin vacunas registradas</strong><p>Programa el primer refuerzo de este paciente.</p></div>'
      }`;

  $('#schedule-patient-vaccine')?.addEventListener('click', () => {
    openScheduleVaccineDialog({
      patientId: detail.id,
      patientName: detail.nombre,
      onSaved: () => reloadPatient(detail),
      closeOnSave: false,
    });
  });

  container.querySelectorAll('[data-apply-vaccine]').forEach((button) => {
    button.addEventListener('click', () => {
      const vaccine = vaccinations.find((item) => String(item.id) === button.dataset.applyVaccine);
      if (!vaccine) return;
      openApplyVaccineDialog(
        { ...vaccine, paciente_nombre: detail.nombre },
        () => reloadPatient(detail),
        { closeOnSave: false },
      );
    });
  });

  container.querySelectorAll('[data-archive-vaccine], [data-restore-vaccine]').forEach((button) => {
    button.addEventListener('click', () => changeVaccineArchive(button, detail));
  });
}

function renderPatientTab(detail, history, vaccinations) {
  document.querySelectorAll('[data-patient-tab]').forEach((button) => {
    const active = button.dataset.patientTab === activePatientTab;
    button.classList.toggle('active', active);
    button.setAttribute('role', 'tab');
    button.id = `tab-${button.dataset.patientTab}`;
    button.setAttribute('aria-controls', 'patient-tab-content');
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
  });

  const container = $('#patient-tab-content');
  if (!container) return;
  unbindPrivatePhotos(container);
  container.setAttribute('role', 'tabpanel');
  container.setAttribute('aria-labelledby', `tab-${activePatientTab}`);

  if (activePatientTab === 'vacunas') {
    renderVaccinationTab(container, detail, vaccinations);
    return;
  }

  container.innerHTML = historyMarkup(history);
  bindPrivatePhotos(container);
}

function bindPdfButton(detail) {
  $('#download-patient-pdf')?.addEventListener('click', async () => {
    const button = $('#download-patient-pdf');
    button.disabled = true;
    button.textContent = 'Preparando…';
    try {
      triggerDownload(await downloadPatientPdf(detail.id));
      toast(MOCK_MODE ? 'PDF de demostración descargado.' : 'Historial clínico descargado.');
    } catch (error) {
      toast(`No se pudo descargar el PDF. ${errorMessage(error)}`);
    } finally {
      if (button.isConnected) {
        button.disabled = false;
        button.textContent = 'PDF';
      }
    }
  });
}

function renderPatientDialog(detail, history, vaccinations, errors = []) {
  const tutor = detail.tutor ?? {};
  $('#detail-title').textContent = detail.nombre;
  $('#detail-kicker').textContent = `FICHA · PACIENTE #${detail.id}`;
  const age = detail.edad?.texto || ageFromBirthDate(detail.fecha_nacimiento) || 'Edad no registrada';
  const weight =
    detail.peso_kg !== null && detail.peso_kg !== undefined
      ? `${detail.peso_kg} kg`
      : 'Peso no registrado';
  const subtitle =
    [detail.especie, detail.raza, detail.sexo]
      .filter(Boolean)
      .map((value) => escapeHtml(value))
      .join(' · ') || 'Sin datos clínicos';

  const previousTab = $('#patient-tab-content');
  if (previousTab) unbindPrivatePhotos(previousTab);
  $('#detail-content').innerHTML = `
    <div class="dialog-body patient-profile">${errors.length ? `<p class="notice" role="alert">Ficha incompleta: no se pudieron cargar ${escapeHtml(errors.join(', '))}. Cierra y vuelve a abrir la ficha para reintentar.</p>` : ''}
      <div class="profile-hero">
        ${photoMarkup(detail)}
        <div class="profile-main">
          <div class="profile-title-row"><h3>${escapeHtml(detail.nombre)}</h3><span class="score-chip">#${escapeHtml(detail.id)}</span></div>
          <p class="profile-subtitle">${subtitle}</p>
          <div class="profile-chips">
            <span class="profile-chip">${escapeHtml(age)}</span>
            <span class="profile-chip">${escapeHtml(weight)}</span>
            <span class="profile-chip">${escapeHtml(tutor.nombre ?? 'Sin tutor')}</span>
            ${detail.archivado_en ? '<span class="profile-chip">Archivado</span>' : ''}
          </div>
        </div>
        <div class="profile-actions"><button class="secondary-button compact-button" id="download-patient-pdf" type="button">PDF</button><button class="secondary-button compact-button" id="toggle-patient-archive" type="button">${detail.archivado_en ? 'Restaurar paciente' : 'Archivar paciente'}</button>${detail.archivado_en ? '' : '<button class="secondary-button compact-button" id="edit-patient" type="button">Editar paciente</button>'}</div>
      </div>

      <div class="profile-grid">
        <article class="profile-card">
          <small>TUTOR</small>
          <strong>${escapeHtml(tutor.nombre ?? 'Sin tutor registrado')}</strong>
          <p>${escapeHtml(tutor.email ?? 'Sin correo')}</p>
          <p>${escapeHtml(tutor.telefono ?? 'Sin teléfono')}</p>
          <p>${escapeHtml(tutor.direccion ?? 'Sin dirección')}</p>
          ${tutor.id && !detail.archivado_en ? '<div class="profile-actions"><button class="secondary-button compact-button" id="edit-tutor" type="button">Editar datos del tutor</button><button class="secondary-button compact-button" id="add-mascota" type="button">Agregar otra mascota</button></div>' : ''}
        </article>
        <article class="profile-card">
          <small>ALERGIAS</small>
          <p class="allergy-text">${escapeHtml(detail.alergias?.trim() || 'Ninguna registrada')}</p>
        </article>
        <article class="profile-card">
          <small>NACIMIENTO</small>
          <p>${escapeHtml(formatDate(detail.fecha_nacimiento))}</p>
          <small>REGISTRO</small>
          <p>${escapeHtml(formatDate(detail.fecha_registro))}</p>
        </article>
      </div>

      <div class="detail-tabs" role="tablist" aria-label="Ficha del paciente">
        <button class="detail-tab" data-patient-tab="consultas" type="button">Consultas <span>${history.length}</span></button>
        <button class="detail-tab" data-patient-tab="vacunas" type="button">Vacunas <span>${vaccinations.length}</span></button>
      </div>
      <div id="patient-tab-content"></div>
    </div>`;

  bindPdfButton(detail);
  const goBack = async (saved) => {
    const target = saved?.id && saved.tutor_id ? saved : detail;
    if (saved) setRouteSilently(`pacientes/${target.id}`);
    await showPatientDetail(target);
    if (saved) await loadPatients();
  };
  $('#edit-patient')?.addEventListener('click', () => openPatientEditor(detail, goBack));
  $('#edit-tutor')?.addEventListener('click', () => openTutorEditor(tutor, goBack));
  $('#add-mascota')?.addEventListener('click', () => openAnotherPatient(tutor, goBack));
  $('#toggle-patient-archive').addEventListener('click', (event) =>
    changePatientArchive(event.currentTarget, detail),
  );
  document.querySelectorAll('[data-patient-tab]').forEach((button) => {
    button.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const tabs = [...document.querySelectorAll('[data-patient-tab]')];
      const index = tabs.indexOf(button);
      const next =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? tabs.length - 1
            : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      tabs[next].click();
      tabs[next].focus();
    });
    button.addEventListener('click', () => {
      activePatientTab = button.dataset.patientTab;
      renderPatientTab(detail, history, vaccinations);
    });
  });
  renderPatientTab(detail, history, vaccinations);
}

async function fetchPatientBundle(patient) {
  const [detailResult, historyResult, vaccinesResult] = await Promise.allSettled([
    getPatientDetail(patient.id),
    getPatientHistory(patient.id),
    getPatientVaccinations(patient.id, { includeArchived: true }),
  ]);

  if (detailResult.status === 'rejected') throw detailResult.reason;

  const errors = [];
  if (historyResult.status === 'rejected') errors.push('consultas');
  if (vaccinesResult.status === 'rejected') errors.push('vacunas');

  return {
    detail: detailResult.value,
    history: historyResult.status === 'fulfilled' ? normalizeList(historyResult.value) : [],
    vaccinations: vaccinesResult.status === 'fulfilled' ? normalizeList(vaccinesResult.value) : [],
    errors,
  };
}

async function showPatientDetail(patient) {
  const version = ++patientVersion;
  activePatientTab = 'consultas';
  if (
    openDetail(
      patient.nombre,
      `FICHA · PACIENTE #${patient.id}`,
      '<p class="loading-cell">Cargando ficha del paciente…</p>',
    ) === false
  )
    return;

  try {
    const bundle = await fetchPatientBundle(patient);
    if (
      version !== patientVersion ||
      !$('#detail-dialog').open ||
      $('#detail-kicker').textContent !== `FICHA · PACIENTE #${patient.id}`
    )
      return;
    renderPatientDialog(bundle.detail, bundle.history, bundle.vaccinations, bundle.errors);
    if (bundle.errors.length) {
      toast(`No se pudieron cargar: ${bundle.errors.join(', ')}.`);
    }
  } catch (error) {
    if (
      version !== patientVersion ||
      !$('#detail-dialog').open ||
      $('#detail-kicker').textContent !== `FICHA · PACIENTE #${patient.id}`
    )
      return;
    $('#detail-content').innerHTML =
      `<div class="dialog-body"><div class="error-state">No se pudo cargar la ficha. ${escapeHtml(errorMessage(error))} <button type="button" id="retry-patient">Reintentar</button></div></div>`;
    $('#retry-patient')?.addEventListener('click', () => showPatientDetail(patient));
  }
}

async function reloadPatient(detail) {
  const version = patientVersion;
  const content = $('#detail-content').firstElementChild;
  try {
    const bundle = await fetchPatientBundle(detail);
    if (version !== patientVersion || !$('#detail-dialog').open || !content?.isConnected) return;
    renderPatientDialog(bundle.detail, bundle.history, bundle.vaccinations, bundle.errors);
    if (bundle.errors.length) {
      toast(`No se pudieron cargar: ${bundle.errors.join(', ')}.`);
    }
  } catch (error) {
    toast(`No se pudo actualizar la ficha. ${errorMessage(error)}`);
  }
}

async function changeVaccineArchive(button, detail) {
  const vaccineId = button.dataset.archiveVaccine || button.dataset.restoreVaccine;
  const archiving = Boolean(button.dataset.archiveVaccine);
  if (
    archiving &&
    !window.confirm(
      '¿Archivar este refuerzo y retirarlo del calendario? Puedes restaurarlo desde esta ficha.',
    )
  )
    return;
  button.disabled = true;
  setDetailBusy(true);
  try {
    await (archiving ? deleteVaccination(vaccineId) : restoreVaccination(vaccineId));
    window.dispatchEvent(new Event('vaccinations:changed'));
    toast(archiving ? 'Refuerzo archivado.' : 'Refuerzo restaurado.');
    await reloadPatient(detail);
  } catch (error) {
    toast(`No se pudo actualizar el refuerzo. ${errorMessage(error)}`);
  } finally {
    setDetailBusy(false);
    if (button.isConnected) button.disabled = false;
  }
}

async function changePatientArchive(button, detail) {
  const archiving = !detail.archivado_en;
  if (
    archiving &&
    !window.confirm('¿Archivar a este paciente? Su historial y sus fotografías se conservarán.')
  )
    return;
  button.disabled = true;
  setDetailBusy(true);
  try {
    await setPatientArchived(detail.id, archiving);
    window.dispatchEvent(new Event('vaccinations:changed'));
    toast(
      archiving ? 'Paciente archivado. Puedes restaurarlo desde Archivados.' : 'Paciente restaurado.',
    );
    await Promise.all([reloadPatient(detail), loadPatients()]);
  } catch (error) {
    toast(`No se pudo actualizar el estado del paciente. ${errorMessage(error)}`);
  } finally {
    setDetailBusy(false);
    if (button.isConnected) button.disabled = false;
  }
}

/** Obtiene y muestra pacientes para el filtro activo. */
export async function loadPatients() {
  const version = ++directoryVersion;
  try {
    $('#patients-empty').classList.add('hidden');
    $('#patients-table').classList.remove('hidden');
    if (!patients.length)
      $('#patients-table').innerHTML =
        '<tr><td colspan="6" class="loading-cell">Cargando pacientes…</td></tr>';
    const result = await getPatients({ estado: $('#patient-status').value });
    if (version !== directoryVersion) return null;
    patients = normalizeList(result);
    renderPatients();
    return patients.length;
  } catch (error) {
    if (version !== directoryVersion) return null;
    $('#patients-table').innerHTML =
      `<tr><td colspan="6" class="error-state">No se pudieron cargar los pacientes. ${escapeHtml(errorMessage(error))} <button type="button" id="retry-patients">Reintentar</button></td></tr>`;
    $('#retry-patients')?.addEventListener('click', loadPatients);
    $('#patients-count').textContent = 'Error al cargar';
    toast(`No se pudieron cargar los pacientes. ${errorMessage(error)}`);
    return null;
  }
}

/** Abre la ficha que corresponde al identificador de la URL. */
export async function openPatientById(patientId) {
  if (!patients.length) await loadPatients();
  const patient = patients.find((item) => String(item.id) === String(patientId)) ?? {
    id: Number(patientId),
    nombre: 'Paciente',
  };
  await showPatientDetail(patient);
}

/** Conecta los controles de la vista de pacientes. */
export function initPacientes() {
  if (initialized) return;
  initialized = true;
  $('#patient-search').addEventListener('input', renderPatients);
  $('#patient-status').addEventListener('change', () => {
    patients = [];
    loadPatients();
  });
  $('#new-patient-button').hidden = !['admin', 'veterinario'].includes(getUser()?.rol);
  $('#new-patient-button').addEventListener('click', () =>
    openPatientRegistration(async () => {
      // Clear previous filters so the new patient is visible after registration.
      $('#patient-search').value = '';
      $('#patient-status').value = 'activos';
      await loadPatients();
    }),
  );
}
