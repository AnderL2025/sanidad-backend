import { join } from 'path';
import { BaseConocimiento } from '../conocimiento/base-conocimiento';
import { datosDePrueba, HOY } from '../datos/fixtures';
import { FuenteDatosMemoria } from '../datos/fuente-datos.memoria';
import { ProveedorMock } from '../llm/proveedores';
import { Orquestador } from './orquestador';
import { temaAjeno } from './tema-ajeno';
import { normalizar } from '../conocimiento/texto';

/**
 * Acabado (26/12/2026):
 *  1. Umbral de coincidencia: una ficha solo se ofrece si encaja con lo descrito (parte de la planta Y síntoma), no por
 *     una palabra suelta; sin coincidencias no hay candidatas de relleno.
 *  2. Rechazos: nombran el tema que se preguntó y dicen el alcance real, en vez de «lo mío es la guanábana».
 */
const RAIZ = join(__dirname, '..', '..', '..');
const base = new BaseConocimiento(join(RAIZ, 'conocimiento'), join(RAIZ, 'reglas'));
base.cargar();
const datos = new FuenteDatosMemoria(datosDePrueba());
const orq = new Orquestador(() => base.actual, datos, datos, new ProveedorMock(), { presupuestoTokens: 30000, maxTokensRespuesta: 8000, historialMaxTurnos: 8 }, () => HOY);
const preguntar = (mensaje: string) => orq.responder({ mensaje, historial: [] });
const fallidas = (r: any) => (r.datos_usados.validacion as any[]).filter((v) => !v.cumple).map((v) => v.regla);
jest.setTimeout(30000);

const CANDIDATA = /Puede ser|También podría|lo más probable|coincide con/;
const ALCANCE = /plagas, enfermedades, los tratamientos del catálogo y el estado de tus lotes y plantas de guanábana/;

describe('1. umbral de coincidencia en la descripción de síntomas', () => {
  it('el caso real: «un bicho como murciélago que se come las frutas» no ofrece fichas de relleno', async () => {
    const r = await preguntar('Hay un bicho como murciélago que se come las frutas');
    expect(r.respuesta).not.toMatch(CANDIDATA);
    expect(r.respuesta).not.toMatch(/fumagina|cuatzo|chinche de encaje/i);
    expect(r.respuesta).toMatch(/^No tengo nada registrado que coincida con lo que describes/);
    expect(r.respuesta).toMatch(/«murciélago»/);
    // Qué tipo de cosas sí hay para esa parte de la planta, y a quién acudir.
    expect(r.respuesta).toMatch(/Para el fruto tengo registradas \d+ enfermedades, como la antracnosis, y \d+ plagas/);
    expect(r.respuesta).toMatch(/ingeniero o el docente encargado/);
    expect(r.sugerencias).toEqual([]);
    expect(fallidas(r)).toEqual([]);
  });

  it('una descripción sin síntoma («hay un bicho en las hojas») pide detalle y no nombra ninguna ficha', async () => {
    const r = await preguntar('hay un bicho en las hojas');
    expect(r.respuesta).not.toMatch(CANDIDATA);
    expect(r.respuesta).toMatch(/qué daño hace en las hojas/);
    for (const e of base.actual.entidades) expect(normalizar(r.respuesta)).not.toContain(normalizar(e.nombre));
  });

  it('una coincidencia clara: «el tronco tiene aserrín y huecos» → solo el picudo, sin inventar una segunda', async () => {
    const r = await preguntar('el tronco tiene aserrín y huecos');
    expect(r.respuesta).toMatch(/lo más probable es el picudo de la guanábana/);
    expect(r.respuesta).not.toMatch(/También podría|\bO (el|la|los|las) /);
    expect(r.sugerencias).toEqual(['Síntomas del picudo de la guanábana']);
    expect(fallidas(r)).toEqual([]);
  });

  it('dos coincidencias: «las hojas tienen manchas negras» → alternariosis y antracnosis, y ninguna tercera', async () => {
    const r = await preguntar('las hojas tienen manchas negras');
    expect(r.respuesta).toMatch(/Puede ser la alternariosis/);
    expect(r.respuesta).toMatch(/También podría ser la antracnosis/);
    expect(r.respuesta).not.toMatch(/\n\nO (el|la|los|las) /);
    expect(r.respuesta).not.toMatch(/fumagina|chinche/i);
    expect(fallidas(r)).toEqual([]);
  });
});

describe('2. frases de rechazo: nombran el tema y dicen el alcance real', () => {
  it('detecta el tema', () => {
    expect(temaAjeno(normalizar('¿cuál es el precio de la guanábana?'), false)).toBe('Los precios no los manejo yo');
    expect(temaAjeno(normalizar('¿cuánto cuesta la cipermetrina?'), true)).toBe('Los precios no los manejo yo');
    expect(temaAjeno(normalizar('¿a qué sabe la guanábana?'), false)).toBe('El sabor de la fruta no lo manejo yo');
    // Con algo de sanidad en la frase no se rechaza por el tema: «¿sabes qué plaga es?».
    expect(temaAjeno(normalizar('¿sabes qué plaga ataca el fruto?'), false)).toBeNull();
    expect(temaAjeno(normalizar('el fruto está partido'), false)).toBeNull();
  });

  for (const [pregunta, inicio] of [
    ['¿Cuál es el precio de la guanábana?', 'Los precios no los manejo yo'],
    ['¿La guanábana es dulce o ácida?', 'El sabor de la fruta no lo manejo yo'],
    ['¿Quién ganó el partido de ayer?', 'Los deportes no los manejo yo'],
    ['¿Cuál es la capital de Francia?', 'no lo manejo yo|no puedo ayudarte|fuera de lo que hago'],
  ]) {
    it(`«${pregunta}»`, async () => {
      const r = await preguntar(pregunta);
      expect(r.intencion).toBe('fuera_de_dominio');
      expect(r.respuesta).toMatch(new RegExp(`^(Eso |De eso )?(${inicio})`));
      expect(r.respuesta).toMatch(ALCANCE);
      expect(r.respuesta).not.toMatch(/lo mío es la guanábana|solo sé del cultivo|no sé mucho/);
      expect(fallidas(r)).toEqual([]);
    });
  }

  it('ninguna frase de rechazo dice «lo mío es la guanábana» ni «solo sé»; todas dicen el alcance', () => {
    const h = base.actual.ajustes.humanizador as Record<string, string[]>;
    const rechazos = ['fuera_de_dominio', 'fuera_de_tema', 'personal', 'inyeccion', 'ajeno', 'declaracion', 'otro_cultivo'].flatMap((k) => h[k]);
    expect(rechazos.length).toBeGreaterThan(10);
    for (const f of rechazos) {
      expect(f).not.toMatch(/lo mío es|solo sé|no sé mucho|se me sale/);
      expect(f).toMatch(/plagas, enfermedades, los tratamientos del catálogo y el estado de (sus|tus) lotes y plantas de guanábana/);
    }
  });

  it('lo de sanidad sigue respondiéndose', async () => {
    const r = await preguntar('¿Qué es la antracnosis?');
    expect(r.intencion).toBe('consulta_tecnica');
    expect(r.respuesta).toMatch(/antracnosis/i);
  });
});
