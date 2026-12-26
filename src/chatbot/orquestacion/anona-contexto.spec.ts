import { join } from 'path';
import { BaseConocimiento } from '../conocimiento/base-conocimiento';
import { normalizar } from '../conocimiento/texto';
import { datosDePrueba, HOY } from '../datos/fixtures';
import { FuenteDatosMemoria } from '../datos/fuente-datos.memoria';
import { ProveedorMock } from '../llm/proveedores';
import { Turno } from './conversacion';
import { Orquestador, RespuestaChatbot } from './orquestador';
import { climaEnPregunta, pideSanitario } from './plan-clima';
import { seguimientoSinSujeto, temaDeConversacion } from './seguimiento';

/**
 * Acabado (26/12/2026): Anona responde preguntas de guanábana aunque estén mal formuladas.
 *  a) Un seguimiento sin sujeto («¿pero qué puede ser o qué podría hacer?») se refiere a lo que se venía hablando.
 *  b) Las preguntas de clima o época se contestan con las condiciones favorables de las fichas.
 *  Y nunca nombra una enfermedad, plaga o producto que no esté en la guía.
 */
const RAIZ = join(__dirname, '..', '..', '..');
const base = new BaseConocimiento(join(RAIZ, 'conocimiento'), join(RAIZ, 'reglas'));
const kb = base.cargar();
const OP = { presupuestoTokens: 30000, maxTokensRespuesta: 8000, historialMaxTurnos: 8 };
const datos = new FuenteDatosMemoria(datosDePrueba());
const orq = new Orquestador(() => base.actual, datos, datos, new ProveedorMock(), OP, () => HOY);
jest.setTimeout(30000);

const FUERA = /no sé mucho|se me sale del cultivo|queda fuera de lo que manejo/i;

/** Una conversación entera: devuelve las respuestas en orden. */
async function conversar(preguntas: string[]): Promise<RespuestaChatbot[]> {
  const h: Turno[] = [];
  const out: RespuestaChatbot[] = [];
  for (const q of preguntas) {
    const r = await orq.responder({ mensaje: q, historial: [...h] });
    out.push(r);
    h.push({ rol: 'usuario', texto: q }, { rol: 'asistente', texto: r.respuesta, sugerencias: r.sugerencias });
  }
  return out;
}

