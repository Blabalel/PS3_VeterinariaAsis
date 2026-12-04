import { $, closeDetail, escapeHtml as esc, openDetail, toast } from './utils.js';
import { clinicToday } from './calendar-model.js';
import { bindClinicalForm } from './components/form.js';
import {
  createPatient,
  createPatientWithTutor,
  updatePatient,
  updateTutorContact,
} from './services/patientService.js';
import { getUser } from './session.js';
import { validEmail, validName, validPhone } from './validation.js';

const optional = (selector) => $(selector).value.trim() || null;

function optionsFor(values, selected, placeholder) {
  const options = selected && !values.includes(selected) ? [...values, selected] : values;
  return (
    '<option value="">' +
    placeholder +
    '</option>' +
    options
      .map(
        (value) =>
          '<option value="' +
          esc(value) +
          '"' +
          (value === selected ? ' selected' : '') +
          '>' +
          esc(value) +
          '</option>',
      )
      .join('')
  );
}

function patientFields(patient = {}) {
  return [
    '<label class="form-field"><span>Nombre de la mascota *</span><input id="new-patient-name" name="nombre" maxlength="100" required value="' +
      esc(patient.nombre ?? '') +
      '"></label>',
    '<label class="form-field"><span>Especie *</span><select id="new-patient-species" name="especie" required>' +
      optionsFor(
        ['Canino', 'Felino', 'Ave', 'Conejo', 'Otro'],
        patient.especie,
        'Selecciona una especie',
      ) +
      '</select></label>',
    '<label class="form-field"><span>Raza</span><input id="new-patient-breed" name="raza" maxlength="50" value="' +
      esc(patient.raza ?? '') +
      '"></label>',
    '<label class="form-field"><span>Sexo</span><select id="new-patient-sex" name="sexo">' +
      optionsFor(['Macho', 'Hembra'], patient.sexo, 'Sin registrar') +
      '</select></label>',
    '<label class="form-field"><span>Fecha de nacimiento</span><input id="new-patient-birth" name="fecha_nacimiento" type="date" max="' +
      clinicToday() +
      '" value="' +
      esc(patient.fecha_nacimiento ?? '') +
      '"></label>',
    '<label class="form-field"><span>Peso (kg)</span><input id="new-patient-weight" name="peso_kg" inputmode="decimal" maxlength="18" placeholder="Ej. 12,5" value="' +
      esc(patient.peso_kg ?? '') +
      '"></label>',
    '<label class="form-field full"><span>Alergias u observaciones sobre alergias</span><textarea id="new-patient-allergies" name="alergias" maxlength="2000" rows="2">' +
      esc(patient.alergias ?? '') +
      '</textarea></label>',
  ].join('');
}

const patientValidators = {
  'new-patient-name': (value) => {
    if (!value) return 'Introduce el nombre de la mascota.';
    return validName(value) ? '' : 'Usa solo letras, espacios, guiones o apóstrofes en el nombre.';
  },
  'new-patient-species': (value) => (!value ? 'Selecciona una especie.' : ''),
  'new-patient-birth': (value) => {
    if (!value) return '';
    if (value > clinicToday()) return 'La fecha de nacimiento no puede ser futura.';
    if (value < '1980-01-01') return 'Introduce una fecha de nacimiento realista (desde 1980).';
    return '';
  },
  'new-patient-weight': (value) => {
    if (!value) return '';
    if (!/^(?:\d+(?:[.,]\d{1,2})?|[.,]\d{1,2})$/.test(value)) {
      return 'Introduce un peso válido (hasta 2 decimales, ej. 12,5).';
    }
    const num = Number(value.replace(',', '.'));
    if (!Number.isFinite(num) || num <= 0) return 'Introduce un peso mayor que cero.';
    if (num > 250) return 'Introduce un peso realista (máximo 250 kg).';
    return '';
  },
};

function readPatient() {
  const weight = optional('#new-patient-weight');
  return {
    nombre: $('#new-patient-name').value.trim(),
    especie: $('#new-patient-species').value,
    raza: optional('#new-patient-breed'),
    sexo: optional('#new-patient-sex'),
    fecha_nacimiento: optional('#new-patient-birth'),
    peso_kg: weight === null ? null : Number(weight.replace(',', '.')),
    alergias: optional('#new-patient-allergies'),
  };
}

