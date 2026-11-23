import { normalizar } from '../conocimiento/texto';
import { diaLocal, fechaCorta } from '../datos/fechas';
import { Borrador, nuevoBorrador } from './borrador';
import { algunoCoincide } from './comprension';
import { loteEnTexto, Turno } from './conversacion';
import { citar, SeccionKb, seccionesDe } from './kb-consultas';
import { conArticulo, EntradaPlan, unirLista } from './plan-comun';
import { lineaSensor, valorTxt } from './plan-sensores';
import { INGENIERO, lineaAfectacion, sintomasBreves } from './plan-tecnico';

/**
 * Hallazgo nuevo o no registrado (Fase 2 del consolidado): guía de 4 preguntas (parte, qué ves, cuántas plantas y en
 * qué lote, desde cuándo), después las 1 o 2 opciones más cercanas de la base con «puede que sea algo que no tengo
 * registrado», pasos seguros (solo los de la base + documentación), el ingeniero y un reporte listo para copiar.
 * El chatbot nunca crea registros: la app ofrece «Registrar afectación», que abre el formulario y la persona confirma.
 */

export const MARCA = (n: number) => `(paso ${n} de 4)`;

const PASOS: { pregunta: string; opciones: string[] }[] = [
  { pregunta: '¿En qué parte de la planta lo ves?', opciones: ['En el fruto', 'En las hojas', 'En el tronco o las ramas', 'En las flores', 'En la raíz o la base'] },
  { pregunta: '¿Qué ves?', opciones: ['Manchas', 'Huecos o perforaciones', 'Insectos o larvas', 'Algo blanco o polvo', 'Partes secas o podridas'] },
  { pregunta: '¿Cuántas plantas y en qué lote? Puedes escribir, por ejemplo, «3 plantas del Lote 1» o el código de la planta.', opciones: [] },
  { pregunta: '¿Desde cuándo lo ves?', opciones: ['Desde hoy', 'Desde esta semana', 'Desde hace más de una semana'] },
];

/** Paso en el que va la guía (según la última respuesta de Anona) o 0 si no hay una guía abierta. */
export function pasoHallazgo(historial: Turno[]): number {
  const u = [...historial].reverse().find((t) => t.rol === 'asistente')?.texto ?? '';
  const m = /\(paso (\d) de 4\)/.exec(u);
  return m ? Number(m[1]) : 0;
}

/** Respuestas del usuario a cada paso de la guía actual (la más reciente). */
function respuestas(historial: Turno[], actual: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < historial.length; i++) {
    const t = historial[i];
    if (t.rol !== 'asistente') continue;
    const m = /\(paso (\d) de 4\)/.exec(t.texto);
    if (!m) continue;
    const n = Number(m[1]);
    if (n === 1) out.length = 0;
    const r = historial[i + 1];
    if (r?.rol === 'usuario') out[n - 1] = r.texto;
  }
  const paso = pasoHallazgo(historial);
  if (paso) out[paso - 1] = actual;
  return out;
}

function preguntaPaso(b: Borrador, n: number, reconoce: string | null) {
  const p = PASOS[n - 1];
  const ops = p.opciones.length ? ` ${p.opciones.map((o, i) => `${i + 1}) ${o.charAt(0).toLowerCase()}${o.slice(1)}`).join(', ')}.` : '';
  b.partes.push(`${reconoce ? `${reconoce} ` : ''}${MARCA(n)} ${p.pregunta}${ops}`);
  b.sugerencias = p.opciones;
  b.datosUsados.aclaracion = true;
  b.datosUsados.hallazgo = { paso: n };
}

/** Texto de una opción elegida con número ("2") o escrita a mano. */
function textoRespuesta(n: number, r: string | undefined): string {
  if (!r) return 'sin dato';
  const k = /^\s*(\d)\s*$/.exec(r);
  const ops = PASOS[n - 1].opciones;
  return (k && ops[Number(k[1]) - 1] ? ops[Number(k[1]) - 1] : r).replace(/[.¿?]+$/, '').trim();
}

