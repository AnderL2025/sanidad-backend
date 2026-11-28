import { join } from 'path';
import { BaseConocimiento, citaPresente } from '../conocimiento/base-conocimiento';
import { compararLotes, resumirLote, tendencias } from './analisis';
import { ConstructorContexto } from './contexto';
import { diaLocal, diasEntre } from './fechas';
import { datosDePrueba, HOY, lecturas } from './fixtures';
import { Aplicacion, aplicacionesDelLote, calcularFrecuencia, compararConGuia } from './frecuencias';
import { FuenteDatosMemoria } from './fuente-datos.memoria';
import { analizarSensor, diasConsecutivos, serieDiaria, tendencia } from './sensores';
import { SensorLecturas } from './tipos';

const RAIZ = join(__dirname, '..', '..', '..');
const kb = new BaseConocimiento(join(RAIZ, 'conocimiento'), join(RAIZ, 'reglas')).cargar();
const UMBRAL: Record<string, [number, number]> = { TEMPERATURA: [18, 34], HUMEDAD: [50, 90], PH: [5.5, 7] };
const sensor = (tipo: string, l: SensorLecturas['lecturas']): SensorLecturas => ({ sensorId: 1, loteId: 1, dispositivo: 'x', tipo, unidad: null, umbralMin: UMBRAL[tipo]?.[0] ?? null, umbralMax: UMBRAL[tipo]?.[1] ?? null, lecturas: l });

describe('fechas (hora de Ecuador)', () => {
  it('agrupa por día local', () => {
    expect(diaLocal('2026-10-08T21:30:00.000Z')).toBe('2026-10-08'); // 16:30 en Ecuador
    expect(diaLocal('2026-10-09T03:00:00.000Z')).toBe('2026-10-08'); // 22:00 del día anterior
    expect(diaLocal('2026-10-26T06:00:00')).toBe('2026-10-26'); // sin zona = hora local
    expect(diasEntre('2026-10-08', '2026-10-20')).toBe(12);
  });
});

