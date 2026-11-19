import { VariableSensor } from '../conocimiento/base-conocimiento';
import { normalizar } from '../conocimiento/texto';
import { fechaCorta, fechaHora } from '../datos/fechas';
import { AnalisisSensor, clasificar, rangoDelSensor } from '../datos/sensores';
import { Borrador, nuevoBorrador } from './borrador';
import { algunoCoincide, valorConUnidad } from './comprension';
import { Intencion } from './intencion';
import { accionesDeAlerta, citar, citarDatos, seccionPorEtiqueta, SeccionKb } from './kb-consultas';
import { conArticulo, delLote, EntradaPlan, unirLista } from './plan-comun';

/**
 * Sensores: todo número sale de la BD (valor, unidad, fecha de la lectura, rango configurado por el docente).
 * La guía técnica solo aporta el rango ideal de la temperatura. Cada lote tiene su propio circuito; nunca se inventa
 * un "promedio general". Las lecturas llegan a la base central cuando alguien sincroniza la app de sensores.
 */

/** Valor con coma decimal (31,4) y sin ceros sobrantes. */
export function valorTxt(x: number | null | undefined, unidad = ''): string {
  if (x == null) return 'sin dato';
  const s = String(Math.round(x * 100) / 100).replace('.', ',');
  return unidad ? `${s} ${unidad}` : s;
}

function rangoTxt(r: { min: number; max: number }, unidad: string): string {
  return `${valorTxt(r.min)} a ${valorTxt(r.max)}${unidad ? ` ${unidad}` : ''}`;
}

function antiguedad(a: AnalisisSensor): string {
  const u = a.ultima!;
  if (u.dias === 0) return u.horas < 1 ? 'hace menos de una hora' : `hace ${u.horas} ${u.horas === 1 ? 'hora' : 'horas'}`;
  if (u.dias === 1) return 'ayer';
  return `hace ${u.dias} días`;
}

function articulo(a: AnalisisSensor): string {
  return /^ph/i.test(a.nombre) ? 'el' : 'la';
}

function nombreVar(a: AnalisisSensor): string {
  return /^ph/i.test(a.nombre) ? 'pH' : a.nombre.toLowerCase();
}

/** Línea completa por sensor, para el modelo y para validar (con todos los números y la fecha). */
export function lineaSensor(a: AnalisisSensor): string {
  const nombre = nombreVar(a);
  const conf = a.rangoConfigurado ? `; rango configurado en la granja de ${rangoTxt(a.rangoConfigurado, a.unidad)}` : '';
  if (a.sinDatos || !a.ultima) return `- ${nombre}: el sensor no registra lecturas${conf}.`;
  const ult = `última lectura ${valorTxt(a.ultima.valor, a.unidad)} el ${aLas(a.ultima.fecha)} (${antiguedad(a)})${a.vigente ? '' : ', lectura antigua'}`;
  const est = a.estadistica ? `; del ${fechaCorta(a.estadistica.desde)} al ${fechaCorta(a.estadistica.hasta)}: ${a.estadistica.n} lecturas, mínimo ${valorTxt(a.estadistica.min, a.unidad)}, máximo ${valorTxt(a.estadistica.max, a.unidad)}, promedio ${valorTxt(a.estadistica.promedio, a.unidad)}` : '';
  const tot = a.totalLecturas != null ? `; ${a.totalLecturas} lecturas en total${a.primeraLectura ? ` desde el ${fechaCorta(a.primeraLectura)}` : ''}` : '';
  const ideal = a.rangoReferencia ? `; ideal de la guía de ${rangoTxt(a.rangoReferencia, a.unidad)}` : '';
  return `- ${nombre}: ${ult}; ${a.motivo}${ideal}${conf}${est}${tot}.`;
}

/** Frase natural de una variable: "la temperatura era de 31,4 °C: está algo alta para lo ideal…". */
export function fraseSensor(a: AnalisisSensor, conFecha = true): string {
  const nombre = nombreVar(a);
  const art = articulo(a);
  const Art = art.charAt(0).toUpperCase() + art.slice(1);
  if (a.sinDatos || !a.ultima) return `${Art} sensor de ${nombre} no tiene lecturas.`;
  const verbo = a.vigente ? 'está en' : 'era de';
  const valor = a.unidad ? valorTxt(a.ultima.valor, a.unidad) : valorTxt(a.ultima.valor);
  const fecha = conFecha && !a.vigente ? ` (lectura del ${fechaCorta(a.ultima.fecha)}, ${antiguedad(a)})` : '';
  if (a.noInterpretar) return `${Art} ${nombre} ${verbo} ${valor}${fecha}; ${a.motivo}.`;
  const tend = a.vigente ? (a.tendencia === 'sube' ? ' Viene subiendo en los últimos días.' : a.tendencia === 'baja' ? ' Viene bajando en los últimos días.' : '') : '';
  return `${Art} ${nombre} ${verbo} ${valor}${fecha}: ${a.motivo}.${tend}`;
}