export function planHallazgo(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('hallazgo_nuevo', { lote: ent.lote, fija: true });
  b.sinCierre = true;
  const paso = pasoHallazgo(ent.historial);
  if (!paso) {
    preguntaPaso(b, 1, 'Vamos a describirlo paso a paso para orientarte sin adivinar.');
    return b;
  }
  if (paso < 4) {
    const r = respuestas(ent.historial, ent.pregunta.original);
    const ultima = textoRespuesta(paso, r[paso - 1]);
    preguntaPaso(b, paso + 1, `Anotado: ${ultima.charAt(0).toLowerCase()}${ultima.slice(1)}.`);
    return b;
  }
  return resultadoHallazgo(ent, b, respuestas(ent.historial, ent.pregunta.original));
}

function resultadoHallazgo(ent: EntradaPlan, b: Borrador, r: string[]): Borrador {
  b.fija = false;
  const parte = textoRespuesta(1, r[0]);
  const que = textoRespuesta(2, r[1]);
  const cuantas = textoRespuesta(3, r[2]);
  const desde = textoRespuesta(4, r[3]);
  const lote = loteEnTexto(cuantas, ent.lotes).lote ?? ent.lote;
  const planta = /T\d{3}-L\d-F\d{2}C\d{2}/i.exec(cuantas)?.[0]?.toUpperCase() ?? null;
  // 1 o 2 opciones más cercanas de la base: síntomas que contienen las palabras de «qué ves» y la parte.
  // Lo que ve debe aparecer en los síntomas o la descripción; la parte, en los órganos afectados (o en los síntomas).
  const clave = (w: string) => w.replace(/(es|s)$/, '');
  const pal = (t: string) => normalizar(t).split(' ').filter((w) => w.length >= 4 && !['algo', 'partes', 'hace', 'raiz', 'base'].includes(w)).map(clave);
  const deQue = pal(que);
  const dePartes = pal(parte.replace(/^en (el|la|las|los) /i, ''));
  const candidatos = ent.kb.entidades
    .filter((e) => e.tipo === 'ENFERMEDAD' || e.tipo === 'PLAGA')
    .map((e) => {
      const sint = normalizar(seccionesDe(ent.kb, e, ['Síntomas', 'Descripción']).map((s) => s.texto).join(' '));
      const org = seccionesDe(ent.kb, e, ['Órganos afectados']);
      const organos = normalizar((org.length ? org : seccionesDe(ent.kb, e, ['Síntomas'])).map((s) => s.texto).join(' '));
      const q = deQue.filter((w) => sint.includes(w)).length;
      const pa = dePartes.some((w) => organos.includes(w));
      return { e, p: q * 2 + (pa ? 1 : 0), q, pa };
    })
    .filter((x) => x.q >= 1 && x.pa)
    .sort((a, c) => c.p - a.p)
    .slice(0, 2);
  b.partes.push(`Gracias, ya tengo lo necesario: ${que.toLowerCase()} ${parte.replace(/^En /, 'en ')}, ${cuantas.replace(/^\w/, (c) => c.toLowerCase())}, ${desde.toLowerCase()}.`);
  if (candidatos.length) {
    for (const [i, { e }] of candidatos.entries()) {
      const s = seccionesDe(ent.kb, e, ['Síntomas'])[0];
      if (s) citar(b, [s]);
      b.partes.push(`${i === 0 ? 'Lo más parecido que tengo registrado es' : 'También se parece a'} ${conArticulo(e.nombre)}${s ? `: ${sintomasBreves(s.texto, 2)}` : ''}.`);
    }
    b.partes.push('Pero puede que sea algo que no tengo registrado, así que no lo des por confirmado.');
  } else b.partes.push('No se parece a nada de lo que tengo registrado; puede ser algo nuevo para la guía.');
  // Pasos seguros: solo los de la base (práctica «Eliminación de material vegetal enfermo») + documentación.
  const pr = ent.kb.entidades.find((e) => /eliminacion de material vegetal enfermo/.test(normalizar(e.nombreCompleto)));
  const rec = pr ? seccionesDe(ent.kb, pr, ['Recomendaciones'])[0] : null;
  const seguro = rec && /No dejar residuos vegetales enfermos dentro del lote/.test(rec.texto) ? 'no dejes dentro del lote los restos enfermos que retires' : null;
  if (rec) citar(b, [rec as SeccionKb]);
  const pasos = `Mientras tanto: toma fotos de cerca, anota el código de la planta y la fecha, y no apliques ningún producto hasta que el ingeniero lo confirme${seguro ? `. Si retiras partes afectadas, ${seguro}` : ''}.`;
  b.partes.push(pasos);
  b.partes.push(INGENIERO);
  b.datosUsados.protegidas = [INGENIERO, pasos];
  b.datosUsados.sinExplicar = true;
  b.datosUsados.obligatorias = [{ regla: 'recomienda_ingeniero', patron: 'ingenier|docente encargad', detalle: 'debe recomendar que lo revise el ingeniero' }];

  // Reporte para el ingeniero (la app lo ofrece con «Copiar reporte»).
  const sens = (ent.datos?.sensores ?? []).filter((s) => lote && s.loteId === lote.id && s.ultima);
  const regs = (ent.datos?.afectaciones ?? []).filter((a) => planta && a.planta === planta && a.estado !== 'ANULADA');
  const lineas = [
    `Reporte de hallazgo – ${fechaCorta(diaLocal(ent.ahora))}`,
    `Lote: ${lote ? `${lote.nombre} (${lote.codigo})` : 'sin indicar'}`,
    `Planta: ${planta ?? 'sin indicar'}`,
    `Qué se ve: ${que} en ${parte.replace(/^en /i, '').toLowerCase()}`,
    `Desde cuándo: ${desde}`,
    `Cuántas plantas: ${cuantas}`,
    `Últimas lecturas de sensores del lote: ${sens.length ? sens.map((s) => `${s.nombre} ${s.unidad ? valorTxt(s.ultima!.valor, s.unidad) : valorTxt(s.ultima!.valor)} (${fechaCorta(s.ultima!.fecha)})`).join('; ') : lote ? 'el lote no tiene circuito de sensores o no hay lecturas' : 'sin lote'}`,
    `Afectaciones ya registradas en esa planta: ${regs.length ? regs.map((a) => `${a.nombre} (${(a.severidad ?? '').toLowerCase()}, ${a.estado.toLowerCase().replace('_', ' ')})`).join('; ') : planta ? 'ninguna' : 'sin planta indicada'}`,
    `Posibles candidatos (NO confirmados): ${candidatos.length ? unirLista(candidatos.map((c) => c.e.nombre)) : 'ninguno de la guía'}`,
  ];
  b.hechos.push(...sens.map((s) => lineaSensor(s)), ...regs.map((a) => lineaAfectacion(a)));
  b.extraContexto.push(lineas.join('\n'));
  b.datosUsados.reporte = lineas.join('\n');
  b.datosUsados.accion_registrar = lote ? { lote_id: lote.id, codigo_planta: planta } : null;
  b.sugerencias = [];
  return b;
}

/** ¿La pregunta habla de algo que el usuario no reconoce? («un bicho que no conozco», «salió algo raro»). */
export function esHallazgoNuevo(ent: EntradaPlan): boolean {
  return algunoCoincide(ent.pregunta.normal, ent.kb.ajustes.intenciones?.intenciones?.hallazgo_nuevo ? Object.keys(ent.kb.ajustes.intenciones.intenciones.hallazgo_nuevo.patrones) : []);
}

