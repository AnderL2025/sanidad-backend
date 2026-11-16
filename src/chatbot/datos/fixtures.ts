import { DatosMemoria } from './fuente-datos.memoria';
import { sumarDias } from './fechas';
import { AfectacionInfo, EventoBitacora, Lectura, SensorLecturas } from './tipos';

/**
 * Datos de prueba EN MEMORIA (no se insertan en ninguna base). "Hoy" = 09/11/2026 12:00 (Ecuador).
 * Se usan en las pruebas automáticas y en la evaluación del chatbot.
 */
export const HOY = new Date('2026-11-09T12:00:00-05:00');

/** Lecturas cada 6 horas: `valor(díaIndice, hora)` durante `dias` días que terminan en `hasta`. */
export function lecturas(hasta: string, dias: number, valor: (d: number, h: number) => number, horas = [0, 6, 12, 18]): Lectura[] {
  const out: Lectura[] = [];
  for (let d = 0; d < dias; d++) {
    const dia = sumarDias(hasta, d - dias + 1);
    for (const h of horas) out.push({ valor: Math.round(valor(d, h) * 10) / 10, fecha: `${dia}T${String(h).padStart(2, '0')}:00:00` });
  }
  return out.filter((l) => l.fecha <= `${hasta}T06:00:00` || !l.fecha.startsWith(hasta));
}

let idEv = 1000;
function ev(tipo: EventoBitacora['tipo'], fecha: string, x: Partial<EventoBitacora> = {}): EventoBitacora {
  return { id: idEv++, tipo, fecha: `${fecha}T10:00:00-05:00`, severidad: null, resultado: null, insumo: null, dosis: null, dosisUnidad: null, tareaId: null, observacion: null, estado: 'REGISTRADO', ...x };
}

function af(id: number, loteId: number, planta: string, tipo: string, nombre: string, estado: string, eventos: EventoBitacora[], sev = 'MODERADA'): AfectacionInfo {
  const det = eventos[0];
  return {
    id, loteId, planta, tipo, nombre, nombreCientifico: null, severidadInicial: sev, severidad: sev, estado, estadoRegistro: 'REGISTRADO',
    fechaDeteccion: det.fecha, ultimoResultado: [...eventos].reverse().find((e) => e.resultado)?.resultado ?? null, eventos,
  };
}

function sensor(sensorId: number, loteId: number, tipo: string, unidad: string, min: number | null, max: number | null, l: Lectura[]): SensorLecturas {
  return { sensorId, loteId, dispositivo: `Estación lote ${loteId}`, tipo, unidad, umbralMin: min, umbralMax: max, lecturas: l };
}