function nombreLote(ent: EntradaPlan, id: number): string {
  const l = ent.lotes.find((x) => x.id === id);
  if (!l) return `el lote ${id}`;
  return /^lote\b/i.test(l.nombre) ? `el ${l.nombre}` : l.nombre;
}

const may = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "26/10/2026 a las 06:00". */
const aLas = (f: string) => fechaHora(f).replace(' ', ' a las ');

/** Tipos de sensor que pide la pregunta (vacío = todos). */
export function variablesPedidas(texto: string): string[] {
  const out: string[] = [];
  if (algunoCoincide(texto, ['temperatura*', 'calor', 'frio', 'grados', 'caliente', 'calurosa*'])) out.push('TEMPERATURA');
  if (algunoCoincide(texto, ['humedad', 'humedo', 'humeda', 'mojad*', 'seco', 'seca'])) out.push('HUMEDAD');
  if (algunoCoincide(texto, ['ph', 'acidez'])) out.push('PH');
  if (algunoCoincide(texto, ['luminosidad', 'luz'])) out.push('LUMINOSIDAD');
  return out;
}

/** Variable que la pregunta nombra y que los sensores no miden ("humedad del aire", "viento"…). */
export function variableNoMedida(ent: EntradaPlan): string | null {
  const nm = ent.kb.rangos.no_medidas ?? {};
  const t = ent.pregunta.normal;
  return Object.entries(nm).find(([p]) => t.includes(normalizar(p)))?.[1] ?? null;
}

/** Explicación única de por qué una lectura es vieja (hechos del módulo de sensores, 07_FUNCIONAMIENTO_SENSORES_GRANJA.md). */
const SINCRONIZACION =
  'Es la última lectura registrada. Las lecturas llegan a la base central cuando alguien sincroniza la app de sensores; si no hay otras más recientes, puede ser que no se haya sincronizado, no necesariamente que el sensor esté dañado.';

function citarFuncionamiento(ent: EntradaPlan, b: Borrador) {
  const f = ent.kb.fragmentos.find((x) => x.archivo.startsWith('07_') && /sincroniz/i.test(x.texto));
  if (f) citar(b, [{ etiqueta: f.secciones[0]?.etiqueta ?? f.bloque, texto: '', fragmento: f }]);
}

function recomendacionAlerta(ent: EntradaPlan, b: Borrador, etiqueta: string): string | null {
  const s = seccionPorEtiqueta(ent.kb, etiqueta);
  if (!s) return null;
  citar(b, [s]);
  const acciones = accionesDeAlerta(s.texto);
  return acciones.length ? `Conviene ${unirLista(acciones)}.` : null;
}

/** "Si la humedad del suelo sigue alta…": recomendaciones de la práctica «Manejo del riego» (05_PRACTICAS_PREVENTIVAS.md). */
function recomendacionRiego(ent: EntradaPlan, b: Borrador): string | null {
  const e = ent.kb.entidades.find((x) => /manejo del riego/i.test(x.nombreCompleto));
  const f = e ? ent.kb.fragmentos.find((x) => x.archivo === e.archivo && x.bloque === e.bloque && x.secciones.some((s) => /recomendaciones/i.test(s.etiqueta))) : null;
  const s = f?.secciones.find((x) => /recomendaciones/i.test(x.etiqueta));
  if (!f || !s || !/encharcamiento/i.test(s.texto) || !/periodos lluviosos|períodos lluviosos/i.test(s.texto)) return null;
  citar(b, [{ etiqueta: s.etiqueta, texto: s.texto, fragmento: f } as SeccionKb]);
  return 'Si se mantiene así, conviene evitar el encharcamiento del suelo y disminuir el riego durante los períodos lluviosos.';
}

/** Párrafo de un lote: fecha de la lectura una sola vez y una frase por variable. */
function parrafoLote(ent: EntradaPlan, id: number, ss: AnalisisSensor[]): string {
  const con = ss.filter((s) => s.ultima);
  const fechas = [...new Set(con.map((s) => s.ultima!.fecha))];
  const lote = nombreLote(ent, id);
  if (!con.length) return `${may(lote)} tiene circuito de sensores, pero todavía no tiene lecturas.`;
  const una = fechas.length === 1;
  const ref = con[0];
  const intro = una
    ? ref.vigente
      ? `En ${lote}, la última lectura es del ${aLas(ref.ultima!.fecha)} (${antiguedad(ref)}).`
      : `En ${lote}, la última lectura que tengo es del ${aLas(ref.ultima!.fecha)}, ${antiguedad(ref)}.`
    : `En ${lote}:`;
  return `${intro} ${ss.map((s) => may(fraseSensor(s, !una))).join(' ')}`;
}

