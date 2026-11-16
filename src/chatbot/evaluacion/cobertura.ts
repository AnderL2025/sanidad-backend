import { writeFileSync } from 'fs';
import { join } from 'path';
import { BaseConocimiento } from '../conocimiento/base-conocimiento';
import { normalizar } from '../conocimiento/texto';
import { datosDePrueba, HOY } from '../datos/fixtures';
import { FuenteDatosMemoria } from '../datos/fuente-datos.memoria';
import { ProveedorMock } from '../llm/proveedores';
import { Orquestador } from '../orquestacion/orquestador';
import { conArticulo } from '../orquestacion/plan-comun';

/**
 * Matriz de cobertura de la base de conocimientos (Fase 7 del consolidado): enfermedades, plagas y productos contra
 * 6 preguntas. Para cada celda: (1) ¿la ficha trae esa sección?; (2) se le pregunta a Anona (redactor propio, sin cupo)
 * y se comprueba que la respuesta usa esa sección, o que, si la sección no existe, lo dice en vez de inventar.
 * Escribe COBERTURA_CONOCIMIENTO.md (fuera de git). Los huecos se anotan en HALLAZGOS_CONOCIMIENTO.md a mano: no se rellenan.
 */

const RAIZ = join(__dirname, '..', '..', '..');

type Pregunta = 'que_es' | 'sintomas' | 'previene' | 'trata' | 'cuando' | 'confunde';
const TITULO: Record<Pregunta, string> = {
  que_es: 'Qué es',
  sintomas: 'Síntomas',
  previene: 'Cómo se previene',
  trata: 'Cómo se trata',
  cuando: 'Cuándo aparece',
  confunde: 'Con qué se confunde',
};
const FRASE: Record<Pregunta, (n: string) => string> = {
  que_es: (n) => `¿Qué es ${n}?`,
  sintomas: (n) => `¿Cuáles son los síntomas de ${n}?`,
  previene: (n) => `¿Cómo se previene ${n}?`,
  trata: (n) => `¿Cómo se trata ${n}?`,
  cuando: (n) => `¿Cuándo aparece ${n}?`,
  confunde: (n) => `¿Con qué se confunde ${n}?`,
};
/** Secciones de la ficha que responden cada pregunta (enfermedades y plagas). */
const SECCIONES: Record<Pregunta, RegExp> = {
  que_es: /^(descripcion|clasificacion)$/,
  sintomas: /^sintomas$/,
  previene: /^practicas preventivas$/,
  trata: /^control (cultural|quimico|biologico)$/,
  cuando: /^condiciones favorables$/,
  confunde: /confusion|se confunde|diferencia/,
};
/** Preguntas propias de un producto (la de «cómo se previene la avispa» no tiene sentido para un fungicida). */
const FRASE_PRODUCTO: Partial<Record<Pregunta, (n: string) => string>> = {
  previene: (n) => `¿Qué enfermedades ayuda a prevenir ${n}?`,
  trata: (n) => `¿Para qué sirve ${n}?`,
  cuando: (n) => `¿Cuándo se aplica ${n}?`,
};
/** Para productos: síntomas y confusión no aplican; «previene/trata/cuándo» se leen de sus propias secciones. */
const SECCIONES_PRODUCTO: Partial<Record<Pregunta, RegExp>> = {
  que_es: /^(tipo de producto|nombre generico|modo de accion|composicion)$/,
  previene: /^enfermedades que ayuda a prevenir$/,
  trata: /^(tipo de producto|enfermedades que controla|enfermedades que ayuda a prevenir|plagas? que controla|uso|uso confirmado en la granja|forma de aplicacion)$/,
  cuando: /^(momento de aplicacion|frecuencia de aplicacion)$/,
};

const VACIAS = new Set('para con los las del una que por como son sus este esta estos estas cuando entre sobre desde hasta puede pueden muy mas tambien'.split(' '));
const contenido = (s: string) => normalizar(s).split(/[^a-z0-9ñ]+/).filter((w) => w.length >= 5 && !VACIAS.has(w));

export interface Celda {
  entidad: string;
  archivo: string;
  pregunta: Pregunta;
  aplica: boolean;
  tieneSeccion: boolean;
  intencion: string;
  ok: boolean;
  detalle: string;
}

