import { EntidadKb } from '../conocimiento/lexico';
import { normalizar } from '../conocimiento/texto';
import { Borrador, nuevoBorrador } from './borrador';
import { citar, limpiarTextoKb, SeccionKb, seccionesDe } from './kb-consultas';
import { conArticulo, EntradaPlan, unirLista } from './plan-comun';

/**
 * Preguntas de clima o de época (acabado): «¿qué enfermedad puede causar si llueve una semana entera?», «¿qué plaga sale
 * con el calor?», «en época seca, ¿qué ataca?». Antes caían en la guía de «¿dónde lo ves?» o en las lecturas de los
 * sensores. Se contestan con la sección «Condiciones favorables» de cada ficha de enfermedad o plaga de la guía:
 * se listan las fichas cuyas condiciones coinciden, con sus propias palabras. Nunca se nombra algo que no esté en la guía.
 */
export type Clima = 'lluvia' | 'humedad' | 'seco' | 'calor' | 'frio';

/** Lo que la pregunta dice del clima (sobre el texto normalizado). */
export function climaEnPregunta(n: string): Clima[] {
  const out = new Set<Clima>();
  const sinLluvia = /\b(no llueve|no ha llovido|sin lluvia|sin llover|deja de llover|dejo de llover|no llueva)\b/.test(n);
  if (sinLluvia || /\b(sequia|sequias|seco|seca|secos|secas|verano|falta de agua|poca agua|estacion seca|epoca seca)\b/.test(n)) out.add('seco');
  if (!sinLluvia && /\b(llueve|llueva|llover|llovido|lloviendo|llovio|lluvia|lluvias|lluvioso|lluviosa|aguacero|aguaceros|invierno|aguas|mucha agua|encharca\w*|temporal)\b/.test(n)) out.add('lluvia');
  if (/\b(humedad|humedo|humeda|humedos|humedas|neblina|rocio|bochorno)\b/.test(n) && !/\b(poca|baja) humedad\b/.test(n)) out.add('humedad');
  if (/\b(poca|baja) humedad\b/.test(n)) out.add('seco');
  if (/\b(calor|calores|caluroso|calurosa|caliente|hace mucho sol|mucho sol|soleado|temperaturas? (altas?|elevadas?)|calido|calida)\b/.test(n)) out.add('calor');
  if (/\b(frio|fria|frios|frias|fresco|helada|temperaturas? (bajas?))\b/.test(n)) out.add('frio');
  return [...out];
}

/** ¿La pregunta busca qué enfermedad o plaga trae ese clima (y no una lectura de los sensores)? */
export function pideSanitario(n: string): boolean {
  return /\b(enfermedad\w*|plaga\w*|hongo\w*|insecto\w*|bicho\w*|ataca\w*|ataque\w*|aparec\w*|aparece\w*|sale|salen|salir|afecta\w*|favorec\w*|causa\w*|problema\w*|peligro\w*|que pasa|puede pasar|podria pasar|que le pasa|de que me cuido|que cuidar|que vigilar|que revisar|riesgo de que)\b/.test(n);
}

const EN_FICHA: Record<Clima, (l: string) => boolean> = {
  lluvia: (l) => /lluvi|precipitac|estacion lluviosa|estacion humeda|agua sobre|encharca/.test(l),
  humedad: (l) => /humed/.test(l) && !/(baja|poca) humedad|humedad baja/.test(l),
  seco: (l) => /\bseca\b|\bseco\b|sequia|(baja|poca) humedad|humedad baja|verano|estres hidrico|deficit hidrico/.test(l),
  calor: (l) => /calor|calid|temperaturas? (altas|elevadas|calidas)|alta temperatura|temperatura (alta|elevada)/.test(l),
  frio: (l) => /frio|temperaturas? bajas|baja temperatura/.test(l),
};

const COMO_DICE: Record<Clima, string> = {
  lluvia: 'lluvias seguidas',
  humedad: 'humedad alta',
  seco: 'época seca o poca agua',
  calor: 'calor o temperaturas altas',
  frio: 'frío o temperaturas bajas',
};

interface Coincidencia {
  entidad: EntidadKb;
  lineas: string[];
  puntos: number;
  seccion: SeccionKb;
}