/** Varios lotes: una frase de valores por lote y la interpretación agrupada por variable (sin promedios inventados). */
function resumenVariosLotes(ent: EntradaPlan, porLote: Map<number, AnalisisSensor[]>): string[] {
  const todos = [...porLote.values()].flat().filter((s) => s.ultima);
  const fechas = [...new Set(todos.map((s) => s.ultima!.fecha))];
  const out: string[] = [];
  const n = porLote.size;
  if (fechas.length === 1 && todos.length) {
    const r = todos[0];
    out.push(`${n === 2 ? 'Los dos circuitos tienen' : `Los ${n} circuitos tienen`} su última lectura el ${aLas(r.ultima!.fecha)}${r.vigente ? ` (${antiguedad(r)})` : `, ${antiguedad(r)}`}.`);
  }
  for (const [id, ss] of porLote) {
    const con = ss.filter((s) => s.ultima);
    const verbo = con[0]?.vigente ? 'está en' : 'era de';
    const val = con.map((s, i) => `${articulo(s)} ${nombreVar(s)}${i === 0 ? ` ${verbo}` : ''} ${s.unidad ? valorTxt(s.ultima!.valor, s.unidad) : valorTxt(s.ultima!.valor)}`);
    const fecha = fechas.length > 1 && con[0] ? ` (lectura del ${fechaCorta(con[0].ultima!.fecha)})` : '';
    out.push(val.length ? `En ${nombreLote(ent, id)}${fecha}, ${unirLista(val)}.` : `${may(nombreLote(ent, id))} no tiene lecturas.`);
  }
  // Interpretación por variable: si todos los lotes dicen lo mismo, una sola frase.
  const tipos = [...new Set(todos.map((s) => s.tipo))];
  for (const t of tipos) {
    const del = todos.filter((s) => s.tipo === t);
    const motivos = [...new Set(del.map((s) => s.motivo))];
    const s0 = del[0];
    if (s0.noInterpretar) {
      out.push(`${may(articulo(s0))} ${nombreVar(s0)} ${s0.motivo}.`);
    } else if (motivos.length === 1) {
      out.push(`${del.length === 2 ? 'En los dos lotes' : 'En todos'}, ${articulo(s0)} ${nombreVar(s0)} ${s0.motivo}.`);
    } else {
      out.push(...del.map((s) => `En ${nombreLote(ent, s.loteId)}, ${articulo(s)} ${nombreVar(s)} ${s.motivo}.`));
    }
  }
  return out;
}

export interface OpcionesSensores {
  tipos?: string[];
  estadisticas?: boolean;
  conteo?: boolean;
  comparar?: boolean;
}

/** Texto de sensores reutilizable (estado del lote, riesgo y sensores). Agrega hechos y devuelve las partes. */
export function describirSensores(ent: EntradaPlan, b: Borrador, ss: AnalisisSensor[], op: OpcionesSensores = {}): string[] {
  const out: string[] = [];
  const lista = op.tipos?.length ? ss.filter((s) => op.tipos!.includes(s.tipo)) : ss;
  if (!lista.length) return out;
  const porLote = new Map<number, AnalisisSensor[]>();
  for (const s of lista) porLote.set(s.loteId, [...(porLote.get(s.loteId) ?? []), s]);
  if (porLote.size === 1) {
    const [[id, del]] = [...porLote];
    out.push(parrafoLote(ent, id, del));
  } else out.push(resumenVariosLotes(ent, porLote).join(' '));
  if (op.comparar && porLote.size > 1) {
    for (const t of [...new Set(lista.map((s) => s.tipo))]) {
      const del = lista.filter((s) => s.tipo === t && s.ultima);
      if (del.length < 2 || del[0].noInterpretar) continue;
      const orden = [...del].sort((a, c) => c.ultima!.valor - a.ultima!.valor);
      const dif = Math.round((orden[0].ultima!.valor - orden[orden.length - 1].ultima!.valor) * 10) / 10;
      out.push(
        dif === 0
          ? `En ${nombreVar(orden[0]) === 'pH' ? 'el' : 'la'} ${nombreVar(orden[0])} marcaban lo mismo.`
          : `${may(nombreLote(ent, orden[0].loteId))} marcaba más ${nombreVar(orden[0])} (${valorTxt(orden[0].ultima!.valor, orden[0].unidad)}) que ${nombreLote(ent, orden[orden.length - 1].loteId)} (${valorTxt(orden[orden.length - 1].ultima!.valor, orden[0].unidad)}); la diferencia es de ${valorTxt(dif, orden[0].unidad)}.`,
      );
    }
  }
  if (op.estadisticas) {
    for (const s of lista.filter((x) => x.estadistica)) {
      const e = s.estadistica!;
      out.push(
        `En ${nombreLote(ent, s.loteId)}, entre el ${fechaCorta(e.desde)} y el ${fechaCorta(e.hasta)} hubo ${e.n} lecturas de ${nombreVar(s)}: la mínima fue ${valorTxt(e.min, s.unidad)}, la máxima ${valorTxt(e.max, s.unidad)} y el promedio ${valorTxt(e.promedio, s.unidad)}.`,
      );
    }
  }
  if (op.conteo) {
    for (const s of lista) {
      out.push(
        s.totalLecturas
          ? `El sensor de ${nombreVar(s)} de ${nombreLote(ent, s.loteId)} tiene ${s.totalLecturas} lecturas guardadas, del ${fechaCorta(s.primeraLectura ?? s.ultima!.fecha)} al ${fechaCorta(s.ultima!.fecha)}.`
          : `El sensor de ${nombreVar(s)} de ${nombreLote(ent, s.loteId)} no tiene lecturas guardadas.`,
      );
    }
  }
  b.hechos.push(...lista.map((s) => `${nombreLote(ent, s.loteId)} ${lineaSensor(s)}`));
  b.extraContexto.push(...lista.map((s) => JSON.stringify({ lote: s.loteId, tipo: s.tipo, ultima: s.ultima, rango: s.rangoConfigurado, estadistica: s.estadistica, total: s.totalLecturas })));
  for (const id of porLote.keys()) citarDatos(b, `Sensores de ${nombreLote(ent, id)}`);
  if (lista.some((s) => s.ultima && !s.vigente)) {
    out.push(SINCRONIZACION);
    citarFuncionamiento(ent, b);
  }
  return out;
}