export async function main(): Promise<{ fallos: number; celdas: Celda[] }> {
  const base = new BaseConocimiento(join(RAIZ, 'conocimiento'), join(RAIZ, 'reglas'));
  base.cargar();
  const kb = base.actual;
  const mem = new FuenteDatosMemoria(datosDePrueba());
  const o = new Orquestador(() => base.actual, mem, mem, new ProveedorMock(), { presupuestoTokens: 6000, maxTokensRespuesta: 1200, historialMaxTurnos: 8 }, () => HOY);
  const fichas = kb.fragmentos.filter((f) => /^0[234]_/.test(f.archivo) && /^(ENFERMEDAD|PLAGA|PRODUCTO) \d+/.test(f.bloque));
  const porBloque = new Map<string, typeof fichas>();
  for (const f of fichas) porBloque.set(f.bloque, [...(porBloque.get(f.bloque) ?? []), f]);
  const celdas: Celda[] = [];
  for (const [bloque, fs] of porBloque) {
    const producto = bloque.startsWith('PRODUCTO');
    const secciones = fs.flatMap((f) => f.secciones);
    const nombre = (secciones.find((s) => /^(nombre comun|nombre generico)$/.test(normalizar(s.etiqueta)))?.texto ?? bloque.split('—')[1] ?? bloque)
      .split('\n').map((x) => x.trim()).filter(Boolean)[0].replace(/\s*\(.*$/, '').replace(/\.$/, '');
    // Nombre como lo diría una persona: «Hormigas cortadoras y hormigas asociadas…» → «hormigas cortadoras».
    const natural = producto ? nombre : nombre.split(/ y | [(]/)[0];
    const dicho = producto ? natural : conArticulo(natural.toLowerCase());
    for (const p of Object.keys(TITULO) as Pregunta[]) {
      const patron = producto ? SECCIONES_PRODUCTO[p] : SECCIONES[p];
      const aplica = !!patron;
      const relevantes = patron ? secciones.filter((s) => patron.test(normalizar(s.etiqueta)) && s.texto.trim()) : [];
      const tieneSeccion = relevantes.length > 0;
      if (!aplica) {
        celdas.push({ entidad: nombre, archivo: fs[0].archivo, pregunta: p, aplica, tieneSeccion, intencion: '-', ok: true, detalle: 'no aplica a un producto' });
        continue;
      }
      const r = await o.responder({ mensaje: ((producto && FRASE_PRODUCTO[p]) || FRASE[p])(dicho) });
      const resp = normalizar(r.respuesta);
      const nombreDicho = contenido(nombre).some((w) => resp.includes(w)) || resp.includes(normalizar(nombre));
      let ok: boolean;
      let detalle: string;
      if (tieneSeccion) {
        const palabras = [...new Set(relevantes.flatMap((s) => contenido(s.texto)))];
        const usadas = palabras.filter((w) => resp.includes(w));
        ok = (producto || nombreDicho) && usadas.length >= Math.min(3, palabras.length);
        detalle = `usa ${usadas.length} de ${palabras.length} palabras de la sección`;
      } else {
        // Sin sección: debe decir que la guía no lo trae (no inventar) y no presentarse como dato.
        ok = /no (tengo|trae|encuentro|aparece|registra|incluye|dice)|la guia no|no hay informacion|no esta registrad/.test(resp);
        detalle = ok ? 'dice que la guía no lo trae' : `respuesta sin aviso: «${r.respuesta.slice(0, 120).replace(/\n/g, ' ')}…»`;
      }
      celdas.push({ entidad: nombre, archivo: fs[0].archivo, pregunta: p, aplica, tieneSeccion, intencion: r.intencion, ok, detalle });
    }
  }
  const fallos = celdas.filter((c) => !c.ok).length;
  const entidades = [...new Set(celdas.map((c) => c.entidad))];
  const marca = (c: Celda | undefined) => (!c ? '' : !c.aplica ? '—' : c.tieneSeccion ? (c.ok ? '✔' : '✘') : c.ok ? '○' : '✘○');
  const preguntas = Object.keys(TITULO) as Pregunta[];
  const huecos = celdas.filter((c) => c.aplica && !c.tieneSeccion);
  const md = `# Cobertura de la base de conocimientos

Generado: ${new Date().toLocaleString('es-EC', { timeZone: 'America/Guayaquil' })}. Cómo repetirlo: \`node scripts/cobertura-conocimiento.js\`.
Respuestas con el redactor propio (sin cupo del modelo).

Leyenda: ✔ la ficha trae la sección y la respuesta la usa · ○ la ficha no trae esa sección y Anona dice que no la tiene
(hueco, va a HALLAZGOS) · ✘ falla (no usa la sección o inventa sin aviso) · — no aplica (productos).

Resultado: ${celdas.length - fallos}/${celdas.length} celdas correctas; ${huecos.length} huecos de contenido.

| Ficha | ${preguntas.map((p) => TITULO[p]).join(' | ')} |
|---|${preguntas.map(() => '---').join('|')}|
${entidades.map((e) => `| ${e} | ${preguntas.map((p) => marca(celdas.find((c) => c.entidad === e && c.pregunta === p))).join(' | ')} |`).join('\n')}

## Fallos

${celdas.filter((c) => !c.ok).map((c) => `- ${c.entidad} · ${TITULO[c.pregunta]} (${c.intencion}): ${c.detalle}`).join('\n') || 'Ninguno.'}

## Huecos de contenido (la ficha no trae la sección)

${[...new Set(huecos.map((c) => c.pregunta))].map((p) => `- ${TITULO[p]}: ${huecos.filter((c) => c.pregunta === p).map((c) => c.entidad).join(', ')}`).join('\n') || 'Ninguno.'}
`;
  writeFileSync(join(RAIZ, 'COBERTURA_CONOCIMIENTO.md'), md);
  console.log(`${celdas.length - fallos}/${celdas.length} celdas correctas; ${huecos.length} huecos → COBERTURA_CONOCIMIENTO.md`);
  for (const c of celdas.filter((x) => !x.ok)) console.log(`✘ ${c.entidad} · ${c.pregunta} [${c.intencion}] ${c.detalle}`);
  return { fallos, celdas };
}
