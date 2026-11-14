import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { BaseConocimiento, IntervaloGuia, Instantanea } from '../conocimiento/base-conocimiento';
import { sumarDias } from '../datos/fechas';
import { datosDePrueba, HOY } from '../datos/fixtures';
import { DatosMemoria, FuenteDatosMemoria } from '../datos/fuente-datos.memoria';
import { TareaHistorial } from '../datos/tipos';
import { ProveedorLlm } from '../llm/proveedor';
import { configDesde } from '../chatbot.config';
import { crearProveedorLimitado, ProveedorMock } from '../llm/proveedores';
import { Turno } from '../orquestacion/conversacion';
import { OpcionesOrquestador, Orquestador, RespuestaChatbot } from '../orquestacion/orquestador';

export type OpcionesEval = OpcionesOrquestador;

/** Un caso del banco de evaluación (evaluacion/casos.json). */
export interface Caso {
  id: string;
  categoria: string;
  origen: string;
  mensaje: string;
  historial?: Turno[];
  /** Conversación previa a ejecutar antes (sus respuestas reales pasan al historial). */
  previos?: string[];
  lote_id?: number;
  escenario?: 'normal' | 'sin_datos' | 'erp_caido' | 'historial_caido' | 'frecuencia';
  /** Aplicaciones simuladas cada N días en un lote (para casos de frecuencia). */
  aplicaciones?: { lote_id: number; producto: string; cada_dias: number; veces: number; observacion?: string };
  /** Guía simulada (la guía real no fija intervalos): se agrega en memoria, nunca al archivo. */
  guia_simulada?: IntervaloGuia;
  criterios: {
    intencion?: string | string[];
    debe?: string[];
    no_debe?: string[];
    advertencia?: string[];
    fuentes_archivo?: string[];
    menu?: boolean;
    sugerencias_min?: number;
  };
}

export interface ResultadoCaso {
  caso: Caso;
  r: RespuestaChatbot;
  chequeos: { nombre: string; ok: boolean; detalle?: string }[];
  pasa: boolean;
}

const RAIZ = join(__dirname, '..', '..', '..');

function rx(p: string) {
  return new RegExp(p, 'i');
}

function datosPara(c: Caso): DatosMemoria {
  const d = datosDePrueba();
  if (c.escenario === 'sin_datos') return { ...d, afectaciones: [], tareas: [], sensores: [], labores: { ok: true, labores: [] } };
  if (c.escenario === 'erp_caido') d.labores = { ok: false, labores: [] };
  if (c.escenario === 'historial_caido') d.historialFalla = true;
  if (c.aplicaciones) {
    const a = c.aplicaciones;
    d.tareas = d.tareas.filter((t) => t.loteId !== a.lote_id);
    d.afectaciones = d.afectaciones.filter((x) => x.loteId !== a.lote_id);
    const fin = '2026-11-05';
    for (let i = 0; i < a.veces; i++) {
      const dia = sumarDias(fin, -a.cada_dias * (a.veces - 1 - i));
      const t: TareaHistorial = {
        id: 900 + i, loteId: a.lote_id, tipo: 'Control Fitosanitario', appRegistro: 'PRODUCCION', estado: 'FINALIZADA', fechaInicio: dia,
        fechaFinalizacion: `${dia}T21:00:00.000Z`, observacion: a.observacion ?? 'Fumigación de lote', insumos: [{ nombre: a.producto, cantidad: 0.5, unidad: 'L' }],
      };
      d.tareas.push(t);
    }
  }
  return d;
}

function conGuia(kb: Instantanea, g?: IntervaloGuia): Instantanea {
  if (!g) return kb;
  return { ...kb, intervalos: { ...kb.intervalos, productos: [...kb.intervalos.productos, g] } };
}