function lotesSinCircuito(ent: EntradaPlan, ss: AnalisisSensor[]): string[] {
  const con = new Set(ss.map((s) => s.loteId));
  return ent.lotes.filter((l) => l.estado === 'ACTIVO' && !con.has(l.id)).map((l) => (/^lote\b/i.test(l.nombre) ? `el ${l.nombre}` : l.nombre));
}

function sugerenciasSensores(ent: EntradaPlan, tipos: string[], viejas: boolean): string[] {
  const lote = ent.lote ? ` ${/^lote\b/i.test(ent.lote.nombre) ? `del ${ent.lote.nombre}` : `de ${ent.lote.nombre}`}` : '';
  const out: string[] = [];
  if (tipos.length && !tipos.includes('TEMPERATURA')) out.push(`Temperatura${lote}`);
  if (tipos.length && !tipos.includes('HUMEDAD')) out.push(`Humedad del suelo${lote}`);
  if (!tipos.length) out.push('¿Qué miden los sensores?');
  if (viejas) out.push('¿Por qué no hay datos de hoy?');
  return out.slice(0, 2);
}

function valorEscrito(ent: EntradaPlan, b: Borrador, v: { valor: number; unidad: string }) {
  const tipo = v.unidad === '%' ? 'HUMEDAD' : v.unidad === 'pH' ? 'PH' : 'TEMPERATURA';
  const r: VariableSensor | undefined = ent.kb.rangos.variables[tipo];
  b.extraContexto.push(String(v.valor));
  const sensor = (ent.datos?.sensores ?? []).find((s) => s.tipo === tipo && (!ent.lote || s.loteId === ent.lote.id));
  const conf = sensor?.rangoConfigurado ?? rangoDelSensor(sensor?.umbralSensor);
  const unidad = r?.unidad ?? '';
  const nombre = r?.nombre ?? 'esa variable';
  if (!r || r.no_interpretar) {
    // pH: dentro o fuera del rango configurado y que la guía no trae un rango validado (sin decir las dos cosas a la vez).
    if (conf) {
      const pos = v.valor < conf.min ? 'por debajo del' : v.valor > conf.max ? 'por encima del' : 'dentro del';
      b.partes.push(`Un pH de ${valorTxt(v.valor)} está ${pos} rango configurado en la granja (de ${valorTxt(conf.min)} a ${valorTxt(conf.max)}), pero la guía no trae un rango validado para el ${nombre}, así que no puedo decir si es un problema; lo mejor es consultarlo con el técnico responsable.`);
    } else b.partes.push(`La guía no trae un rango validado para el ${nombre}, así que no puedo decir si ${valorTxt(v.valor)} es un problema. Lo mejor es consultarlo con el técnico responsable.`);
    return;
  }
  const c = clasificar(r, v.valor, [{ dia: 'x', promedio: v.valor, min: v.valor, max: v.valor, n: 1 }], conf);
  if (!c) {
    b.partes.push(`Para la ${nombre} todavía no hay un rango validado, así que no puedo decir si ${valorTxt(v.valor, unidad)} es un problema.`);
    return;
  }
  const intro = tipo === 'HUMEDAD' ? `Si hablas de la humedad del suelo, que es la que miden los sensores, ${valorTxt(v.valor, unidad)}` : `Una temperatura de ${valorTxt(v.valor, unidad)}`;
  b.partes.push(`${intro} ${c.motivo}.`);
  if (tipo === 'HUMEDAD') {
    b.partes.push('La guía todavía no tiene un rango validado para la humedad del suelo; el rango configurado lo decide el docente.');
    if (c.posicionConfigurado === 'alta') {
      const rec = recomendacionRiego(ent, b);
      if (rec) b.partes.push(rec);
    }
  } else if (c.posicionConfigurado && c.posicionConfigurado !== 'dentro') {
    const rec = recomendacionAlerta(ent, b, 'alerta 2');
    if (rec) b.partes.push(rec);
  }
  b.partes.push('Un solo valor no confirma ninguna enfermedad.');
  const frag = ent.kb.fragmentos.find((f) => f.archivo === ent.kb.rangos.fuente);
  if (frag) citar(b, [{ etiqueta: 'Variables utilizadas', texto: '', fragmento: frag }]);
}

