import {
  BadRequestException,
  ValidationError,
  ValidationPipe,
} from '@nestjs/common';
import { Transform } from 'class-transformer';

/** Mayor entero de una columna `integer` de PostgreSQL: más grande daría error de la BD. */
export const ENTERO_MAX = 2_147_483_647;
/** Hacia atrás, un registro de campo puede tener como máximo este número de días (mismo límite que el calendario de la app). */
export const DIAS_ATRAS_MAX = 366;

const INVISIBLES = /[\u200B-\u200D\u2060\uFEFF\u00AD]/g;
// Caracteres de control salvo tabulador y saltos de línea.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** Quita invisibles y caracteres de control y recorta espacios. No toca tildes, ñ, emojis ni comillas. */
export function limpiarTexto(v: unknown): unknown {
  return typeof v === 'string'
    ? v.replace(INVISIBLES, '').replace(CONTROL, '').trim()
    : v;
}

/** Recorta el texto; si queda vacío pasa a `undefined` (campo opcional sin dato, no un texto vacío guardado). */
export const TextoOpcional = () =>
  Transform(({ value }) => {
    const t = limpiarTexto(value);
    return t === '' ? undefined : t;
  });

/** Recorta el texto; si queda vacío se deja '' para que la validación de largo lo rechace con su mensaje. */
export const TextoObligatorio = () =>
  Transform(({ value }) => limpiarTexto(value));

/** Nombres de los campos tal como los ve la persona (los mensajes deben decir qué se espera). */
const NOMBRES: Record<string, string> = {
  fecha: 'la fecha',
  observacion: 'la observación',
  id_cliente: 'el identificador del envío',
  uuid: 'el uuid del evento',
  tarea_id: 'la labor',
  planta_id: 'la planta',
  catalogo_id: 'la ficha del catálogo',
  severidad: 'la severidad',
  insumo_id: 'el insumo',
  dosis: 'la dosis',
  dosis_unidad: 'la unidad de la dosis',
  resultado: 'el resultado',
  estado: 'el estado',
  motivo: 'el motivo',
  mensaje: 'el mensaje',
  historial: 'el historial',
  lote_id: 'el lote',
  rol: 'el rol',
  texto: 'el texto',
  nombreComun: 'el nombre común',
  nombreCientifico: 'el nombre científico',
  codigo: 'el código',
  imagenUrl: 'la dirección de la imagen',
};
/** Nombre para la persona más el nombre técnico entre paréntesis (lo necesita quien integra la API). */
export const nombreCampo = (p: string) =>
  NOMBRES[p] ? `${NOMBRES[p]} (${p})` : `el campo «${p}»`;

/** Primera letra en mayúscula. */
const may = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Traduce lo que class-validator genera por defecto (en inglés) a un mensaje en español por campo. Los decoradores
 * con mensaje propio ya llegan en español y se respetan. Solo un mensaje por campo (stopAtFirstError) para no
 * mostrar dos que se contradigan (INC-05 / INC-06 del informe de pruebas).
 */
export function mensajeEnEspanol(
  campo: string,
  restriccion: string,
  original: string,
): string {
  if (!/ must | should | is not | has failed|must be/i.test(original))
    return original; // ya es propio
  const n = nombreCampo(campo);
  const num = original.match(/-?\d+(\.\d+)?/g) ?? [];
  switch (restriccion) {
    case 'whitelistValidation':
      return `${may(n)} no está permitido en esta petición`;
    case 'isNotEmpty':
    case 'isDefined':
      return `${may(n)} es obligatorio`;
    case 'isInt':
      return `${may(n)} debe ser un número entero`;
    case 'isNumber':
      return `${may(n)} debe ser un número`;
    case 'isPositive':
      return `${may(n)} debe ser mayor que 0`;
    case 'min':
      return `${may(n)} debe ser como mínimo ${num[0] ?? ''}`.trim();
    case 'max':
      return `${may(n)} debe ser como máximo ${num[0] ?? ''}`.trim();
    case 'isString':
      return `${may(n)} debe ser texto`;
    case 'isLength':
    case 'maxLength':
    case 'minLength':
      return `${may(n)} tiene un largo no válido`;
    case 'isIn':
      return `${may(n)} no es un valor permitido`;
    case 'isUuid':
      return `${may(n)} no tiene un formato válido`;
    case 'isIso8601':
    case 'isDateString':
      return `${may(n)} debe ser una fecha válida (formato ISO 8601)`;
    case 'isArray':
      return `${may(n)} debe ser una lista`;
    case 'arrayMaxSize':
      return `${may(n)} tiene demasiados elementos`;
    case 'nestedValidation':
      return `${may(n)} tiene un formato no válido`;
    case 'isUrl':
      return `${may(n)} debe ser una dirección http(s) válida`;
    default:
      return `${may(n)} no es válido`;
  }
}

function aplanar(errores: ValidationError[], prefijo = ''): string[] {
  const out: string[] = [];
  for (const e of errores) {
    const campo = e.property;
    if (e.constraints) {
      const [clave, texto] = Object.entries(e.constraints)[0];
      out.push(mensajeEnEspanol(campo, clave, texto));
    }
    if (e.children?.length) {
      const hijos = aplanar(e.children, `${prefijo}${campo}.`);
      // En listas anidadas basta un mensaje del campo padre.
      if (hijos.length) out.push(/^\d+$/.test(campo) ? hijos[0] : hijos[0]);
    }
  }
  return [...new Set(out)];
}

/** ValidationPipe global: solo campos declarados, conversión de tipos y mensajes en español (uno por campo). */
export function tuberiaValidacion() {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    stopAtFirstError: true,
    exceptionFactory: (errores) => new BadRequestException(aplanar(errores)),
  });
}

/**
 * Filtro numérico de la URL (?planta_id=…). Ausente o vacío = sin filtro; con letras, cero o negativo = 400.
 * Antes, «planta_id=abc» se ignoraba en silencio y devolvía todos los registros.
 */
export function enteroDeConsulta(
  valor: string | undefined,
  campo: string,
): number | undefined {
  if (valor === undefined || valor.trim() === '') return undefined;
  const t = valor.trim();
  if (!/^\d+$/.test(t) || Number(t) < 1 || Number(t) > ENTERO_MAX) {
    throw new BadRequestException(
      `${campo} debe ser un número entero mayor que 0`,
    );
  }
  return Number(t);
}

/** Lista de valores permitidos de la URL (?estado=A,B). Ausente = sin filtro; un valor desconocido = 400. */
export function valoresDeConsulta<T extends string>(
  valor: string | undefined,
  campo: string,
  permitidos: readonly T[],
): T[] | undefined {
  if (valor === undefined || valor.trim() === '') return undefined;
  const v = valor
    .toUpperCase()
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  const malos = v.filter((x) => !permitidos.includes(x as T));
  if (malos.length)
    throw new BadRequestException(`${campo} debe ser ${permitidos.join(', ')}`);
  return v as T[];
}