const validateTutorName = (value) => {
  if (value.length < 2) return 'Introduce el nombre completo del tutor (al menos 2 caracteres).';
  return validName(value) ? '' : 'Usa solo letras, espacios, guiones o apóstrofes en el nombre.';
};
const validateTutorEmail = (value) =>
  validEmail(value) ? '' : 'Introduce un correo electrónico válido.';
const validatePhone = (value) =>
  value && !validPhone(value)
    ? 'El celular boliviano debe tener exactamente 8 dígitos e iniciar con 5, 6 o 7 (ej. 71234567).'
    : '';
/** Abre el formulario para dar de alta al paciente y a su tutor. */
export function openPatientRegistration(onSaved) {
  if (!['admin', 'veterinario'].includes(getUser()?.rol)) {
    toast('Solo el personal veterinario y los administradores pueden registrar pacientes.');
    return;
  }
  if (
    openDetail(
      'Nuevo paciente y tutor',
      'REGISTRO EN LA CLÍNICA',
      `
    <p class="help-text">Completa la ficha de la mascota y los datos de su tutor. Los campos con * son obligatorios.</p>
    <form id="patient-registration-form" class="form-grid">
      <fieldset class="registration-group full"><legend>1. Datos del paciente</legend><div class="form-grid">${patientFields()}</div></fieldset>
      <fieldset class="registration-group full"><legend>2. Nuevo tutor</legend><div class="form-grid">
        <label class="form-field full"><span>Nombre completo *</span><input id="new-tutor-name" name="tutor_nombre" data-api-field="tutor.nombre" maxlength="100" autocomplete="name" required></label>
        <label class="form-field full"><span>Correo electrónico *</span><input id="new-tutor-email" name="tutor_email" data-api-field="tutor.email" type="email" maxlength="100" autocomplete="email" aria-describedby="new-tutor-email-help" required><small class="help-text" id="new-tutor-email-help">Será el correo de acceso del tutor a la app móvil. Debe ser un correo sin registrar.</small></label>
        <label class="form-field"><span>Teléfono</span><input id="new-tutor-phone" name="tutor_telefono" data-api-field="tutor.telefono" type="tel" maxlength="30" autocomplete="tel"></label>
        <label class="form-field"><span>Dirección</span><input id="new-tutor-address" name="tutor_direccion" data-api-field="tutor.direccion" maxlength="255" autocomplete="street-address"></label>
        <label class="form-field"><span>Contraseña inicial *</span><input id="new-tutor-password" name="password" data-api-field="tutor.password" type="password" minlength="8" maxlength="128" autocomplete="new-password" aria-describedby="password-help" required><small class="help-text" id="password-help">Al menos 8 caracteres. Comunica al tutor sus datos de acceso.</small></label>
        <label class="form-field"><span>Confirmar contraseña *</span><input id="new-tutor-confirm" name="password_confirm" type="password" minlength="8" maxlength="128" autocomplete="new-password" required></label>
      </div></fieldset>
      <p class="help-text full">Al guardar se crearán el tutor y el paciente vinculados. Si el correo ya está registrado, el sistema solicitará revisarlo.</p>
      <div class="form-actions full"><button type="button" class="secondary-button" id="cancel-patient-registration">Cancelar</button><button class="primary-button" type="submit">Guardar paciente y tutor</button></div>
    </form>`,
    ) === false
  )
    return;
  $('#cancel-patient-registration').addEventListener('click', closeDetail);
  const form = $('#patient-registration-form');
  bindClinicalForm(
    form,
    {
      ...patientValidators,
      'new-tutor-name': validateTutorName,
      'new-tutor-email': validateTutorEmail,
      'new-tutor-phone': validatePhone,
      'new-tutor-password': (v) => {
        if ([...$('#new-tutor-password').value].length < 8)
          return 'La contraseña debe tener al menos 8 caracteres.';
        return v ? '' : 'La contraseña debe incluir algún carácter distinto de un espacio.';
      },
      'new-tutor-confirm': () =>
        $('#new-tutor-confirm').value !== $('#new-tutor-password').value ||
        !$('#new-tutor-confirm').value
          ? 'Las contraseñas deben coincidir.'
          : '',
    },
    async (done) => {
      const patient = await createPatientWithTutor({
        paciente: readPatient(),
        tutor: {
          nombre: $('#new-tutor-name').value.trim(),
          email: $('#new-tutor-email').value.trim().toLowerCase(),
          telefono: optional('#new-tutor-phone'),
          direccion: optional('#new-tutor-address'),
          password: $('#new-tutor-password').value,
        },
      });
      done();
      $('#new-tutor-password').value = '';
      $('#new-tutor-confirm').value = '';
      closeDetail();
      window.dispatchEvent(new Event('vaccinations:changed'));
      toast('Paciente y tutor registrados correctamente.');
      try {
        await onSaved?.(patient);
      } catch {
        toast('El paciente y el tutor se guardaron. Actualiza el directorio para consultar la ficha.');
      }
    },
  );
}

