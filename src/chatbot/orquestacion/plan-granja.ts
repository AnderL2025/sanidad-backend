import { normalizar } from '../conocimiento/texto';
import { fechaHora } from '../datos/fechas';
import { Borrador, nuevoBorrador } from './borrador';
import { algunoCoincide } from './comprension';
import { citar, citarDatos, limpiarTextoKb, SeccionKb } from './kb-consultas';
import { EntradaPlan, unirLista } from './plan-comun';
import { valorTxt } from './plan-sensores';

/**
 * Cómo funcionan los sensores de la granja (07_FUNCIONAMIENTO_SENSORES_GRANJA.md) y datos de la granja.
 * El texto técnico sale del archivo de conocimiento; lo que cambia (lotes con circuito, rangos configurados, última
 * lectura) sale de la BD en cada consulta, para no repetir datos que pueden quedar viejos.
 */

function seccion07(ent: EntradaPlan, bloque: string, etiqueta: string): SeccionKb | null {
  const b = normalizar(bloque);
  const e = normalizar(etiqueta);
  for (const f of ent.kb.fragmentos.filter((x) => x.archivo.startsWith('07_') && normalizar(x.bloque).includes(b))) {
    const s = f.secciones.find((x) => normalizar(x.etiqueta) === e);
    if (s) return { etiqueta: s.etiqueta, texto: s.texto, fragmento: f };
  }
  return null;
}

/** Texto de una sección del archivo 07 (limpio, en prosa) y la cita. */
function texto07(ent: EntradaPlan, b: Borrador, bloque: string, etiqueta: string, max = 4): string | null {
  const s = seccion07(ent, bloque, etiqueta);
  if (!s) return null;
  citar(b, [s]);
  const t = limpiarTextoKb(s.texto).replace(/\s*\n\s*/g, ' ').trim();
  return t.split(/(?<=[.!?])\s+/).slice(0, max).join(' ');
}

function nombreLote(ent: EntradaPlan, id: number) {
  const l = ent.lotes.find((x) => x.id === id);
  if (!l) return `el lote ${id}`;
  return `${/^lote\b/i.test(l.nombre) ? 'el ' : ''}${l.nombre} (${l.codigo})`;
}

/** Datos vivos de la BD: lotes con circuito, última lectura y rangos configurados. */
function datosVivos(ent: EntradaPlan) {
  const ss = ent.datos?.sensores ?? [];
  const lotes = [...new Set(ss.map((s) => s.loteId))];
  const ultima = ss.map((s) => s.ultima?.fecha).filter((x): x is string => !!x).sort().pop() ?? null;
  const ref = ss.find((s) => s.ultima?.fecha === ultima) ?? null;
  const rango = (tipo: string) => ss.find((s) => s.tipo === tipo && s.rangoConfigurado)?.rangoConfigurado ?? null;
  return { ss, lotes, ultima, ref, rango };
}