function rangos(ent: EntradaPlan, b: Borrador, tipos: string[]) {
  const ss = ent.datos?.sensores ?? [];
  const conf = (t: string) => ss.find((s) => s.tipo === t && s.rangoConfigurado)?.rangoConfigurado ?? null;
  const v = ent.kb.rangos.variables;
  const quiere = (t: string) => !tipos.length || tipos.includes(t);
  const frases: string[] = [];
  if (quiere('TEMPERATURA') && v.TEMPERATURA?.rango_recomendado) {
    const r = v.TEMPERATURA.rango_recomendado;
    const c = conf('TEMPERATURA');
    frases.push(
      `Para la temperatura, lo ideal es de ${valorTxt(r.min)} a ${valorTxt(r.max)} °C.` +
        (c ? ` En la granja, el sensor tiene configurado de ${rangoTxt(c, '°C')}: es el rango que el docente usa para las alertas, más amplio que el ideal.` : ''),
    );
  }
  if (quiere('HUMEDAD')) {
    const c = conf('HUMEDAD');
    frases.push(`Para la humedad del suelo la guía todavía no tiene un rango validado${c ? `; el configurado en la granja es de ${rangoTxt(c, '%')}` : ''}.`);
  }
  if (quiere('PH')) {
    const c = conf('PH');
    frases.push(`Para el pH tampoco hay un rango validado${c ? `; el módulo tiene configurado de ${rangoTxt(c, '')}, pendiente de validar` : ''}.`);
  }
  b.partes.push(frases.join(' '));
  b.partes.push('Los rangos configurados los cambia el docente; los estudiantes solo los consultan.');
  for (const f of ent.kb.fragmentos.filter((x) => x.archivo === ent.kb.rangos.fuente && x.entidad)) citar(b, [{ etiqueta: 'Rangos', texto: '', fragmento: f } as SeccionKb]);
}