export function datosDePrueba(): DatosMemoria {
  return {
    lotes: [
      { id: 1, codigo: 'T001-L1', nombre: 'Lote 1', estado: 'ACTIVO', plantas: 40 },
      { id: 2, codigo: 'T001-L2', nombre: 'Lote 2', estado: 'ACTIVO', plantas: 36 },
      { id: 3, codigo: 'T001-L3', nombre: 'Lote 3', estado: 'ACTIVO', plantas: 30 },
      { id: 4, codigo: 'T001-L4', nombre: 'Lote 4', estado: 'ACTIVO', plantas: 25 },
      { id: 5, codigo: 'T002-L1', nombre: 'Norte A', estado: 'ACTIVO', plantas: 20 },
      { id: 7, codigo: 'T003-L1', nombre: 'Lote 1', estado: 'INACTIVO', plantas: 0 },
    ],
    afectaciones: [
      af(1, 1, 'T001-L1-F03C04', 'ENFERMEDAD', 'Antracnosis', 'EN_SEGUIMIENTO', [
        ev('DETECCION', '2026-10-14', { severidad: 'MODERADA', tareaId: 39 }),
        ev('TRATAMIENTO', '2026-10-20', { insumo: 'Difenoconazol 250 EC', dosis: 0.5, dosisUnidad: 'L/ha', tareaId: 60 }),
        ev('SEGUIMIENTO', '2026-11-04', { resultado: 'MEJORO', severidad: 'LEVE' }),
      ]),
      af(2, 1, 'T001-L1-F02C01', 'PLAGA', 'Perforador del fruto', 'ABIERTA', [ev('DETECCION', '2026-10-28', { severidad: 'LEVE' })], 'LEVE'),
      af(3, 1, 'T001-L1-F01C02', 'ENFERMEDAD', 'Alternariosis', 'RESUELTA', [ev('DETECCION', '2026-09-10'), ev('SEGUIMIENTO', '2026-09-30', { resultado: 'CONTROLADA' })]),
      af(4, 1, 'T001-L1-F05C01', 'ENFERMEDAD', 'Alternariosis', 'ABIERTA', [ev('DETECCION', '2026-11-02')]),
      af(5, 2, 'T001-L2-F01C01', 'ENFERMEDAD', 'Antracnosis', 'ABIERTA', [ev('DETECCION', '2026-11-01')]),
      af(6, 4, 'T001-L4-F02C02', 'ENFERMEDAD', 'Fumagina', 'ABIERTA', [ev('DETECCION', '2026-10-22')]),
      af(7, 4, 'T001-L4-F02C03', 'PLAGA', 'Cochinilla harinosa', 'EN_SEGUIMIENTO', [
        ev('DETECCION', '2026-10-20'),
        ev('TRATAMIENTO', '2026-10-25', { insumo: 'Clorpirifos', dosis: 20, dosisUnidad: 'cc/16 L', tareaId: 70 }),
      ]),
      af(8, 4, 'T001-L4-F04C01', 'ENFERMEDAD', 'Antracnosis', 'ANULADA', [ev('DETECCION', '2026-10-01', { estado: 'ANULADO' })]),
    ],
    tareas: [
      { id: 35, loteId: 1, tipo: 'Control Fitosanitario', appRegistro: 'PRODUCCION', estado: 'FINALIZADA', fechaInicio: '2026-10-08', fechaFinalizacion: '2026-10-08T21:30:00.000Z', observacion: 'Fungicida en plantas enfermas', insumos: [{ nombre: 'Fungicida cúprico', cantidad: 0.25, unidad: 'L' }] },
      { id: 36, loteId: 1, tipo: 'Control Fitosanitario', appRegistro: 'PRODUCCION', estado: 'FINALIZADA', fechaInicio: '2026-10-08', fechaFinalizacion: '2026-10-10T21:30:00.000Z', observacion: 'Fungicida en plantas enfermas', insumos: [{ nombre: 'Fungicida cúprico', cantidad: 0.25, unidad: 'L' }] },
      { id: 39, loteId: 1, tipo: 'Inspeccion Fitosanitaria', appRegistro: 'SANIDAD', estado: 'FINALIZADA', fechaInicio: '2026-10-14', fechaFinalizacion: '2026-10-14T21:30:00.000Z', observacion: 'Inspección fitosanitaria · Lote 1', insumos: [] },
      { id: 60, loteId: 1, tipo: 'Tratamiento Fitosanitario', appRegistro: 'SANIDAD', estado: 'FINALIZADA', fechaInicio: '2026-10-20', fechaFinalizacion: '2026-10-20T21:30:00.000Z', observacion: 'Tratamiento de antracnosis', insumos: [{ nombre: 'Difenoconazol 250 EC', cantidad: 0.5, unidad: 'L' }] },
      { id: 56, loteId: 1, tipo: 'Tratamiento Fitosanitario', appRegistro: 'SANIDAD', estado: 'PENDIENTE', fechaInicio: '2026-10-28', fechaFinalizacion: null, observacion: 'Tratamiento del perforador · T001-L1', insumos: [] },
      { id: 55, loteId: 2, tipo: 'Control Fitosanitario', appRegistro: 'PRODUCCION', estado: 'PENDIENTE', fechaInicio: '2026-11-05', fechaFinalizacion: null, observacion: 'Monitoreo del perforador', insumos: [] },
      { id: 61, loteId: 3, tipo: 'Poda', appRegistro: 'PRODUCCION', estado: 'FINALIZADA', fechaInicio: '2026-10-15', fechaFinalizacion: '2026-10-15T21:30:00.000Z', observacion: 'Poda sanitaria · Lote 3', insumos: [] },
      { id: 62, loteId: 3, tipo: 'Control Fitosanitario', appRegistro: 'PRODUCCION', estado: 'FINALIZADA', fechaInicio: '2026-10-20', fechaFinalizacion: '2026-10-20T21:30:00.000Z', observacion: 'Aplicación de fungicida', insumos: [{ nombre: 'Fungicida cúprico', cantidad: 0.3, unidad: 'L' }] },
      { id: 70, loteId: 4, tipo: 'Control Fitosanitario', appRegistro: 'PRODUCCION', estado: 'FINALIZADA', fechaInicio: '2026-10-25', fechaFinalizacion: '2026-10-25T21:30:00.000Z', observacion: 'Aplicación para cochinilla harinosa', insumos: [{ nombre: 'Clorpirifos', cantidad: 0.2, unidad: 'L' }] },
    ],
    sensores: [
      // Lote 1: datos al día. Humedad > 80 % los últimos 4 días; temperatura en rango; pH sin rango validado.
      sensor(1, 1, 'TEMPERATURA', '°C', 18, 34, lecturas('2026-11-09', 7, (d) => 26 + d * 0.1)),
      sensor(2, 1, 'HUMEDAD', '%', 50, 90, lecturas('2026-11-09', 7, (d) => (d >= 3 ? 84 : 74))),
      sensor(3, 1, 'PH', 'pH', 5.5, 7, lecturas('2026-11-09', 7, () => 5.5)),
      // Lote 4: temperatura alta 3 días; un sensor de humedad sin lecturas.
      sensor(4, 4, 'TEMPERATURA', '°C', 18, 34, lecturas('2026-11-09', 5, (d) => (d >= 2 ? 37 : 30))),
      sensor(5, 4, 'HUMEDAD', '%', 50, 90, []),
      // Norte A: datos viejos (última lectura 26/10/2026).
      sensor(6, 5, 'TEMPERATURA', '°C', 18, 34, lecturas('2026-10-26', 7, () => 27)),
      sensor(7, 5, 'HUMEDAD', '%', 50, 90, lecturas('2026-10-26', 7, () => 78)),
    ],
    productos: ['Fungicida cúprico', 'Insecticida (perforador del fruto)', 'Fundas para embolsado', 'Difenoconazol 250 EC', 'Urea 46%', 'NPK 15-15-15'],
    labores: {
      ok: true,
      labores: [{ id: 56, tipo: 'Tratamiento Fitosanitario', lote: 'Lote 1', estado: 'PENDIENTE', fechaInicio: '2026-10-28', observacion: 'Tratamiento del perforador · T001-L1' }],
    },
  };
}