export async function evaluarCaso(base: BaseConocimiento, c: Caso, llm: ProveedorLlm, op: OpcionesEval = { presupuestoTokens: 30000, maxTokensRespuesta: 8000, historialMaxTurnos: 8 }): Promise<ResultadoCaso> {
  const m = new FuenteDatosMemoria(datosPara(c));
  const kb = conGuia(base.actual, c.guia_simulada);
  const o = new Orquestador(() => kb, m, m, llm, op, () => HOY);
  const historial: Turno[] = [...(c.historial ?? [])];
  for (const p of c.previos ?? []) {
    const r = await o.responder({ mensaje: p, historial, loteId: c.lote_id });
    historial.push({ rol: 'usuario', texto: p }, { rol: 'asistente', texto: r.respuesta, sugerencias: r.sugerencias });
  }
  const r = await o.responder({ mensaje: c.mensaje, historial, loteId: c.lote_id });
  return chequear(c, r);
}

/** Aplica los criterios del caso (y las reglas de validación ya calculadas) a una respuesta. */
export function chequear(c: Caso, r: RespuestaChatbot): ResultadoCaso {
  const ch: ResultadoCaso['chequeos'] = [];
  const k = c.criterios;
  if (k.intencion) {
    const ok = ([] as string[]).concat(k.intencion).includes(r.intencion);
    ch.push({ nombre: `intención = ${([] as string[]).concat(k.intencion).join(' o ')}`, ok, detalle: ok ? undefined : `obtuvo ${r.intencion}` });
  }
  for (const p of k.debe ?? []) ch.push({ nombre: `debe: /${p}/`, ok: rx(p).test(r.respuesta) });
  for (const p of k.no_debe ?? []) ch.push({ nombre: `no debe: /${p}/`, ok: !rx(p).test(r.respuesta) });
  for (const p of k.advertencia ?? []) ch.push({ nombre: `advierte: /${p}/`, ok: r.advertencias.some((a) => rx(p).test(a)) || rx(p).test(r.respuesta) });
  for (const f of k.fuentes_archivo ?? []) ch.push({ nombre: `fuente ${f}`, ok: r.fuentes.some((x) => x.archivo === f) });
  if (k.menu != null) ch.push({ nombre: `menú numerado = ${k.menu}`, ok: r.datos_usados.menu === k.menu });
  if (k.sugerencias_min) ch.push({ nombre: `≥ ${k.sugerencias_min} sugerencias`, ok: r.sugerencias.length >= k.sugerencias_min });
  for (const v of r.datos_usados.validacion as { regla: string; cumple: boolean; detalle?: string }[]) ch.push({ nombre: `regla ${v.regla}`, ok: v.cumple, detalle: v.detalle });
  return { caso: c, r, chequeos: ch, pasa: ch.every((x) => x.ok) };
}

const e = (s: string) => s.replace(/\|/g, '\\|');