export function planSensores(ent: EntradaPlan, intencion: Intencion = 'sensores'): Borrador {
  const b = nuevoBorrador(intencion, { lote: ent.lote });
  const txt = ent.pregunta.normal;
  const tipos = variablesPedidas(txt);
  const todos = ent.datos?.sensores ?? [];

  // Lo que no se mide (humedad del aire, viento…): se aclara y, si es humedad, se ofrece la del suelo.
  const noMedida = variableNoMedida(ent);
  if (noMedida) {
    b.partes.push(`Los sensores de la granja no miden la ${noMedida}. Cada circuito mide la temperatura, la humedad del suelo y el pH.`);
    if (!/humedad/.test(noMedida) || !todos.length) {
      b.cierre = null;
      b.sugerencias = sugerenciasSensores(ent, [], false);
      return b;
    }
    tipos.splice(0, tipos.length, 'HUMEDAD');
    b.partes[b.partes.length - 1] += ' Lo que sí se mide es la humedad del suelo.';
  }
  if (tipos.length === 1 && tipos[0] === 'LUMINOSIDAD') {
    b.partes.push('La luminosidad ya no se trabaja: el circuito está fijo en el lote y ese sensor solo mediría bien junto al árbol, donde mediría el árbol y no el terreno. Por eso no la interpreto.');
    citarFuncionamiento(ent, b);
    b.sugerencias = sugerenciasSensores(ent, [], false);
    return b;
  }

  const v = valorConUnidad(ent.pregunta.original);
  if (v) {
    valorEscrito(ent, b, v);
    // «El pH marca 5.5»: se compara con lo último que registró ese sensor en cada lote con circuito (falla 4).
    const tipoV = v.unidad === '%' ? 'HUMEDAD' : v.unidad === 'pH' ? 'PH' : 'TEMPERATURA';
    if (!tipos.length) tipos.push(tipoV);
    // «¿Qué pasa si marca 100 %?» es hipotética: se interpreta el valor, sin agregar las lecturas reales (Fase C.2).
    const hipotetica = /\b(que pasa si|y si|que pasaria si|cuando marca|cuando llega|si llega|si sube|si baja)\b/.test(ent.pregunta.normal);
    const reales = hipotetica ? [] : todos.filter((s) => s.tipo === tipoV && s.ultima && (!ent.lote || s.loteId === ent.lote.id));
    for (const s of reales) {
      const valor = s.unidad ? valorTxt(s.ultima!.valor, s.unidad) : valorTxt(s.ultima!.valor);
      const igual = Math.abs(s.ultima!.valor - v.valor) < 0.005;
      b.partes.push(`Lo último que registró el sensor de ${nombreVar(s)} ${/^el /.test(nombreLote(ent, s.loteId)) ? `del ${nombreLote(ent, s.loteId).slice(3)}` : `de ${nombreLote(ent, s.loteId)}`} fue ${valor} el ${aLas(s.ultima!.fecha)} (${antiguedad(s)})${igual ? ', igual al valor que dices' : `, no ${s.unidad ? valorTxt(v.valor, s.unidad) : valorTxt(v.valor)}`}.`);
      b.hechos.push(`${nombreLote(ent, s.loteId)} ${lineaSensor(s)}`);
    }
    if (reales.length) {
      b.datosUsados.comparoLectura = true;
      if (reales.some((s) => !s.vigente)) b.partes.push(SINCRONIZACION);
    }
  }
  const pideRangos = !v && algunoCoincide(txt, ['ideal', 'recomendad*', 'rango*', 'optim*', 'normal', 'limite*']);
  if (pideRangos) rangos(ent, b, tipos);

  // Lecturas (salvo que el usuario haya escrito un valor o pedido los rangos sin nombrar un lote).
  const mostrar = !((v || pideRangos) && !ent.lote) && !b.datosUsados.comparoLectura;
  let viejas = false;
  if (ent.datos?.sensores && mostrar) {
    if (!todos.length) {
      const con = (ent.datos.lotesConSensores ?? []).map((id) => nombreLote(ent, id));
      b.partes.push(
        ent.lote
          ? `${may(nombreLote(ent, ent.lote.id))} no tiene un circuito de sensores registrado, así que no hay mediciones de ese lote.${con.length ? ` Tienen circuito ${unirLista(con)}.` : ''}`
          : 'No hay circuitos de sensores registrados, así que no hay mediciones.',
      );
    } else {
      const op: OpcionesSensores = {
        tipos,
        estadisticas: algunoCoincide(txt, ['promedio', 'maxim*', 'minim*', 'semana', 'ultimos dias', 'ultimos 7', 'media']),
        conteo: algunoCoincide(txt, ['cuantas lecturas', 'cuantos datos', 'cuantos registros', 'cantidad de lecturas', 'numero de lecturas']),
        comparar: algunoCoincide(txt, ['compar*', 'cual lote', 'que lote', 'mas caliente', 'mas calor', 'mas humed*', 'diferencia', 'entre lotes', 'otro lote']),
      };
      b.partes.push(...describirSensores(ent, b, todos, op));
      viejas = todos.some((s) => s.ultima && !s.vigente);
      if (!ent.lote) {
        const sin = lotesSinCircuito(ent, todos);
        if (sin.length) {
          const frase = `${may(unirLista(sin))} no ${sin.length === 1 ? 'tiene' : 'tienen'} circuito de sensores registrado.`;
          // Va justo después de los datos y no se recorta.
          b.partes.splice(1, 0, frase);
          b.datosUsados.protegidas = [...((b.datosUsados.protegidas as string[]) ?? []), frase];
        }
      }
      interpretar(ent, b, todos.filter((s) => !tipos.length || tipos.includes(s.tipo)));
    }
  }
  b.limitaciones.push(...(ent.datos?.avisos ?? []).filter((a) => !b.limitaciones.includes(a) && !/circuito/.test(a)));
  // "¿Qué riego necesitan?": solo lo que dice la práctica «Manejo del riego» de la base (nada de aspersión ni sombra).
  if (algunoCoincide(txt, ['riego', 'regar', 'riego*', 'riega*', 'agua'])) {
    const e = ent.kb.entidades.find((x) => /manejo del riego/i.test(x.nombreCompleto));
    const f = e ? ent.kb.fragmentos.find((x) => x.archivo === e.archivo && x.bloque === e.bloque && x.secciones.some((s) => /recomendaciones/i.test(s.etiqueta))) : null;
    const s = f?.secciones.find((x) => /recomendaciones/i.test(x.etiqueta));
    if (f && s) {
      const items = s.texto.split('\n').map((l) => l.replace(/^\s*[-•]\s*/, '').replace(/\.$/, '').trim()).filter(Boolean).map((l) => l.charAt(0).toLowerCase() + l.slice(1));
      b.partes.unshift(`Sobre el riego no hay una cantidad fija para la granja. Lo recomendado es ${unirLista(items.slice(0, 4))}.`);
      b.datosUsados.protegidas = [b.partes[0]];
      citar(b, [{ etiqueta: s.etiqueta, texto: s.texto, fragmento: f } as SeccionKb]);
    }
  }
  // "¿Entonces mis plantas tienen antracnosis?": las lecturas nunca confirman una enfermedad (9_REGLAS_SENSORES.md, regla 10).
  const e = ent.entidad;
  if (e && (e.tipo === 'ENFERMEDAD' || e.tipo === 'PLAGA')) {
    const reg = (ent.datos?.resumen?.activas ?? []).filter((a) => normalizar(a.nombre) === normalizar(e.nombre));
    b.partes.unshift(
      `Las lecturas de los sensores no confirman ${conArticulo(e.nombre)} ni ninguna otra ${e.tipo === 'PLAGA' ? 'plaga' : 'enfermedad'}; para saberlo hay que revisar las plantas.` +
        (reg.length ? ` Eso sí, en ${nombreLote(ent, ent.lote!.id)} ya hay ${reg.length === 1 ? 'una afectación' : `${reg.length} afectaciones`} de ${conArticulo(e.nombre)} registrada${reg.length === 1 ? '' : 's'} por inspección.` : ''),
    );
    if (reg.length) b.registradas.push(e.nombre);
  }
  // Con lecturas viejas o sin circuito no hay un siguiente paso útil sobre "estas condiciones": se cierra sin pregunta.
  b.sinCierre = viejas || !todos.length || !!v || pideRangos || !!noMedida;
  b.cierre = b.sinCierre ? null : (ent.textos.cierres[intencion] ?? null);
  b.sugerencias = !todos.length && ent.lote
    ? (ent.datos?.lotesConSensores ?? []).slice(0, 2).map((id) => `${tipos.includes('HUMEDAD') ? 'Humedad del suelo' : 'Temperatura'} ${delLote(ent.lotes.find((l) => l.id === id)?.nombre ?? '')}`)
    : sugerenciasSensores(ent, tipos, viejas);
  return b;
}

