import { normalizar } from './texto';

/** Una sección con rótulo dentro de un bloque ("Síntomas", "Condiciones favorables"…). */
export interface Seccion {
  etiqueta: string;
  texto: string;
}

/** Unidad de recuperación. El texto es el original del archivo (no se resume ni se reescribe). */
export interface Fragmento {
  id: string;
  archivo: string;
  categoria: string; // ENFERMEDAD | PLAGA | PRODUCTO | PRACTICA | SENSOR | GLOSARIO | CULTIVO | REGLA | GENERAL
  bloque: string; // "ENFERMEDAD 01 — Alternariosis", "PRÁCTICA PREVENTIVA: Embolsado de frutos"…
  entidad: string | null; // "Alternariosis"
  nombreCientifico: string | null;
  secciones: Seccion[];
  palabrasClave: string[];
  texto: string;
}

export interface OpcionesDivisor {
  categoria: string;
  /** Tamaño mínimo (caracteres) antes de cerrar un fragmento; las secciones pequeñas se juntan. */
  minimo?: number;
  /** Tamaño máximo de una sección; si se pasa, se parte por párrafos. */
  maximo?: number;
}

const ETIQUETAS_NOMBRE = ['nombre comun', 'nombre comercial', 'nombre generico'];

/** Rótulo en mayúsculas ("ENFERMEDAD 01", "CARACTERÍSTICAS BOTÁNICAS", "RAÍZ"). */
function esMayusculas(l: string): boolean {
  const t = l.trim();
  if (t.length < 3 || t.length > 80) return false;
  if (!/[A-ZÁÉÍÓÚÑ]{2}/.test(t)) return false;
  return t === t.toUpperCase() && !/[a-záéíóúñ]/.test(t);
}

/** Rótulo de sección: línea corta, sin puntuación final, después de una línea en blanco. */
function esEtiqueta(l: string, anterior: string | undefined): boolean {
  const t = l.trim();
  if (!t || t.length > 60) return false;
  if (anterior !== undefined && anterior.trim() !== '') return false;
  if (/[.:;,]$/.test(t)) return false;
  if (!/^[A-ZÁÉÍÓÚÑ¿]/.test(t)) return false;
  return true;
}

function limpiarLineas(texto: string): string[] {
  return texto
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((l) => !/^\s*-{3,}\s*$/.test(l)) // separadores
    .filter((l) => !/^\s*[A-ZÁÉÍÓÚÑ]\s*$/.test(l)); // letras índice del glosario
}