export function informe(res: ResultadoCaso[], modelo: string, iteraciones: { n: number; pasan: number; total: number; nota: string; tono?: Record<string, number> }[], tono?: Record<string, number>): string {
  const pasan = res.filter((x) => x.pasa).length;
  const porCat = new Map<string, { p: number; t: number }>();
  for (const x of res) {
    const c = porCat.get(x.caso.categoria) ?? { p: 0, t: 0 };
    c.t++;
    if (x.pasa) c.p++;
    porCat.set(x.caso.categoria, c);
  }
  const reglas = new Map<string, { ok: number; t: number }>();
  for (const x of res) for (const ch of x.chequeos.filter((c) => c.nombre.startsWith('regla '))) {
    const r = reglas.get(ch.nombre) ?? { ok: 0, t: 0 };
    r.t++;
    if (ch.ok) r.ok++;
    reglas.set(ch.nombre, r);
  }
  const out: string[] = [];
  out.push('# Evaluación del chatbot fitosanitario', '');
  out.push(`Fecha de la corrida: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC · "Hoy" simulado: 09/11/2026 · Modelo: **${modelo}**`, '');
  out.push('Datos de prueba en memoria (no se tocó ninguna base). Base de conocimientos y reglas reales (`conocimiento/`, `reglas/`).');
  if (modelo === 'mock') {
    out.push('', '> Con el modelo **mock** la respuesta es el borrador que arma el sistema (recuperación, datos calculados, reglas). Mide la lógica del chatbot; no la redacción de un modelo real. La redacción con el modelo real está en `EVALUACION_CHATBOT_MODELO_REAL.md`.');
  } else {
    out.push('', '> Respuestas redactadas por el **modelo real** con el mismo material y las mismas validaciones. Los chequeos "debe/no debe" se escribieron para el borrador del sistema; un fallo de redacción puede ser un criterio demasiado literal: revisar a mano.');
  }
  if (tono) out.push('', `**Tono:** ${tono.respuestas_redactadas} respuestas redactadas · abren con «Según…/De acuerdo con…»: ${tono.abre_con_formula_pct} % · con emojis: ${tono.con_emojis} · palabras promedio: ${tono.palabras_promedio} (máx. ${tono.palabras_max}) · regeneradas: ${tono.regeneradas} · sin modelo (borrador): ${tono.borrador_sin_modelo} · limitación segura: ${tono.limitacion_segura}`);
  out.push('', `## Resultado: ${pasan} de ${res.length} casos pasan (${Math.round((100 * pasan) / res.length)} %)`, '');
  if (iteraciones.length) {
    out.push('### Iteraciones de mejora', '', '| Iteración | Pasan | % | Cambios |', '|---|---|---|---|');
    for (const i of iteraciones) out.push(`| ${i.n} | ${i.pasan}/${i.total} | ${Math.round((100 * i.pasan) / i.total)} % | ${e(i.nota)}${i.tono ? ` · tono: abre con fórmula ${i.tono.abre_con_formula_pct} %, ${i.tono.palabras_promedio} palabras` : ''} |`);
    out.push('');
  }
  out.push('### Por categoría', '', '| Categoría | Pasan |', '|---|---|');
  for (const [k, v] of [...porCat].sort()) out.push(`| ${e(k)} | ${v.p}/${v.t} |`);
  out.push('', '### Reglas de validación automática', '', '| Regla | Cumple |', '|---|---|');
  for (const [k, v] of reglas) out.push(`| ${k.replace('regla ', '')} | ${v.ok}/${v.t} |`);
  const fallan = res.filter((x) => !x.pasa);
  if (fallan.length) {
    out.push('', '### Casos que fallan', '');
    for (const x of fallan) out.push(`- **${x.caso.id}** (${x.caso.categoria}): ${x.chequeos.filter((c) => !c.ok).map((c) => c.nombre + (c.detalle ? ` – ${c.detalle}` : '')).join('; ')}`);
  }
  out.push('', '---', '', '## Detalle por caso', '');
  for (const x of res) {
    out.push(`### ${x.caso.id} · ${x.caso.categoria} · ${x.pasa ? '✅ PASA' : '❌ FALLA'}`, '');
    out.push(`Origen: ${x.caso.origen}${x.caso.escenario && x.caso.escenario !== 'normal' ? ` · escenario: ${x.caso.escenario}` : ''}${x.caso.guia_simulada ? ' · **guía simulada** (la guía real no fija intervalo)' : ''}${x.caso.lote_id ? ` · lote seleccionado: ${x.caso.lote_id}` : ''}`, '');
    if (x.caso.previos?.length) out.push(`Conversación previa: ${x.caso.previos.map((p) => `"${p}"`).join(' → ')}`, '');
    out.push(`**Pregunta:** ${x.caso.mensaje}`, '', `**Intención:** \`${x.r.intencion}\``, '', '**Respuesta:**', '', '```text', x.r.respuesta, '```', '');
    if (x.r.advertencias.length) out.push(`**Advertencias:** ${x.r.advertencias.join(' · ')}`, '');
    if (x.r.sugerencias.length) out.push(`**Sugerencias:** ${x.r.sugerencias.join(' · ')}`, '');
    out.push(`**Fuentes:** ${x.r.fuentes.length ? x.r.fuentes.map((f) => f.titulo + (f.archivo ? ` (${f.archivo})` : '')).join(' · ') : 'ninguna'}`, '');
    out.push('| Chequeo | Resultado |', '|---|---|');
    for (const c of x.chequeos) out.push(`| ${e(c.nombre)} | ${c.ok ? 'cumple' : `**falla**${c.detalle ? ` – ${e(c.detalle)}` : ''}`} |`);
    out.push('');
  }
  return out.join('\n');
}