describe('sensores', () => {
  it('sin lecturas: no estima nada', () => {
    const a = analizarSensor(sensor('HUMEDAD', []), kb.rangos, HOY);
    expect(a.clasificacion).toBe('sin_datos');
    expect(a.ultima).toBeNull();
    expect(a.valorActual).toBeNull();
  });

  it('datos viejos (más de 2 días): fecha, días de antigüedad y no vigente', () => {
    const a = analizarSensor(sensor('HUMEDAD', lecturas('2026-10-26', 7, () => 78)), kb.rangos, HOY);
    expect(a.vigente).toBe(false);
    expect(a.ultima!.fecha).toBe('2026-10-26T06:00:00');
    expect(a.ultima!.dias).toBe(diasEntre('2026-10-26', HOY));
  });

  it('humedad: se lee como humedad del suelo y se compara solo con el rango configurado (sin regla de hongos)', () => {
    const dentro = analizarSensor(sensor('HUMEDAD', lecturas('2026-11-09', 7, (d) => (d >= 3 ? 84 : 74))), kb.rangos, HOY);
    expect(dentro.nombre).toBe('humedad del suelo');
    expect(dentro.clasificacion).toBe('sin_rango');
    expect(dentro.motivo).toContain('dentro del rango configurado en la granja (de 50 a 90 %)');
    expect(dentro.tendencia).toBe('sube');
    expect(dentro.vigente).toBe(true);
    const alta = analizarSensor(sensor('HUMEDAD', lecturas('2026-11-09', 7, () => 95)), kb.rangos, HOY);
    expect(alta.clasificacion).toBe('desfavorable');
    expect(alta.posicionConfigurado).toBe('alta');
  });

  it('temperatura: ideal de la guía (25 a 28) y aceptable según el rango del sensor (18 a 34)', () => {
    const alta = analizarSensor(sensor('TEMPERATURA', lecturas('2026-11-09', 5, (d) => (d >= 2 ? 37 : 30))), kb.rangos, HOY);
    expect(alta.clasificacion).toBe('critica');
    expect(alta.diasConsecutivosFuera).toBe(3);
    const tibia = analizarSensor(sensor('TEMPERATURA', lecturas('2026-11-09', 5, () => 31.4)), kb.rangos, HOY);
    expect(tibia.clasificacion).toBe('aceptable');
    expect(tibia.motivo).toBe('está algo alta para lo ideal (de 25 a 28 °C), pero dentro del rango configurado en la granja (de 18 a 34 °C)');
    const ok = analizarSensor(sensor('TEMPERATURA', lecturas('2026-11-09', 5, () => 26)), kb.rangos, HOY);
    expect(ok.clasificacion).toBe('favorable');
  });

  it('clasifica la última lectura (la que se muestra), no el promedio del día', () => {
    const a = analizarSensor(sensor('TEMPERATURA', [{ valor: 26, fecha: '2026-11-13T02:00:00' }, { valor: 35, fecha: '2026-11-13T12:00:00' }]), kb.rangos, HOY);
    expect(a.valorActual).toBe(35);
    expect(a.posicionConfigurado).toBe('alta');
  });

  it('estadística de la ventana: mínimo, máximo, promedio y cantidad', () => {
    const a = analizarSensor(sensor('TEMPERATURA', [{ valor: 20, fecha: '2026-11-12T02:00:00' }, { valor: 30, fecha: '2026-11-13T02:00:00' }]), kb.rangos, HOY);
    expect(a.estadistica).toMatchObject({ min: 20, max: 30, promedio: 25, n: 2, desde: '2026-11-12', hasta: '2026-11-13' });
  });

  it('pH y luminosidad: se muestran sin interpretar', () => {
    for (const tipo of ['PH', 'LUMINOSIDAD']) {
      const a = analizarSensor(sensor(tipo, lecturas('2026-11-09', 3, () => 5.5)), kb.rangos, HOY);
      expect(a.clasificacion).toBe('sin_rango');
      expect(a.noInterpretar).toBe(true);
      expect(a.ultima!.valor).toBe(5.5);
    }
  });

  it('serie, tendencia y días consecutivos', () => {
    const s = serieDiaria([
      { valor: 10, fecha: '2026-11-01T00:00:00' },
      { valor: 20, fecha: '2026-11-01T12:00:00' },
      { valor: 30, fecha: '2026-11-03T00:00:00' },
    ]);
    expect(s).toEqual([
      { dia: '2026-11-01', promedio: 15, min: 10, max: 20, n: 2 },
      { dia: '2026-11-03', promedio: 30, min: 30, max: 30, n: 1 },
    ]);
    expect(tendencia(s, 1).tendencia).toBe('sube');
    // El hueco del 02/11 corta la racha.
    expect(diasConsecutivos(s, (d) => d.promedio > 5)).toBe(1);
  });
});