function openProfileForm({ title, markup, validators, submit, success, returnToProfile }) {
  const actions =
    '<div class="form-actions full"><button type="button" class="secondary-button" id="cancel-profile-form">Cancelar</button>' +
    '<button type="submit" class="primary-button">Guardar</button></div>';
  if (
    openDetail(
      title,
      'FICHA DEL PACIENTE',
      '<form id="profile-form" class="form-grid">' + markup + actions + '</form>',
    ) === false
  )
    return;
  $('#cancel-profile-form').addEventListener('click', () => returnToProfile());
  bindClinicalForm($('#profile-form'), validators, async (done) => {
    const saved = await submit();
    done();
    closeDetail();
    window.dispatchEvent(new Event('vaccinations:changed'));
    toast(success);
    try {
      await returnToProfile(saved);
    } catch {
      toast('El cambio se guardó. Actualiza el directorio para ver los datos.');
    }
  });
}

/** Abre la edición de los datos de la mascota. */
export function openPatientEditor(patient, returnToProfile) {
  openProfileForm({
    title: 'Editar paciente',
    markup: patientFields(patient),
    validators: patientValidators,
    submit: () => updatePatient(patient.id, readPatient()),
    success: 'Ficha del paciente actualizada.',
    returnToProfile,
  });
}

/** Abre la edición de los datos de contacto del tutor de la ficha. */
export function openTutorEditor(tutor, returnToProfile) {
  openProfileForm({
    title: 'Editar datos del tutor',
    markup: `
      <label class="form-field"><span>Nombre completo *</span><input id="edit-tutor-name" name="nombre" maxlength="100" autocomplete="name" required value="${esc(tutor.nombre)}"></label>
      <label class="form-field"><span>Correo electrónico *</span><input id="edit-tutor-email" name="email" type="email" maxlength="100" autocomplete="email" required aria-describedby="edit-tutor-email-help" value="${esc(tutor.email ?? '')}"><small id="edit-tutor-email-help" class="help-text">El tutor usará este correo para iniciar sesión con su contraseña actual.</small></label>
      <label class="form-field"><span>Teléfono</span><input id="edit-tutor-phone" name="telefono" type="tel" maxlength="30" autocomplete="tel" value="${esc(tutor.telefono ?? '')}"></label>
      <label class="form-field"><span>Dirección</span><input id="edit-tutor-address" name="direccion" maxlength="255" autocomplete="street-address" value="${esc(tutor.direccion ?? '')}"></label>`,
    validators: {
      'edit-tutor-name': validateTutorName,
      'edit-tutor-email': validateTutorEmail,
      'edit-tutor-phone': validatePhone,
    },
    submit: () =>
      updateTutorContact(tutor.id, {
        nombre: $('#edit-tutor-name').value.trim(),
        email: $('#edit-tutor-email').value.trim().toLowerCase(),
        telefono: optional('#edit-tutor-phone'),
        direccion: optional('#edit-tutor-address'),
      }),
    success: 'Datos del tutor actualizados.',
    returnToProfile,
  });
}

/** Abre el registro de otra mascota con el mismo tutor. */
export function openAnotherPatient(tutor, returnToProfile) {
  openProfileForm({
    title: 'Agregar otra mascota',
    markup: '<p class="help-text full">Tutor: ' + esc(tutor.nombre) + '</p>' + patientFields(),
    validators: patientValidators,
    submit: () => createPatient({ ...readPatient(), tutor_id: tutor.id }),
    success: 'Mascota registrada con el mismo tutor.',
    returnToProfile,
  });
}