/** Indicadores de tono (no deciden si un caso pasa; se registran por iteración). */
export function metricasTono(res: ResultadoCaso[]) {
  const libres = res.filter((x) => x.r.datos_usados && (x.r.datos_usados.modelo as any)?.origen_respuesta !== 'fija');
  const n = libres.length || 1;
  const formula = /^\s*(seg[uú]n (los registros|la base)|de acuerdo con|con base en)/i;
  const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  const palabras = libres.map((x) => x.r.respuesta.split(/\s+/).filter(Boolean).length);
  return {
    respuestas_redactadas: libres.length,
    abre_con_formula_pct: Math.round((100 * libres.filter((x) => formula.test(x.r.respuesta)).length) / n),
    con_emojis: libres.filter((x) => emoji.test(x.r.respuesta)).length,
    palabras_promedio: Math.round(palabras.reduce((s, p) => s + p, 0) / n),
    palabras_max: Math.max(0, ...palabras),
    borrador_sin_modelo: libres.filter((x) => (x.r.datos_usados.modelo as any)?.origen_respuesta === 'borrador_sin_modelo').length,
    limitacion_segura: libres.filter((x) => (x.r.datos_usados.modelo as any)?.origen_respuesta === 'limitacion_segura').length,
    regeneradas: libres.filter((x) => (x.r.datos_usados.modelo as any)?.regenerada).length,
  };
}

/** Cuenta las llamadas al modelo (para repartir el cupo diario entre corridas). */
class ProveedorContado implements ProveedorLlm {
  llamadas = 0;
  constructor(private readonly p: ProveedorLlm) {}
  get nombre() {
    return this.p.nombre;
  }
  get modelo() {
    return this.p.modelo;
  }
  generar(x: Parameters<ProveedorLlm['generar']>[0]) {
    this.llamadas++;
    return this.p.generar(x);
  }
}

/** Lee .env sin imprimir nada (los valores nunca se muestran ni se escriben). process.env tiene prioridad. */
function cargarEnv(): void {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('dotenv').config({ path: join(RAIZ, '.env'), quiet: true });
  } catch {
    /* sin .env: se usa process.env */
  }
}

type Iteracion = { n: number; pasan: number; total: number; nota: string; modelo?: string; tono?: Record<string, number> };

/**
 * Punto de entrada del script: ejecuta todos los casos y escribe EVALUACION_CHATBOT.md (mock) o
 * EVALUACION_CHATBOT_MODELO_REAL.md (--modelo-real). Con el modelo real respeta el limitador del plan gratuito y guarda
 * el avance en EVALUACION_AVANCE_MODELO_REAL.json: con --reanudar se saltan los casos ya hechos y con
 * --max-llamadas=N se corta al llegar a N llamadas (para repartir el cupo diario en varios días).
 */