describe('frecuencias', () => {
  const ap = (dia: string, insumo = 'Fungicida cúprico', objetivo: string | null = 'Antracnosis'): Aplicacion => ({ dia, origen: 'tarea', tareaId: null, tipoTarea: 'Control Fitosanitario', insumos: [insumo], observacion: null, objetivo });

  it('calcula fechas, intervalos e intervalo medio', () => {
    const f = calcularFrecuencia([ap('2026-10-01'), ap('2026-10-15'), ap('2026-10-29')], HOY);
    expect(f.intervalos).toEqual([14, 14]);
    expect(f.intervaloMedio).toBe(14);
    expect(f.ultima).toBe('2026-10-29');
    expect(f.diasDesdeUltima).toBe(11);
  });

  it('compara con la guía: cercano, más corto, más largo', () => {
    const cada = (n: number) => calcularFrecuencia([ap('2026-09-01'), ap(diaLocal(new Date(Date.parse('2026-09-01T12:00:00-05:00') + n * 864e5)))], HOY);
    expect(compararConGuia(cada(14), 15)).toBe('similar');
    expect(compararConGuia(cada(5), 15)).toBe('mas_corto');
    expect(compararConGuia(cada(30), 15)).toBe('mas_largo');
  });

  it('sin historial, una sola aplicación y guía sin intervalo', () => {
    expect(compararConGuia(calcularFrecuencia([], HOY), 15)).toBe('sin_historial');
    expect(compararConGuia(calcularFrecuencia([ap('2026-10-01')], HOY), 15)).toBe('una_sola_aplicacion');
    expect(compararConGuia(calcularFrecuencia([ap('2026-10-01'), ap('2026-10-09')], HOY), null)).toBe('sin_intervalo_en_guia');
  });

  it('une tareas y bitácora sin duplicar y marca las tareas que no dicen qué se trataba', () => {
    const d = datosDePrueba();
    const aps = aplicacionesDelLote(d.tareas.filter((t) => t.loteId === 1), d.afectaciones.filter((a) => a.loteId === 1), ['Control Fitosanitario', 'Tratamiento Fitosanitario'], () => null);
    expect(aps.map((a) => a.dia)).toEqual(['2026-10-08', '2026-10-10', '2026-10-20']);
    expect(aps.find((a) => a.tareaId === 60)!.objetivo).toBe('Antracnosis'); // viene de la bitácora
    expect(aps.filter((a) => !a.objetivo)).toHaveLength(2); // "Fungicida en plantas enfermas"
  });

  // DEF-21 (28/11/2026): la labor de tratamiento de Sanidad se reconocía solo por su nombre («Tratamiento
  // Fitosanitario» en reglas/ajustes/frecuencias.json). Ahora cuenta toda labor SANIDAD cuyo tipo gasta insumo.
  it('una labor de Sanidad que gasta insumo cuenta como aplicación aunque su tipo se llame distinto', () => {
    const t = (id: number, tipo: string, consumeInsumos: boolean | undefined) => ({
      id, loteId: 1, tipo, appRegistro: 'SANIDAD', estado: 'FINALIZADA', fechaInicio: '2026-11-0' + id,
      fechaFinalizacion: `2026-11-0${id}T15:00:00.000Z`, observacion: null, insumos: [], consumeInsumos,
    });
    const aps = aplicacionesDelLote([t(1, 'Aplicación de control', true), t(2, 'Inspeccion Fitosanitaria', false), t(3, 'Tratamiento Fitosanitario', undefined)], [], ['Control Fitosanitario'], () => null);
    expect(aps.map((a) => a.tareaId)).toEqual([1]);
  });
});

describe('resúmenes de la bitácora', () => {
  const d = datosDePrueba();
  it('resume el lote: activas, tratamientos, último seguimiento y reincidencias', () => {
    const r = resumirLote(1, d.afectaciones);
    expect(r.activas.map((a) => a.nombre).sort()).toEqual(['Alternariosis', 'Antracnosis', 'Perforador del fruto']);
    expect(r.tratamientos[0]).toMatchObject({ dia: '2026-10-20', insumo: 'Difenoconazol 250 EC', dosis: 0.5 });
    expect(r.ultimoSeguimiento).toMatchObject({ dia: '2026-11-04', resultado: 'MEJORO' });
    expect(r.reincidencias).toEqual([{ nombre: 'Alternariosis', tipo: 'ENFERMEDAD', veces: 2 }]);
  });
  it('compara lotes sin contar anuladas', () => {
    const c = compararLotes(d.afectaciones, d.lotes);
    expect(c[0]).toMatchObject({ loteId: 1, total: 4 });
    expect(c.find((x) => x.loteId === 4)!.total).toBe(2);
    expect(c.some((x) => x.loteId === 7)).toBe(false); // inactivo
  });
  it('cuenta la frecuencia de enfermedades desde una fecha', () => {
    const t = tendencias(d.afectaciones, '2026-01-01', 'ENFERMEDAD');
    // Empate 2–2: desempata por nombre. La anulada del lote 4 no cuenta.
    expect(t.slice(0, 2).map((x) => [x.nombre, x.veces])).toEqual([['Alternariosis', 2], ['Antracnosis', 2]]);
    expect(t.find((x) => x.nombre === 'Fumagina')!.veces).toBe(1);
  });
});