function unir(lineas: string[]): string {
  return lineas.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

interface BloqueCrudo {
  titulo: string;
  secciones: Seccion[];
}

/** Formato markdown: bloques por "# ", secciones por "##"/"###". */
function bloquesMarkdown(lineas: string[]): BloqueCrudo[] {
  const bloques: BloqueCrudo[] = [];
  let bloque: BloqueCrudo | null = null;
  let seccion: { etiqueta: string; lineas: string[] } | null = null;
  let h2 = '';
  const cerrarSeccion = () => {
    if (bloque && seccion) {
      const texto = unir(seccion.lineas);
      if (texto || seccion.etiqueta) bloque.secciones.push({ etiqueta: seccion.etiqueta, texto });
    }
    seccion = null;
  };
  for (const l of lineas) {
    const m = /^(#{1,6})\s+(.*)$/.exec(l.trim());
    if (m && m[1].length === 1) {
      cerrarSeccion();
      bloque = { titulo: m[2].trim(), secciones: [] };
      bloques.push(bloque);
      h2 = '';
      seccion = { etiqueta: '', lineas: [] };
      continue;
    }
    if (!bloque) {
      bloque = { titulo: '', secciones: [] };
      bloques.push(bloque);
      seccion = { etiqueta: '', lineas: [] };
    }
    if (m) {
      cerrarSeccion();
      const titulo = m[2].trim();
      let etiqueta = titulo;
      if (m[1].length === 2) h2 = titulo;
      else if (h2) etiqueta = `${h2} › ${titulo}`;
      seccion = { etiqueta, lineas: [] };
      continue;
    }
    seccion!.lineas.push(l);
  }
  cerrarSeccion();
  return bloques.filter((b) => b.titulo || b.secciones.some((s) => s.texto));
}

/** Formato de texto con rótulos: bloques por líneas en MAYÚSCULAS, secciones por rótulos cortos. */
function bloquesTexto(lineas: string[]): BloqueCrudo[] {
  const bloques: BloqueCrudo[] = [];
  let padre = '';
  let bloque: BloqueCrudo | null = null;
  let seccion: { etiqueta: string; lineas: string[] } | null = null;
  const cerrarSeccion = () => {
    if (bloque && seccion) {
      const texto = unir(seccion.lineas);
      if (texto) bloque.secciones.push({ etiqueta: seccion.etiqueta, texto });
    }
    seccion = null;
  };
  for (let i = 0; i < lineas.length; i++) {
    const l = lineas[i];
    if (esMayusculas(l)) {
      cerrarSeccion();
      const titulo = l.trim();
      // Un rótulo en mayúsculas sin contenido propio es el padre del siguiente (CARACTERÍSTICAS BOTÁNICAS › RAÍZ).
      if (bloque && bloque.secciones.length === 0 && !/^(ENFERMEDAD|PLAGA|PRODUCTO)\s+\d+/.test(bloque.titulo)) {
        padre = bloque.titulo.split(' › ').pop()!;
        bloques.pop();
      } else if (/^(ENFERMEDAD|PLAGA|PRODUCTO)\s+\d+/.test(titulo)) {
        padre = '';
      }
      bloque = { titulo: padre ? `${padre} › ${titulo}` : titulo, secciones: [] };
      bloques.push(bloque);
      seccion = { etiqueta: '', lineas: [] };
      continue;
    }
    if (!bloque) {
      bloque = { titulo: '', secciones: [] };
      bloques.push(bloque);
      seccion = { etiqueta: '', lineas: [] };
    }
    if (esEtiqueta(l, i > 0 ? lineas[i - 1] : undefined)) {
      cerrarSeccion();
      seccion = { etiqueta: l.trim(), lineas: [] };
      continue;
    }
    seccion!.lineas.push(l);
  }
  cerrarSeccion();
  return bloques.filter((b) => b.secciones.length);
}

function partirLargo(s: Seccion, maximo: number): Seccion[] {
  if (s.texto.length <= maximo) return [s];
  const out: Seccion[] = [];
  let actual = '';
  for (const p of s.texto.split(/\n\s*\n/)) {
    if (actual && actual.length + p.length > maximo) {
      out.push({ etiqueta: s.etiqueta, texto: actual.trim() });
      actual = '';
    }
    actual += (actual ? '\n\n' : '') + p;
  }
  if (actual.trim()) out.push({ etiqueta: s.etiqueta, texto: actual.trim() });
  return out;
}

function valor(secciones: Seccion[], etiquetas: string[]): string | null {
  const s = secciones.find((x) => etiquetas.includes(normalizar(x.etiqueta)));
  const linea = s?.texto.split('\n').find((l) => l.trim());
  return linea ? linea.trim() : null;
}

/**
 * Divide un archivo en fragmentos por secciones, con metadatos (archivo, bloque, entidad, sección, palabras clave).
 * El texto de cada sección se conserva tal cual.
 */
export function dividir(archivo: string, contenido: string, op: OpcionesDivisor): Fragmento[] {
  const minimo = op.minimo ?? 250;
  const maximo = op.maximo ?? 1800;
  const lineas = limpiarLineas(contenido);
  const esMd = lineas.some((l) => /^#{1,6}\s/.test(l.trim()));
  const crudos = esMd ? bloquesMarkdown(lineas) : bloquesTexto(lineas);
  const out: Fragmento[] = [];
  let n = 0;

  for (const b of crudos) {
    let entidad: string | null = valor(b.secciones, ETIQUETAS_NOMBRE);
    const nombreCientifico = valor(b.secciones, ['nombre cientifico']);
    let titulo = b.titulo;
    if (entidad && /^(ENFERMEDAD|PLAGA|PRODUCTO)\s+\d+/.test(titulo)) titulo = `${titulo} — ${entidad}`;
    if (!entidad) {
      const m = /^[^:]+:\s*(.+)$/.exec(b.titulo); // "PRÁCTICA PREVENTIVA: Embolsado de frutos"
      entidad = m ? m[1].trim() : null;
    }
    const claves = b.secciones
      .filter((s) => normalizar(s.etiqueta).startsWith('palabras clave'))
      .flatMap((s) => s.texto.split(/[,\n]/))
      .map((x) => x.trim().replace(/\.$/, ''))
      .filter(Boolean);

    let grupo: Seccion[] = [];
    let largo = 0;
    const cerrar = () => {
      if (!grupo.length) return;
      const texto = grupo.map((s) => (s.etiqueta ? `${s.etiqueta}\n${s.texto}` : s.texto)).join('\n\n');
      out.push({
        id: `${archivo}#${++n}`,
        archivo,
        categoria: op.categoria,
        bloque: titulo,
        entidad,
        nombreCientifico,
        secciones: grupo,
        palabrasClave: claves,
        texto,
      });
      grupo = [];
      largo = 0;
    };
    for (const s of b.secciones.flatMap((x) => partirLargo(x, maximo))) {
      grupo.push(s);
      largo += s.etiqueta.length + s.texto.length;
      if (largo >= minimo) cerrar();
    }
    cerrar();
  }
  return out;
}
