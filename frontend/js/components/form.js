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

  function validate(input) {
    const custom = validators[input.id]?.(input.value.trim());
    const native = input.validity;
    const message = native.badInput
      ? 'Completa el campo con un valor válido.'
      : custom ||
        serverErrors.get(input) ||
        (native.valueMissing ? 'Completa este campo.' : '') ||
        (native.typeMismatch ? 'Revisa el formato de este campo.' : '');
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
    if (button.disabled) return;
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