/** Las fichas de enfermedad o plaga cuyas condiciones favorables hablan de ese clima, de la más a la menos afín. */
export function fichasPorClima(ent: EntradaPlan, climas: Clima[], tipo?: 'ENFERMEDAD' | 'PLAGA'): Coincidencia[] {
  // Una semana de lluvia también es humedad alta: se buscan las dos, pero lo que dice «lluvia» va primero.
  const buscar = new Set<Clima>(climas);
  if (buscar.has('lluvia')) buscar.add('humedad');
  const out: Coincidencia[] = [];
  const vistos = new Set<string>();
  for (const e of ent.kb.entidades) {
    if (e.tipo !== 'ENFERMEDAD' && e.tipo !== 'PLAGA') continue;
    if (tipo && e.tipo !== tipo) continue;
    const clave = `${e.archivo}#${e.bloque}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    const [seccion] = seccionesDe(ent.kb, e, ['Condiciones favorables']);
    if (!seccion) continue;
    const lineas = limpiarTextoKb(seccion.texto)
      .split('\n')
      .map((l) => l.replace(/^[•\-–]\s*/, '').trim())
      .filter(Boolean);
    let puntos = 0;
    const usadas: string[] = [];
    for (const l of lineas) {
      const ln = normalizar(l);
      let p = 0;
      for (const c of buscar) if (EN_FICHA[c](ln)) p += climas.includes(c) ? 2 : 1;
      if (p) {
        puntos += p;
        usadas.push(l.replace(/\.$/, ''));
      }
    }
    if (puntos) out.push({ entidad: e, lineas: usadas, puntos, seccion });
  }
  return out.sort((a, b) => b.puntos - a.puntos || a.entidad.nombre.localeCompare(b.entidad.nombre));
}

export function planClima(ent: EntradaPlan, climas: Clima[]): Borrador {
  const n = ent.pregunta.normal;
  const quiereEnf = /\b(enfermedad\w*|hongo\w*)\b/.test(n);
  const quierePlaga = /\b(plaga\w*|insecto\w*|bicho\w*)\b/.test(n);
  const tipo = quiereEnf && !quierePlaga ? 'ENFERMEDAD' : quierePlaga && !quiereEnf ? 'PLAGA' : undefined;
  const que = tipo === 'ENFERMEDAD' ? 'enfermedades' : tipo === 'PLAGA' ? 'plagas' : 'enfermedades o plagas';
  const tema = unirLista(climas.map((c) => COMO_DICE[c]));
  const xs = fichasPorClima(ent, climas, tipo).slice(0, 6);
  const b = nuevoBorrador('consulta_tecnica', { aspecto: 'causas' });
  b.datosUsados.clima = climas;
  if (!xs.length) {
    // Sin nada que encaje: se dice qué sí tiene la guía y se manda al ingeniero; no se inventa ninguna ficha.
    const hay = (Object.keys(EN_FICHA) as Clima[]).filter((c) => !climas.includes(c) && fichasPorClima(ent, [c], tipo).length);
    b.partes.push(`No tengo ${que} del cultivo cuyas condiciones favorables hablen de ${tema}, así que no puedo decirte cuál aparecería.`);
    if (hay.length) b.partes.push(`Lo que sí tengo son ${que} asociadas a ${unirLista(hay.map((c) => COMO_DICE[c]))}.`);
    b.partes.push('Para tu caso, lo mejor es que lo consultes con el ingeniero o el docente encargado de la granja.');
    b.sugerencias = hay.slice(0, 2).map((c) => `¿Qué ${que} favorece ${c === 'lluvia' ? 'la lluvia' : c === 'humedad' ? 'la humedad alta' : c === 'seco' ? 'la época seca' : c === 'calor' ? 'el calor' : 'el frío'}?`);
    b.sinCierre = true;
    return b;
  }
  // Sin «:» al final de la introducción ni «Nombre:» en las líneas: el humanizador convierte esos bloques en prosa.
  b.partes.push(`Con ${tema}, estas son las ${que} del cultivo que tienen esas condiciones a su favor.`);
  b.partes.push(xs.map((x) => `- ${x.entidad.nombre} (${x.lineas.map((l, i) => (i ? l.charAt(0).toLowerCase() + l.slice(1) : l)).join('; ')})`).join('\n'));
  const aviso = 'Eso no quiere decir que vayan a aparecer, sino que esas condiciones las favorecen. Si ves síntomas, revisa las plantas y consúltalo con el ingeniero o el docente encargado.';
  b.partes.push(aviso);
  // La lista es la respuesta: no se recorta al tope de palabras de una consulta corta, y el aviso siempre va.
  b.datosUsados.tope = 220;
  b.datosUsados.protegidas = [aviso];
  citar(b, xs.map((x) => x.seccion));
  const [a, c] = xs;
  b.sugerencias = [`Síntomas de ${conArticulo(a.entidad.nombre)}`, `¿Cómo prevengo ${conArticulo(a.entidad.nombre)}?`, ...(c ? [`Síntomas de ${conArticulo(c.entidad.nombre)}`] : [])];
  b.sinCierre = true;
  return b;
}
