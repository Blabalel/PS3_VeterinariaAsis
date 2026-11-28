const domainLabel = '[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?';
const emailPattern = new RegExp('^([^\\s@]+)@' + domainLabel + '(?:\\.' + domainLabel + ')+$');
const namePattern = /^\p{L}[\p{L}\p{M}]*(?:[ '’-]+\p{L}[\p{L}\p{M}]*)*$/u;

/** Comprueba la estructura admitida para correos en el panel. */
export function validEmail(value) {
  const parts = emailPattern.exec(value);
  return (
    value.length <= 100 &&
    parts !== null &&
    !parts[1].startsWith('.') &&
    !parts[1].endsWith('.') &&
    !parts[1].includes('..')
  );
}

/** Comprueba los caracteres admitidos en nombres de personas o mascotas. */
export function validName(value) {
  return namePattern.test(value);
}

/** Comprueba la estructura del teléfono cuando se proporciona. */
export function validPhone(value) {
  return /^\+?[0-9 ()-]+$/.test(value) && /^[0-9]{7,15}$/.test(value.replace(/\D/g, ''));
}
