import { $, setDetailDirty, setDetailBusy } from '../utils.js';
import { errorMessage } from '../api/errors.js';

/** Inline validation and draft protection shared by clinical forms. */
export function bindClinicalForm(form, validators, onSubmit) {
  form.noValidate = true;
  const initial = JSON.stringify([...new FormData(form)]);
  const fields = [...form.querySelectorAll('input[id], select[id], textarea[id]')];
  const serverErrors = new Map();
  const summary = document.createElement('p');
  summary.className = 'form-error hidden';
  summary.setAttribute('role', 'alert');
  form.prepend(summary);

  function showMessage(input, message) {
    let error = $('#' + input.id + '-error', form);
    if (!error && message) {
      error = document.createElement('small');
      error.id = input.id + '-error';
      error.className = 'field-error';
      input.insertAdjacentElement('afterend', error);
      input.setAttribute(
        'aria-describedby',
        [input.getAttribute('aria-describedby'), error.id].filter(Boolean).join(' '),
      );
    }
    if (error) error.textContent = message;
    input.setAttribute('aria-invalid', String(Boolean(message)));
    return !message;
  }

  function nativeValidationMessage(input) {
    const v = input.validity;
    if (v.badInput) return 'Completa el campo con un valor válido.';
    if (v.valueMissing) return 'Completa este campo obligatorio.';
    if (input.required && input.type !== 'password' && input.type !== 'file' && !input.value.trim()) {
      return 'Este campo no puede contener solo espacios en blanco.';
    }
    if (v.typeMismatch) {
      if (input.type === 'email') return 'Ingresa un correo electrónico válido (ej. nombre@dominio.com).';
      return 'Revisa el formato de este campo.';
    }
    if (v.rangeUnderflow) {
      return input.type === 'date'
        ? 'La fecha seleccionada es anterior al mínimo permitido.'
        : `El valor mínimo permitido es ${input.min}.`;
    }
    if (v.rangeOverflow) {
      return input.type === 'date'
        ? 'La fecha seleccionada supera el máximo permitido.'
        : `El valor máximo permitido es ${input.max}.`;
    }
    if (v.tooLong) return `Máximo ${input.maxLength} caracteres permitidos.`;
    if (v.tooShort) return `Debe tener al menos ${input.minLength} caracteres.`;
    if (v.stepMismatch) return 'Ingresa un valor numérico válido.';
    if (v.patternMismatch) return 'El formato ingresado no es válido.';
    return '';
  }

  function validate(input) {
    const trimmed = input.type === 'password' ? input.value : input.value.trim();
    const custom = validators[input.id]?.(trimmed);
    const nativeMsg = nativeValidationMessage(input);
    const message = input.validity.badInput
      ? nativeMsg
      : custom || serverErrors.get(input) || nativeMsg;
    return showMessage(input, message);
  }

  function showSummary(message) {
    summary.textContent = message;
    summary.classList.toggle('hidden', !message);
  }

  function markChanged(event) {
    setDetailDirty(JSON.stringify([...new FormData(form)]) !== initial);
    const input = event.target;
    serverErrors.delete(input);
    if (input.getAttribute('aria-invalid') === 'true') validate(input);
    if (![...fields].some((field) => field.getAttribute('aria-invalid') === 'true')) showSummary('');
  }

  form.addEventListener('input', markChanged);
  form.addEventListener('change', markChanged);
  for (const field of fields) field.addEventListener('blur', () => validate(field));

  function fieldFor(path) {
    const direct = fields.find((input) => input.dataset.apiField === path || input.name === path);
    return (
      direct ??
      (path.startsWith('paciente.') ? fields.find((input) => input.name === path.slice(9)) : null)
    );
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('button[type="submit"]', form);
    if (!button || button.disabled || form.getAttribute('aria-busy') === 'true') return;

    if (!navigator.onLine) {
      showSummary('Sin conexión a internet. Reconecta antes de guardar; tus datos siguen aquí.');
      return;
    }

    if (!fields.map(validate).every(Boolean)) {
      showSummary('Revisa los campos señalados antes de guardar.');
      fields.find((input) => input.getAttribute('aria-invalid') === 'true')?.focus();
      return;
    }

    const label = button.textContent;
    const controls = [...form.querySelectorAll('input, select, textarea, button')].map((control) => [
      control,
      control.disabled,
    ]);
    controls.forEach(([control]) => {
      control.disabled = true;
    });
    form.setAttribute('aria-busy', 'true');
    button.textContent = 'Guardando…';
    showSummary('');
    setDetailBusy(true);
    let focus;
    try {
      await onSubmit(() => {
        setDetailDirty(false);
        setDetailBusy(false);
      });
    } catch (error) {
      const unmapped = [];
      for (const issue of error?.fields ?? []) {
        const input = fieldFor(issue.field);
        if (input) {
          serverErrors.set(input, issue.message);
          showMessage(input, issue.message);
          focus ??= input;
        } else {
          unmapped.push(issue.label + ': ' + issue.message);
        }
      }
      if (focus || unmapped.length) {
        showSummary(['Revisa los datos señalados antes de guardar.', ...unmapped].join(' '));
      } else {
        showSummary(
          'No se pudo guardar. ' +
            errorMessage(error, 'Tus datos siguen en el formulario. Intenta de nuevo.'),
        );
      }
    } finally {
      setDetailBusy(false);
      controls.forEach(([control, disabled]) => {
        if (control.isConnected) control.disabled = disabled;
      });
      form.setAttribute('aria-busy', 'false');
      if (button.isConnected) button.textContent = label;
      focus?.focus();
    }
  });
}