export function planFuncionamiento(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('sensores_funcionamiento', { lote: ent.lote });
  const t = ent.pregunta.normal;
  const v = datosVivos(ent);
  const add = (x: string | null) => x && b.partes.push(x);
  citarDatos(b, 'Sensores y circuitos registrados');

  const datosHoy = algunoCoincide(t, ['sincroniz*', 'datos de hoy', 'no hay datos', 'no hay lecturas', 'lecturas recientes', 'datos recientes', 'actualiza*', 'por que no hay', 'no llegan', 'lectura vieja', 'datos viejos']);
  const rangos = algunoCoincide(t, ['quien cambia', 'quien configura', 'quien pone', 'rango*', 'umbral*', 'alerta*', 'limite*']);
  const mide = algunoCoincide(t, ['que mide*', 'que miden', 'variables', 'luminosidad', 'que registra*', 'que sensores']);
  const internet = algunoCoincide(t, ['internet', 'sin senal', 'sin conexion', 'offline', 'conexion']);
  const circuito = algunoCoincide(t, ['circuito*', 'cada lote', 'su sensor', 'su propio', 'esp32', 'dispositivo*', 'estacion*', 'donde estan']);

  if (datosHoy) {
    add(texto07(ent, b, 'como llegan las lecturas', 'Sincronización', 2));
    add(texto07(ent, b, 'como llegan las lecturas', 'Qué significa que no haya datos recientes', 2));
    if (v.ultima && v.ref) {
      const dias = v.ref.ultima!.dias;
      b.partes.push(`La última lectura que llegó a la base es del ${fechaHora(v.ultima).replace(' ', ' a las ')}${dias > 0 ? `, hace ${dias === 1 ? '1 día' : `${dias} días`}` : ''}.`);
      b.hechos.push(`Última lectura en la base: ${fechaHora(v.ultima)} (hace ${dias} días).`);
    }
  }
  if (internet && !datosHoy) {
    add(texto07(ent, b, 'como llegan las lecturas', 'Sin Internet', 2));
    add(texto07(ent, b, 'como llegan las lecturas', 'Sincronización', 2));
  }
  if (mide) {
    add(texto07(ent, b, 'que mide cada circuito', 'Descripción', 2));
    add(texto07(ent, b, 'que mide cada circuito', 'Lo que no se mide', 2));
    b.partes.push('Que el sensor de humedad mida el suelo está pendiente de confirmar con el responsable del módulo de sensores.');
  }
  if (rangos) {
    add(texto07(ent, b, 'rangos y alertas', 'Descripción', 2));
    const tm = v.rango('TEMPERATURA');
    const hu = v.rango('HUMEDAD');
    const ph = v.rango('PH');
    const lista = [tm && `temperatura de ${valorTxt(tm.min)} a ${valorTxt(tm.max)} °C`, hu && `humedad del suelo de ${valorTxt(hu.min)} a ${valorTxt(hu.max)} %`, ph && `pH de ${valorTxt(ph.min)} a ${valorTxt(ph.max)}`].filter(Boolean) as string[];
    if (lista.length) {
      b.partes.push(`Hoy están configurados así: ${unirLista(lista)}. Todavía están pendientes de validar técnicamente.`);
      b.hechos.push(`Rangos configurados en la BD: ${lista.join('; ')}.`);
    }
  }
  if (circuito || (!datosHoy && !rangos && !mide && !internet)) {
    add(texto07(ent, b, 'que es el circuito', 'Descripción', 3));
    if (algunoCoincide(t, ['como funciona*', 'esp32', 'como llegan', 'de donde salen']) || !circuito) add(texto07(ent, b, 'como llegan las lecturas', 'Descripción', 2));
    if (v.lotes.length) {
      const sin = ent.lotes.filter((l) => l.estado === 'ACTIVO' && !v.lotes.includes(l.id)).length;
      b.partes.push(`Hoy tienen circuito ${unirLista(v.lotes.map((id) => nombreLote(ent, id)))}${sin ? `; los otros ${sin === 1 ? 'lote activo todavía no tiene' : `${sin} lotes activos todavía no tienen`}` : ''}.`);
    }
  }
  b.sinCierre = true;
  b.sugerencias = [datosHoy ? '¿Qué miden los sensores?' : '¿Por qué no hay datos de hoy?', ent.lote && v.lotes.includes(ent.lote.id) ? `Sensores ${ent.lote.nombre.match(/^lote/i) ? `del ${ent.lote.nombre}` : `de ${ent.lote.nombre}`}` : '¿Cómo están los sensores?'];
  return b;
}

/** "¿Cuántos lotes tiene la granja?", "¿quién es el responsable?": solo con la BD y la base de conocimientos. */
export function planGranja(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('granja', { lote: ent.lote });
  const t = ent.pregunta.normal;
  const activos = ent.lotes.filter((l) => l.estado === 'ACTIVO');
  const kbTexto = (patron: RegExp) => ent.kb.fragmentos.find((f) => patron.test(f.texto)) ?? null;
  const lider = kbTexto(/Ing\. Paúl González \(2026\), líder del proyecto de guanábana ULEAM-El Carmen/);
  const zona = kbTexto(/cantón El Carmen \(provincia de Manabí\)/);
  citarDatos(b, 'Lotes registrados');
  const quiereLider = algunoCoincide(t, ['responsable', 'lider', 'quien dirige', 'encargado', 'ingeniero']);
  const quiereLotes = algunoCoincide(t, ['lote*', 'cuantos', 'cuantas']);
  const quiereRoles = algunoCoincide(t, ['docente*', 'estudiante*', 'quien registra', 'quien planifica', 'roles', 'quien hace']);
  const general = !quiereLider && !quiereLotes && !quiereRoles;
  if (general) {
    b.partes.push(`Es la granja experimental ULEAM-El Carmen${zona ? ', en el cantón El Carmen (Manabí)' : ''}, donde se cultiva guanábana.`);
    if (zona) citar(b, [{ etiqueta: zona.secciones[0]?.etiqueta ?? zona.bloque, texto: '', fragmento: zona }]);
  }
  if (quiereLotes || general) {
    b.partes.push(`Tiene ${activos.length} lotes activos: ${unirLista(activos.map((l) => `${l.nombre} (${l.codigo})`))}.`);
    b.hechos.push(...ent.lotes.map((l) => `${l.nombre} | ${l.codigo} | ${l.estado}`));
    const v = datosVivos(ent);
    if (v.lotes.length) b.partes.push(`Tienen circuito de sensores ${unirLista(v.lotes.map((id) => nombreLote(ent, id)))}.`);
  }
  if (quiereLider || general) {
    if (lider) {
      b.partes.push('El líder del proyecto de guanábana es el Ing. Paúl González.');
      citar(b, [{ etiqueta: 'Fuentes', texto: '', fragmento: lider }]);
    }
  }
  if (quiereRoles || general) {
    b.partes.push('El docente planifica las labores en el ERP y cambia los rangos de los sensores; los estudiantes registran sus inspecciones y tratamientos en Sanidad y consultan la información.');
  }
  b.sinCierre = true;
  b.sugerencias = ['¿Qué plantas tengo enfermas?', '¿Cómo funcionan los sensores?'];
  return b;
}