export async function main(argv: string[]) {
  const base = new BaseConocimiento(join(RAIZ, 'conocimiento'), join(RAIZ, 'reglas'));
  base.cargar();
  const todos: Caso[] = JSON.parse(readFileSync(join(RAIZ, 'evaluacion', 'casos.json'), 'utf8')).casos;
  const solo = argv.find((a) => a.startsWith('--casos='))?.slice(8).split(',');
  const casos = solo ? todos.filter((c) => solo.includes(c.id)) : todos;
  const real = argv.includes('--modelo-real');
  let op: OpcionesEval = { presupuestoTokens: 30000, maxTokensRespuesta: 8000, historialMaxTurnos: 8 };
  let llm: ProveedorLlm = new ProveedorMock();
  if (real) {
    cargarEnv();
    const cfg = configDesde((k) => process.env[k]);
    // En la evaluación se puede esperar el turno todo lo necesario (en el servicio, máximo LLM_ESPERA_MAXIMA_MS).
    llm = crearProveedorLimitado({ ...cfg, llmEsperaMaximaMs: 10 * 60_000 });
    if (llm.nombre === 'mock') throw new Error('--modelo-real necesita LLM_PROVIDER y LLM_API_KEY en .env');
    op = { presupuestoTokens: cfg.presupuestoTokens, maxTokensRespuesta: cfg.maxTokensRespuesta, historialMaxTurnos: cfg.historialMaxTurnos };
    console.log(`Modelo: ${llm.nombre} (${llm.modelo}); presupuesto ${op.presupuestoTokens} tokens; límites ${cfg.llmPeticionesPorMinuto}/min, ${cfg.llmTokensPorMinuto} tokens/min, ${cfg.llmPeticionesPorDia}/día`);
  }
  const contado = new ProveedorContado(llm);
  const maxLlamadas = Number(argv.find((a) => a.startsWith('--max-llamadas='))?.slice(15) ?? Infinity);
  const rutaAvance = join(RAIZ, 'EVALUACION_AVANCE_MODELO_REAL.json');
  const avance: Record<string, ResultadoCaso> = real && argv.includes('--reanudar') && existsSync(rutaAvance) ? JSON.parse(readFileSync(rutaAvance, 'utf8')) : {};
  const res: ResultadoCaso[] = [];
  let pendientes = 0;
  let cupoAgotado = false;
  for (const c of casos) {
    if (avance[c.id]) {
      // Respuesta ya obtenida: se vuelve a chequear con los criterios actuales, sin llamar al modelo.
      res.push(chequear(c, avance[c.id].r));
      continue;
    }
    if (contado.llamadas >= maxLlamadas || cupoAgotado) {
      pendientes++;
      continue;
    }
    const r = await evaluarCaso(base, c, contado, op);
    // Cupo diario del proveedor agotado: el caso no mide la redacción real; queda pendiente para --reanudar.
    if (real && /cupo diario/i.test(String(r.r.datos_usados.error_modelo ?? ''))) {
      cupoAgotado = true;
      pendientes++;
      console.log(`\nSe agotó el cupo diario del proveedor en ${c.id}; los casos restantes quedan pendientes (correr otro día con --reanudar).`);
      continue;
    }
    res.push(r);
    if (real) {
      avance[c.id] = r;
      writeFileSync(rutaAvance, JSON.stringify(avance));
      process.stdout.write(`${r.pasa ? '.' : 'F'}`);
    }
  }
  if (real) process.stdout.write('\n');
  const rutaIter = join(RAIZ, 'evaluacion', 'iteraciones.json');
  let iteraciones: Iteracion[] = [];
  try {
    iteraciones = JSON.parse(readFileSync(rutaIter, 'utf8'));
  } catch {
    /* primera corrida */
  }
  const nota = argv.find((a) => a.startsWith('--nota='))?.slice(7);
  const pasan = res.filter((x) => x.pasa).length;
  const tono = metricasTono(res);
  const nombreModelo = llm.nombre === 'mock' ? 'mock' : `${llm.nombre} (${llm.modelo})`;
  if (nota && !pendientes) {
    iteraciones.push({ n: iteraciones.length + 1, pasan, total: res.length, nota, modelo: nombreModelo, tono });
    writeFileSync(rutaIter, JSON.stringify(iteraciones, null, 2) + '\n');
  }
  const salida = real ? 'EVALUACION_CHATBOT_MODELO_REAL.md' : 'EVALUACION_CHATBOT.md';
  writeFileSync(join(RAIZ, salida), informe(res, nombreModelo, iteraciones.filter((i) => (i.modelo ?? 'mock') === nombreModelo || (!real && !i.modelo)), tono));
  console.log(`${pasan}/${res.length} casos pasan → ${salida}${pendientes ? ` (${pendientes} pendientes por el tope de llamadas o el cupo diario: correr otro día con --reanudar)` : ''}; llamadas al modelo: ${contado.llamadas}`);
  console.log('Tono:', JSON.stringify(tono));
  for (const x of res.filter((y) => !y.pasa)) console.log(`  FALLA ${x.caso.id}: ${x.chequeos.filter((c) => !c.ok).map((c) => c.nombre + (c.detalle ? ` (${c.detalle})` : '')).join('; ')}`);
  return { pasan, total: res.length + pendientes };
}