/** Alertas con lecturas recientes y relación con los registros (9_REGLAS_SENSORES.md, reglas 4, 10 y 15). */
function interpretar(ent: EntradaPlan, b: Borrador, ss: AnalisisSensor[]) {
  const recientes = ss.filter((s) => s.vigente);
  const tempFuera = recientes.filter((s) => s.tipo === 'TEMPERATURA' && s.posicionConfigurado && s.posicionConfigurado !== 'dentro');
  if (tempFuera.length) {
    const rec = recomendacionAlerta(ent, b, 'alerta 2');
    if (rec) b.partes.push(rec);
  }
  if (recientes.some((s) => s.tipo === 'HUMEDAD' && s.posicionConfigurado === 'alta')) {
    const rec = recomendacionRiego(ent, b);
    if (rec) b.partes.push(rec);
  }
  if (!ent.lote) return;
  const registradas = (ent.datos?.resumen?.activas ?? []).filter((a) => a.tipo === 'ENFERMEDAD');
  if (registradas.length) {
    const nombres = [...new Set(registradas.map((a) => a.nombre.toLowerCase()))];
    b.registradas.push(...registradas.map((a) => a.nombre));
    b.hechos.push(`Enfermedades activas registradas en el lote: ${nombres.join(', ')}.`);
  }
}

/** "¿Existe riesgo de enfermedades?": registros del lote + sensores, sin estimar riesgo de hongos con lecturas del suelo. */
export function planRiesgo(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('riesgo', { lote: ent.lote });
  const ss = ent.datos?.sensores ?? [];
  const r = ent.datos?.resumen;
  const partes: string[] = [];
  if (r) {
    if (r.activas.length) {
      const nombres = [...new Set(r.activas.map((a) => a.nombre.toLowerCase()))];
      const lista = nombres.length > 4 ? `${nombres.slice(0, 4).join(', ')} y otras` : unirLista(nombres);
      partes.push(`Lo que más pesa es lo que ya está registrado: en el lote hay ${r.activas.length} ${r.activas.length === 1 ? 'afectación activa' : 'afectaciones activas'} (${lista}).`);
      b.registradas.push(...r.activas.map((a) => a.nombre));
    } else partes.push('En el lote no hay afectaciones activas registradas.');
    for (const x of r.reincidencias) partes.push(`${may(conArticulo(x.nombre))} se ha registrado ${x.veces} veces, así que puede volver a aparecer.`);
  }
  b.partes.push(partes.join(' '));
  const s06 = ent.kb.fragmentos.find((f) => f.archivo === ent.kb.rangos.fuente && f.entidad === 'Humedad relativa');
  if (s06) citar(b, [{ etiqueta: 'Descripción', texto: '', fragmento: s06 }]);
  const rec = recomendacionAlerta(ent, b, 'alerta 1');
  const sensoresNo = 'Con los sensores no puedo medir el riesgo de hongos: miden la temperatura, la humedad del suelo y el pH, pero no la humedad del aire, que es la que favorece a los hongos. Las lecturas no confirman ninguna enfermedad; para eso hay que revisar las plantas.';
  const conLectura = ss.filter((s) => s.ultima);
  if (conLectura.length && !conLectura.some((s) => s.vigente)) {
    // Lecturas viejas: solo la fecha (los valores no dicen nada del lote hoy).
    const u = conLectura.map((s) => s.ultima!.fecha).sort().pop()!;
    b.partes.push(`${sensoresNo} Además, la última lectura es del ${aLas(u)}, ${antiguedad(conLectura[0])}, así que no refleja cómo está el lote ahora.`);
    b.hechos.push(...conLectura.map((s) => `${nombreLote(ent, s.loteId)} ${lineaSensor(s)}`));
    citarFuncionamiento(ent, b);
  } else {
    b.partes.push(sensoresNo);
    if (ss.length) b.partes.push(...describirSensores(ent, b, ss.filter((s) => s.tipo === 'TEMPERATURA' || s.tipo === 'HUMEDAD')));
    else if (ent.lote) b.partes.push(`${may(nombreLote(ent, ent.lote.id))} no tiene circuito de sensores registrado.`);
  }
  interpretar(ent, b, ss);
  if (rec && /hojas y frutos/.test(rec)) b.partes.push('Lo que sí conviene es revisar hojas y frutos y registrar lo que encuentres.');
  if (conLectura.length && !conLectura.some((s) => s.vigente)) b.partes.push(SINCRONIZACION);
  b.limitaciones.push(...(ent.datos?.avisos ?? []).filter((a) => !/circuito/.test(a)));
  b.cierre = null;
  b.sinCierre = true;
  b.sugerencias = ent.lote ? [`Estado ${/^lote\b/i.test(ent.lote.nombre) ? `del ${ent.lote.nombre}` : `de ${ent.lote.nombre}`}`, '¿Qué miden los sensores?'] : ['¿Qué plantas tengo enfermas?'];
  return b;
}

