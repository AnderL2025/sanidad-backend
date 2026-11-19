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

function seccion07(ent: EntradaPlan, bloque: string, etiqueta: string, archivo = '07_'): SeccionKb | null {
  const b = normalizar(bloque);
  const e = normalizar(etiqueta);
  for (const f of ent.kb.fragmentos.filter((x) => x.archivo.startsWith(archivo) && normalizar(x.bloque).includes(b))) {
    const s = f.secciones.find((x) => normalizar(x.etiqueta) === e);
    if (s) return { etiqueta: s.etiqueta, texto: s.texto, fragmento: f };
  }
  return null;
}

/** Texto de una sección del archivo 07 (limpio, en prosa) y la cita. */
function texto07(ent: EntradaPlan, b: Borrador, bloque: string, etiqueta: string, max = 4, archivo = '07_'): string | null {
  const s = seccion07(ent, bloque, etiqueta, archivo);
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

/** Una sección de 09_FUNCIONAMIENTO_SISTEMA.md, filtrada a las oraciones que interesan (o las primeras `max`). */
function texto09(ent: EntradaPlan, b: Borrador, bloque: string, etiqueta: string, max = 4, filtro?: RegExp): string | null {
  const s = seccion07(ent, bloque, etiqueta, '09_');
  if (!s) return null;
  citar(b, [s]);
  const oraciones = limpiarTextoKb(s.texto).replace(/\s*\n\s*/g, ' ').trim().split(/(?<=[.!?])\s+/);
  const elegidas = filtro ? oraciones.filter((o) => filtro.test(normalizar(o))) : oraciones;
  return (elegidas.length ? elegidas : oraciones).slice(0, max).join(' ');
}

const ESTADOS: [string, RegExp][] = [
  ['abierta', /^abierta/],
  ['en seguimiento', /^en seguimiento/],
  ['resuelta', /^resuelta/],
  ['anulada', /^anulada/],
];

/**
 * Datos de la granja y del sistema (`granja_info`, Fase 7 del consolidado): lotes y plantas por lote (BD), circuitos (BD),
 * líder del proyecto (base de conocimientos), roles, módulos, flujo detección → tratamiento → seguimiento, estados y cómo
 * registrar (09_FUNCIONAMIENTO_SISTEMA.md). Si un dato no existe, lo dice.
 */
export function planGranja(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('granja_info', { lote: ent.lote });
  const t = ent.pregunta.normal;
  const activos = ent.lotes.filter((l) => l.estado === 'ACTIVO');
  const kbTexto = (patron: RegExp) => ent.kb.fragmentos.find((f) => patron.test(f.texto)) ?? null;
  const lider = kbTexto(/Ing\. Paúl González \(2026\), líder del proyecto de guanábana ULEAM-El Carmen/);
  const zona = kbTexto(/cantón El Carmen \(provincia de Manabí\)/);
  const quiere = {
    plantas: algunoCoincide(t, ['cuantas plantas tiene', 'cuantas plantas hay', 'plantas tiene', 'numero de plantas', 'cantidad de plantas', 'plantas por lote']),
    estados:
      algunoCoincide(t, ['que significa', 'que quiere decir', 'estado de una afectacion', 'estados', 'diferencia', 'cuando esta', 'cuando queda', 'cuando pasa']) &&
      algunoCoincide(t, ['abierta', 'seguimiento', 'resuelta', 'anulada', 'estado*']),
    registrar: algunoCoincide(t, ['como registro', 'como se registra', 'como registrar', 'como hago para registrar', 'donde registro', 'registrar una deteccion', 'registrar una afectacion']),
    flujo: algunoCoincide(t, ['flujo', 'pasos', 'deteccion tratamiento', 'como funciona sanidad', 'que es una deteccion', 'que es un seguimiento', 'que es un tratamiento']),
    modulos: algunoCoincide(t, ['modulo*', 'erp', 'que hace sanidad', 'para que sirve la app', 'para que sirve sanidad', 'que es sanidad', 'login', 'inicio de sesion']),
    asigna: algunoCoincide(t, ['quien me asigna', 'quien asigna', 'quien planifica', 'quien crea las labores', 'quien crea las tareas', 'de donde salen las labores', 'quien programa']),
    roles: algunoCoincide(t, ['docente*', 'estudiante*', 'quien registra', 'roles', 'quien hace', 'que puedo hacer yo', 'administrador', 'quien valida', 'quien anula']),
    lider: algunoCoincide(t, ['responsable', 'lider', 'quien dirige', 'encargado del proyecto', 'ingeniero']),
    lotes: algunoCoincide(t, ['lote*', 'cuantos', 'cuantas']),
    validar: algunoCoincide(t, ['quien valida', 'quien anula', 'validar', 'anular']),
  };
  // «¿Cuántos tractores…?»: un conteo de algo que no es lote, planta ni circuito no está en los datos.
  const conteoAjeno = /\bcuant[oa]s\b/.test(t) && !/\b(lotes?|plantas?|circuitos?|sensor|sensores)\b/.test(t);
  // «¿Cuántas plantas tiene el lote 9?» con un lote que no existe: se dice, no se responde con todos.
  const loteDicho = /\blote (\d+)\b/.exec(t);
  const loteInexistente = !ent.lote && loteDicho && !ent.lotes.some((l) => l.estado === 'ACTIVO' && new RegExp(`\\b${loteDicho[1]}$`).test(normalizar(l.nombre)));
  if (loteInexistente) {
    b.partes.push(`No encuentro el lote ${loteDicho![1]} entre los lotes activos. Los lotes activos son ${unirLista(activos.map((l) => `${l.nombre} (${l.codigo})`))}.`);
    citarDatos(b, 'Lotes registrados');
    b.sinCierre = true;
    b.sugerencias = ['¿Cuántas plantas tiene el Lote 1?', '¿Qué lotes tengo?'];
    return b;
  }
  const especifico = quiere.plantas || quiere.estados || quiere.registrar || quiere.flujo || quiere.modulos || quiere.asigna || quiere.roles || quiere.lider;
  // La ficha general de la granja solo si preguntan por la granja; si no se reconoce el subtema, se dice qué sí sabe
  // en vez de volcar lotes y circuitos que no pidieron (Fase C.2 de la compuerta).
  const preguntaPorLaGranja = algunoCoincide(t, ['granja', 'finca', 'proyecto', 'donde queda', 'donde esta ubicad*', 'ubicad*', 'uleam']);
  const general = !especifico && !quiere.lotes && !conteoAjeno && preguntaPorLaGranja;
  if (general) {
    b.partes.push(`Es la granja experimental ULEAM-El Carmen${zona ? ', en el cantón El Carmen (Manabí)' : ''}, donde se cultiva guanábana.`);
    if (zona) citar(b, [{ etiqueta: zona.secciones[0]?.etiqueta ?? zona.bloque, texto: '', fragmento: zona }]);
  }
  if (quiere.plantas) {
    citarDatos(b, 'Lotes registrados');
    const objetivo = ent.lote ? [ent.lote] : activos;
    const conDato = objetivo.map((l) => ent.lotes.find((x) => x.id === l.id) ?? l).filter((l) => typeof l.plantas === 'number');
    if (!conDato.length) b.partes.push('No tengo el número de plantas por lote en los datos que puedo consultar.');
    else if (ent.lote) {
      const l = conDato[0];
      b.partes.push(`${nombreLote(ent, l.id).replace(/^el /, 'El ')} tiene ${l.plantas} ${l.plantas === 1 ? 'planta registrada' : 'plantas registradas'}.`);
    } else {
      const total = conDato.reduce((a, l) => a + (l.plantas ?? 0), 0);
      b.partes.push(`Hay ${total} plantas registradas en los ${conDato.length} lotes activos: ${unirLista(conDato.map((l) => `${l.nombre} (${l.codigo}) ${l.plantas ? `con ${l.plantas}` : 'sin plantas registradas'}`))}.`);
    }
    b.hechos.push(...conDato.map((l) => `${l.nombre} | ${l.codigo} | ${l.plantas} plantas`));
  }
  if (general || (quiere.lotes && !especifico && !conteoAjeno)) {
    citarDatos(b, 'Lotes registrados');
    b.partes.push(`La granja tiene ${activos.length} lotes activos: ${unirLista(activos.map((l) => `${l.nombre} (${l.codigo})`))}.`);
    b.hechos.push(...ent.lotes.map((l) => `${l.nombre} | ${l.codigo} | ${l.estado}`));
    const v = datosVivos(ent);
    if (v.lotes.length) b.partes.push(`Tienen circuito de sensores ${unirLista(v.lotes.map((id) => nombreLote(ent, id)))}.`);
  }
  if (quiere.estados) {
    const pedido = ESTADOS.filter(([n]) => t.includes(n));
    const filtro = pedido.length ? new RegExp(pedido.map(([, r]) => r.source).join('|')) : undefined;
    const x = texto09(ent, b, 'Qué significa cada estado', 'Descripción', pedido.length ? 2 : 5, filtro);
    if (x) b.partes.push(x);
  }
  if (quiere.registrar) {
    const x = texto09(ent, b, 'Cómo se registra un problema sanitario', 'En la app', 2);
    if (x) b.partes.push(x);
  } else if (quiere.flujo) {
    const x = texto09(ent, b, 'Cómo se registra un problema sanitario', 'Descripción', 5);
    if (x) b.partes.push(x);
  }
  if (quiere.modulos) {
    const x = texto09(ent, b, 'Módulos del sistema', 'Descripción', 5);
    if (x) b.partes.push(x);
  }
  if (quiere.asigna) {
    const x = texto09(ent, b, 'Quién hace qué', 'Descripción', 2, /planifica las labores|no crea labores/);
    if (x) b.partes.push(x);
  } else if (quiere.validar) {
    const p = texto09(ent, b, 'Quién hace qué', 'Pendiente de validación', 1);
    if (p) b.partes.push(p);
  } else if (quiere.roles || general) {
    const estudiante = /\b(yo|estudiante)\b/.test(t) && !/docente/.test(t);
    const docente = /docente/.test(t) && !/estudiante/.test(t);
    const filtro = estudiante ? /^el estudiante/ : docente ? /^el docente/ : undefined;
    const x = texto09(ent, b, 'Quién hace qué', 'Descripción', filtro ? 1 : 2, filtro);
    if (x) b.partes.push(x);
  }
  if ((quiere.lider || general) && lider) {
    b.partes.push('El líder del proyecto de guanábana es el Ing. Paúl González.');
    citar(b, [{ etiqueta: 'Fuentes', texto: '', fragmento: lider }]);
  }
  if (!b.partes.length) {
    b.partes.push('No tengo ese dato de la granja en lo que puedo consultar. Sí puedo decirte qué lotes hay, cuántas plantas tiene cada uno, quién hace qué y cómo se registra un problema.');
  }
  b.sinCierre = true;
  b.sugerencias =
    quiere.registrar || quiere.flujo
      ? ['¿Qué significa «en seguimiento»?', '¿Qué plantas tengo enfermas?']
      : quiere.plantas
        ? ['¿Qué plantas tengo enfermas?', '¿Qué lotes tengo?']
        : ['¿Cómo registro una detección?', '¿Qué plantas tengo enfermas?'];
  return b;
}
