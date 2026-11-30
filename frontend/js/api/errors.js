/** Error del panel con un mensaje que puede mostrarse al usuario. */
export class PanelError extends Error {
  constructor(message, { status, fields = [], cause } = {}) {
    super(message, { cause });
    this.status = status;
    this.fields = fields;
  }
}

/** Selecciona el mensaje visible y usa el texto de respaldo si hace falta. */
export function errorMessage(error, fallback = 'Intenta de nuevo en unos momentos.') {
  if (error instanceof PanelError) return error.message;
  if (['OFFLINE', 'TIMEOUT', 'NETWORK_ERROR'].includes(error?.code) && error?.message) {
    return error.message;
  }
  return fallback;
}

const statusMessages = {
  400: 'Revisa los datos e inténtalo de nuevo.',
  403: 'Tu cuenta no tiene permisos para realizar esta acción.',
  404: 'El registro solicitado no está disponible. Actualiza la página.',
  405: 'Esta acción no está disponible.',
  409: 'El registro cambió o ya existe. Actualiza la información antes de volver a guardar.',
  413: 'El archivo es demasiado grande. Selecciona un archivo más pequeño.',
  415: 'El formato del archivo no se admite.',
  422: 'Revisa los datos que ingresaste.',
  429: 'Has realizado varios intentos. Espera unos minutos antes de reintentar.',
  500: 'Ocurrió un error interno en el servidor. Intenta nuevamente en unos segundos.',
  502: 'El servidor está reiniciando o despertando. Espera unos segundos e intenta de nuevo.',
  503: 'El servicio no está disponible por el momento. Intenta de nuevo en unos minutos.',
  504: 'El servidor tardó demasiado en responder. Intenta nuevamente.',
};

const fieldLabels = {
  nombre: 'Nombre',
  email: 'Correo electrónico',
  password: 'Contraseña',
  telefono: 'Teléfono',
  direccion: 'Dirección',
  especie: 'Especie',
  raza: 'Raza',
  sexo: 'Sexo',
  peso_kg: 'Peso',
  alergias: 'Alergias',
  fecha_nacimiento: 'Fecha de nacimiento',
  fecha_programada: 'Fecha programada',
  fecha_aplicada: 'Fecha de aplicación',
  paciente_id: 'Paciente',
  nombre_vacuna: 'Nombre de la vacuna',
  estado: 'Estado',
  lote: 'Lote',
  notas: 'Observaciones',
  notas_veterinario: 'Notas del veterinario',
  archivado: 'Estado del paciente',
};

function fieldMessage(issue, field) {
  switch (issue.type) {
    case 'missing':
      return 'Completa este campo.';
    case 'string_too_short':
      return Number.isInteger(issue.ctx?.min_length)
        ? 'Escribe al menos ' + issue.ctx.min_length + ' caracteres.'
        : 'Este texto es demasiado corto.';
    case 'string_too_long':
      return Number.isInteger(issue.ctx?.max_length)
        ? 'Utiliza hasta ' + issue.ctx.max_length + ' caracteres.'
        : 'Este texto es demasiado largo.';
    case 'date_from_datetime_parsing':
    case 'date_parsing':
    case 'date_type':
    case 'datetime_from_date_parsing':
    case 'datetime_parsing':
    case 'datetime_type':
      return 'Introduce una fecha válida.';
    case 'literal_error':
    case 'bool_type':
      return 'Selecciona una opción válida.';
    case 'greater_than':
      return field === 'peso_kg'
        ? 'Introduce un peso mayor que cero.'
        : 'Introduce un número dentro del rango permitido.';
    case 'float_type':
    case 'float_parsing':
    case 'finite_number':
      return 'Introduce un número válido.';
    case 'extra_forbidden':
      return 'Este dato no se puede modificar desde este formulario.';
    case 'value_error': {
      const text = String(issue.msg ?? '').replace(/^Value error,\s*/i, '');
      if (/^(Introduce|Usa|Completa|La|El|Este)\s/i.test(text)) return text;
      return 'Este dato no es válido.';
    }
    default:
      return 'Revisa este campo.';
  }
}

function apiFields(detail) {
  return detail
    .filter((issue) => issue != null && Array.isArray(issue.loc))
    .map((issue) => {
      const path = issue.loc.slice(1).filter((part) => typeof part === 'string');
      const name = path.at(-1) ?? '';
      const group = path[0] === 'tutor' && name === 'nombre' ? ' del tutor' : '';
      const label = (fieldLabels[name] ?? 'Dato del formulario') + group;
      return { field: path.join('.'), label, message: fieldMessage(issue, name) };
    });
}

/** Interpreta la respuesta de error y traduce las validaciones a mensajes del panel. */
export async function readApiError(response, { login = false } = {}) {
  const { status } = response;
  if (status === 401) {
    return new PanelError(
      login ? 'Correo o contraseña incorrectos.' : 'Tu sesión expiró. Vuelve a iniciar sesión.',
      { status },
    );
  }
  let detail;
  try {
    detail = (await response.json())?.detail;
  } catch {
    /* An HTML or empty response has no detail. */
  }

  if (status === 422 && Array.isArray(detail)) {
    const fields = apiFields(detail);
    return new PanelError(fields.length ? 'Revisa los datos señalados.' : statusMessages[422], {
      status,
      fields,
    });
  }
  if (status === 409 && typeof detail?.campo === 'string' && typeof detail?.mensaje === 'string') {
    const fields = [
      {
        field: detail.campo,
        label: fieldLabels[detail.campo] ?? 'Dato del formulario',
        message: detail.mensaje,
      },
    ];
    return new PanelError(detail.mensaje, { status, fields });
  }
  if ([400, 403, 404, 409, 413, 415, 422].includes(status) && typeof detail === 'string') {
    const text = detail.trim();
    if (
      /^(No tienes|No se encontró|Paciente|Tutor|Caso|Vacuna|Fotografía|Este|El|La|Selecciona|Revisa|Indica|Solo|Restaura|Reprograma|Adjunta|Una)\b/i.test(
        text,
      ) &&
      !/[\n<>]/.test(text) &&
      text.length < 240
    ) {
      return new PanelError(/[.!?]$/.test(text) ? text : text + '.', { status });
    }
  }
  return new PanelError(
    statusMessages[status] ?? 'Ocurrió un problema en el servidor. Intenta de nuevo en unos momentos.',
    { status },
  );
}