/**
 * «Ya vi y está seca» cuando se venía hablando de la humedad del suelo o del riego (falla 5 de la segunda prueba): es la
 * tierra seca, no un síntoma de plaga. Reconoce lo que ve el usuario frente al dato viejo, da solo lo que dice la práctica
 * «Manejo del riego» de la base, sugiere avisar al ingeniero si ya ve marchitez y hace una sola pregunta.
 */
export function planSueloSeco(ent: EntradaPlan, yaDijoTierra: boolean): Borrador {
  const b = nuevoBorrador('sensores', { lote: ent.lote });
  b.partes.push('Entiendo: revisaste y la tierra está seca.');
  const hum = (ent.datos?.sensores ?? []).filter((s) => s.tipo === 'HUMEDAD' && s.ultima && (!ent.lote || s.loteId === ent.lote.id));
  if (hum.length) {
    const s = hum[0];
    b.partes.push(
      `La última lectura registrada de humedad del suelo ${/^el /.test(nombreLote(ent, s.loteId)) ? `del ${nombreLote(ent, s.loteId).slice(3)}` : `de ${nombreLote(ent, s.loteId)}`} es ${valorTxt(s.ultima!.valor, s.unidad)} del ${aLas(s.ultima!.fecha)}${s.vigente ? '' : `, ${antiguedad(s)}`}, así que lo que tú ves hoy vale más que ese dato.`,
    );
    b.hechos.push(...hum.map((x) => `${nombreLote(ent, x.loteId)} ${lineaSensor(x)}`));
  }
  const e = ent.kb.entidades.find((x) => /manejo del riego/i.test(x.nombreCompleto));
  const f = e ? ent.kb.fragmentos.find((x) => x.archivo === e.archivo && x.bloque === e.bloque && x.secciones.some((s) => /recomendaciones/i.test(s.etiqueta))) : null;
  const sec = f?.secciones.find((x) => /recomendaciones/i.test(x.etiqueta));
  if (f && sec) {
    const items = sec.texto.split('\n').map((l) => l.replace(/^\s*[-•]\s*/, '').replace(/\.$/, '').trim()).filter(Boolean).map((l) => l.charAt(0).toLowerCase() + l.slice(1));
    const util = items.filter((l) => /ajustar el riego|verificar/.test(l));
    b.partes.push(`Para el riego no hay una cantidad fija para la granja; lo recomendado es ${unirLista(util.length ? util : items.slice(0, 2))}.`);
    citar(b, [{ etiqueta: sec.etiqueta, texto: sec.texto, fragmento: f } as SeccionKb]);
  }
  b.partes.push('Si ya ves las hojas marchitas, avísale al ingeniero o al docente encargado.');
  if (!yaDijoTierra) {
    b.partes.push('¿Es solo la tierra o ya se ve la planta marchita?');
    b.datosUsados.aclaracion = true;
    b.sugerencias = ['Solo la tierra', 'La planta se ve marchita'];
  } else b.sugerencias = ['¿Cómo está la humedad del suelo?'];
  b.sinCierre = true;
  return b;
}

/** «Está seca» sin saber qué: se pregunta antes de hablar de plagas. */
export function planQueEstaSeco(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('consulta_tecnica', { lote: ent.lote, fija: true });
  b.partes.push('¿Qué está seco: la tierra, las hojas o los frutos?');
  b.datosUsados.aclaracion = true;
  b.sinCierre = true;
  b.sugerencias = ['La tierra está seca', 'Las hojas se están secando', 'Los frutos se están secando'];
  return b;
}