describe('constructor de contexto', () => {
  const lote1 = { id: 1, codigo: 'T001-L1', nombre: 'Lote 1', estado: 'ACTIVO' };

  it('arma afectaciones, frecuencia, sensores y labores del lote', async () => {
    const m = new FuenteDatosMemoria(datosDePrueba());
    const ctx = await new ConstructorContexto(m, m).construir(kb, lote1, { afectaciones: true, tareas: true, frecuencia: { entidad: null }, sensores: true, labores: true }, HOY);
    expect(ctx.resumen!.activas).toHaveLength(3);
    expect(ctx.frecuencia!.total.dias).toEqual(['2026-10-08', '2026-10-10', '2026-10-20']);
    expect(ctx.frecuencia!.sinObjetivo).toBe(2);
    const dif = ctx.frecuencia!.porProducto.find((p) => p.producto === 'Difenoconazol 250 EC')!;
    expect(dif.guia!.intervalo_dias).toBeNull();
    expect(dif.comparacion).toBe('sin_intervalo_en_guia');
    expect(ctx.frecuencia!.porProducto.find((p) => p.producto === 'Fungicida cúprico')!.guia).toBeNull();
    expect(ctx.sensores!.map((s) => s.tipo)).toEqual(['TEMPERATURA', 'HUMEDAD', 'PH']);
    expect(ctx.labores!.labores).toHaveLength(1);
    expect(ctx.avisos).toEqual([]);
  });

  it('si el ERP no responde sigue sin labores y lo avisa', async () => {
    const m = new FuenteDatosMemoria({ ...datosDePrueba(), labores: { ok: false, labores: [] } });
    const ctx = await new ConstructorContexto(m, m).construir(kb, lote1, { labores: true }, HOY);
    expect(ctx.labores!.ok).toBe(false);
    expect(ctx.avisos.join(' ')).toMatch(/labores pendientes/);
  });

  it('si no se puede leer el historial de tareas usa solo la bitácora y lo avisa', async () => {
    const m = new FuenteDatosMemoria({ ...datosDePrueba(), historialFalla: true });
    const ctx = await new ConstructorContexto(m, m).construir(kb, lote1, { frecuencia: { entidad: null } }, HOY);
    expect(ctx.frecuencia!.origen).toBe('bitacora');
    expect(ctx.frecuencia!.total.dias).toEqual(['2026-10-20']);
    expect(ctx.avisos.join(' ')).toMatch(/solo uso los tratamientos/);
  });

  it('detecta un producto prohibido en los registros (discrepancia)', async () => {
    const m = new FuenteDatosMemoria(datosDePrueba());
    const ctx = await new ConstructorContexto(m, m).construir(kb, { id: 4, codigo: 'T001-L4', nombre: 'Lote 4', estado: 'ACTIVO' }, { afectaciones: true, tareas: true }, HOY);
    expect(ctx.discrepancias.join(' ')).toMatch(/Clorpirifos.*prohibido/);
  });

  it('lote sin sensores: lo avisa', async () => {
    const m = new FuenteDatosMemoria(datosDePrueba());
    const ctx = await new ConstructorContexto(m, m).construir(kb, { id: 2, codigo: 'T001-L2', nombre: 'Lote 2', estado: 'ACTIVO' }, { sensores: true }, HOY);
    expect(ctx.sensores).toEqual([]);
    expect(ctx.avisos.join(' ')).toMatch(/no tiene un circuito de sensores/);
  });
});

describe('ajustes de validación', () => {
  it('los productos restringidos citan textualmente 04_PRODUCTOS.md', () => {
    for (const p of kb.ajustes.validacion.productos_restringidos) {
      expect(citaPresente(kb.textos.get(p.fuente)!, p.cita)).toBe(true);
    }
  });
});