/** Los nombres listados con «- Nombre (…)». */
const listados = (t: string) => [...t.matchAll(/^- ([^(\n]+?) \(/gm)].map((m) => m[1].trim());
const nombresKb = new Set(kb.entidades.map((e) => normalizar(e.nombre)));

describe('a) seguimiento sin sujeto: conserva el tema de la conversación', () => {
  it('reconoce la pregunta y su tipo', () => {
    expect(seguimientoSinSujeto('¿pero qué puede ser o qué podría hacer?')).toBe('ambos');
    expect(seguimientoSinSujeto('¿y qué le echo?')).toBe('accion');
    expect(seguimientoSinSujeto('¿a qué se debe?')).toBe('diagnostico');
    expect(seguimientoSinSujeto('¿cuántas plantas tiene el lote 2?')).toBeNull();
  });

  it('el tema junta las respuestas cortas con la pregunta del cultivo que las originó', () => {
    const h: Turno[] = [
      { rol: 'usuario', texto: '¿Quién ganó el partido de ayer?' },
      { rol: 'asistente', texto: '…' },
      { rol: 'usuario', texto: 'mi guanábana tiene las hojas feas' },
      { rol: 'asistente', texto: '¿Qué parte?' },
      { rol: 'usuario', texto: 'están como quemadas' },
      { rol: 'asistente', texto: '…' },
    ];
    expect(temaDeConversacion(h, (t) => /hojas|quemad/.test(normalizar(t)))).toBe('mi guanábana tiene las hojas feas. están como quemadas');
    expect(temaDeConversacion(h.slice(0, 2), (t) => /hojas/.test(t))).toBeNull();
  });

  it('el caso real: tras hablar de una ficha de las hojas, «¿pero qué puede ser o qué podría hacer?» responde de esa ficha', async () => {
    const [, r] = await conversar(['¿qué es la antracnosis en las hojas de guanábana?', '¿pero qué puede ser o qué podría hacer?']);
    expect(r.respuesta).not.toMatch(FUERA);
    expect(r.datos_usados.compuerta).toBe('seguimiento');
    expect(r.intencion).toBe('consulta_tecnica');
    expect(r.respuesta).toMatch(/antracnosis/i);
    expect(r.respuesta).toMatch(/manejo|eliminaci|poda/i);
  });

  it('tras describir síntomas sin nombre, responde con lo que encaja y no inventa un tratamiento', async () => {
    const rs = await conversar(['mi guanábana tiene las hojas feas', 'hojas', 'están como quemadas', '¿pero qué puede ser o qué podría hacer?']);
    const r = rs[rs.length - 1];
    expect(r.respuesta).not.toMatch(FUERA);
    expect((r.datos_usados.seguimiento as any).tipo).toBe('sin_sujeto');
    expect(r.respuesta).toMatch(/alternariosis/i);
    expect(r.respuesta).toMatch(/Qué hacer depende de cuál/);
    expect(r.respuesta).not.toMatch(/\b\d+(,\d+)?\s*(ml|cc|g|kg|l)\b/i); // ni una dosis
  });

  it('una pregunta nueva de otro tema sigue siendo de otro tema', async () => {
    const [, r] = await conversar(['¿qué es la antracnosis?', '¿qué puedo hacer con mi novio?']);
    expect(r.intencion).toBe('fuera_de_dominio');
  });
});

describe('b) clima o época: condiciones favorables de las fichas', () => {
  it('lee el clima de la pregunta', () => {
    expect(climaEnPregunta(normalizar('¿qué enfermedad puede causar si llueve una semana entera?'))).toEqual(['lluvia']);
    expect(climaEnPregunta(normalizar('cuando no llueve en verano'))).toEqual(['seco']);
    expect(climaEnPregunta(normalizar('con tanto calor y humedad'))).toEqual(expect.arrayContaining(['calor', 'humedad']));
    expect(pideSanitario(normalizar('qué plaga sale con el calor'))).toBe(true);
    expect(pideSanitario(normalizar('¿cuál es la humedad del lote 1?'))).toBe(false);
  });

  it('el caso real: «¿qué enfermedad puede causar si llueve una semana entera?» lista las fichas de lluvia y humedad', async () => {
    const [r] = await conversar(['¿qué enfermedad puede causar si llueve una semana entera?']);
    expect(r.datos_usados.compuerta).toBe('clima');
    expect(r.respuesta).not.toMatch(/Dónde lo ves/);
    const xs = listados(r.respuesta);
    expect(xs).toEqual(expect.arrayContaining(['Antracnosis', 'Alternariosis']));
    // Solo enfermedades (preguntó por «enfermedad») y todas existen en la guía.
    for (const x of xs) expect(nombresKb.has(normalizar(x))).toBe(true);
    const tipos = xs.map((x) => kb.entidades.find((e) => normalizar(e.nombre) === normalizar(x))!.tipo);
    expect(new Set(tipos)).toEqual(new Set(['ENFERMEDAD']));
    expect(r.respuesta).toMatch(/lluvias frecuentes|precipitaciones/i);
    expect(r.respuesta).toMatch(/ingeniero/);
  });

  it('palabras del campo: «en época seca qué ataca» y «qué plaga sale cuando hace mucho calor»', async () => {
    const [seca] = await conversar(['en época seca qué ataca']);
    expect(listados(seca.respuesta)).toEqual(expect.arrayContaining(['Escama hemisférica']));
    const [calor] = await conversar(['qué plaga sale cuando hace mucho calor']);
    expect(calor.datos_usados.compuerta).toBe('clima');
    for (const x of listados(calor.respuesta)) expect(nombresKb.has(normalizar(x))).toBe(true);
  });

  it('sin el dato no inventa: dice qué sí sabe y recomienda al ingeniero', async () => {
    const [r] = await conversar(['que bicho sale con el frio']);
    expect(listados(r.respuesta)).toEqual([]);
    expect(r.respuesta).toMatch(/No tengo plagas del cultivo cuyas condiciones favorables hablen de frío/);
    expect(r.respuesta).toMatch(/Lo que sí tengo/);
    expect(r.respuesta).toMatch(/ingeniero o el docente/);
  });

  it('lo que no es de guanábana se sigue rechazando, y las lecturas de un lote siguen yendo a los sensores', async () => {
    const [maiz] = await conversar(['¿qué plaga ataca al maíz cuando llueve?']);
    expect(maiz.intencion).toBe('fuera_de_dominio');
    expect(maiz.datos_usados.compuerta).toBe('otro_cultivo');
    const [lote] = await conversar(['¿cuál es la humedad del lote 1?']);
    expect(lote.intencion).toBe('sensores');
  });
});
