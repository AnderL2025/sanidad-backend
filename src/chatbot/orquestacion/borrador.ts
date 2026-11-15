import { Fragmento } from '../conocimiento/divisor';
import { EntidadKb } from '../conocimiento/lexico';
import { LoteInfo } from '../datos/tipos';
import { Aspecto, Intencion } from './intencion';

export interface Fuente {
  tipo: 'conocimiento' | 'datos';
  titulo: string;
  archivo?: string;
  seccion?: string;
}

/**
 * Respuesta armada por el sistema antes de pasar por el modelo: datos ya calculados, fragmentos de la base de
 * conocimientos y un texto base en lenguaje neutro. El modelo "mock" lo devuelve tal cual; un modelo real lo redacta mejor.
 */
export interface Borrador {
  intencion: Intencion;
  aspecto: Aspecto | null;
  entidad: EntidadKb | null;
  lote: LoteInfo | null;
  /** Párrafos y listas del texto base. */
  partes: string[];
  /** Datos del sistema con números, uno por línea (material para el modelo y para validar). */
  hechos: string[];
  conocimiento: { fragmento: Fragmento; secciones: string[] }[];
  limitaciones: string[];
  advertencias: string[];
  cierre: string | null;
  /** Opciones numeradas o consultas sugeridas (se pueden enviar tal cual como nueva pregunta). */
  sugerencias: string[];
  /** true = las sugerencias son un menú numerado (respuesta esperada: un número). */
  menu: boolean;
  fuentes: Fuente[];
  datosUsados: Record<string, unknown>;
  /** Respuesta fija (saludo, fuera de dominio…): no se pasa por el modelo. */
  fija: boolean;
  /** Entidades de enfermedad o plaga que figuran como registradas (confirmadas) en el contexto. */
  registradas: string[];
  /** true = no hay un siguiente paso útil: la respuesta termina sin pregunta ni oferta (Fase 5, cierres). */
  sinCierre: boolean;
  /** Cualquier texto adicional con números permitidos (lecturas, rangos, etc.). */
  extraContexto: string[];
}

export function nuevoBorrador(intencion: Intencion, x: Partial<Borrador> = {}): Borrador {
  return {
    intencion, aspecto: null, entidad: null, lote: null, partes: [], hechos: [], conocimiento: [], limitaciones: [], advertencias: [],
    cierre: null, sugerencias: [], menu: false, fuentes: [], datosUsados: {}, fija: false, registradas: [], extraContexto: [], sinCierre: false, ...x,
  };
}

/** Texto base del borrador: partes + limitaciones + advertencias + menú + cierre. */
export function textoBase(b: Borrador): string {
  const out = [...b.partes];
  // Avisos de seguridad y datos faltantes como frases normales dentro del texto (sin rótulos técnicos).
  if (b.advertencias.length) out.push([...new Set(b.advertencias)].join(' '));
  if (b.limitaciones.length) out.push([...new Set(b.limitaciones)].join(' '));
  if (b.menu && b.sugerencias.length) out.push(b.sugerencias.map((s, i) => `${i + 1}. ${s}`).join('\n'));
  if (b.cierre) out.push(b.cierre);
  return out.filter((x) => x && x.trim()).join('\n\n');
}
