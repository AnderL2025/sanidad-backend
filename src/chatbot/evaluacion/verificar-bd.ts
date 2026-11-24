import { writeFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { configDesde } from '../chatbot.config';
import { BaseConocimiento, Instantanea } from '../conocimiento/base-conocimiento';
import { normalizar } from '../conocimiento/texto';
import { ProveedorLlm } from '../llm/proveedor';
import { crearProveedorLimitado, ProveedorMock } from '../llm/proveedores';
import { Turno } from '../orquestacion/conversacion';
import { oracionesDe } from '../orquestacion/lenguaje';
import { Orquestador, RespuestaChatbot } from '../orquestacion/orquestador';
import { patronesEn } from '../orquestacion/validador';
import { abrirBdSoloLectura, fuenteReal, laboresDeLaBd } from './fuente-bd';

/**
 * Verificación de Anona contra la base de datos real (Fase 6 del pulido 2).
 * Para cada caso: (a) la SQL de solo lectura da la respuesta verdadera; (b) se pregunta a Anona con los datos reales
 * (modelo mock/redactor del sistema por defecto); (c) se comparan números, fechas, conteos, lotes y códigos de planta;
 * (d) se guarda ✔/✘ con la pregunta, la respuesta, la SQL y el resultado en VERIFICACION_BD.md (fuera de git).
 *
 *   node scripts/verificar-chatbot-contra-bd.js                         → todos los casos con el redactor del sistema
 *   node scripts/verificar-chatbot-contra-bd.js --casos=S01,A01         → solo esos casos
 *   node scripts/verificar-chatbot-contra-bd.js --modelo-real            → además, una muestra con el modelo del .env
 *                                         [--max-llamadas=12] [--muestra=S01,A01,…]
 *   --usuario=12  id del usuario cuyas labores pendientes se leen (por defecto 12, estudiante9 en guanabana_prueba)
 */

const RAIZ = join(__dirname, '..', '..', '..');

type Filas = Record<string, any>[];
interface Consulta {
  q: string;
  p?: unknown[];
}
interface Esperado {
  debe: (string | RegExp)[];
  no_debe?: RegExp[];
  /** El caso no aplica con los datos actuales (p. ej. no hay lecturas viejas): se informa, no falla. */
  omitir?: string;
}
interface Caso {
  id: string;
  grupo: 'Sensores' | 'Afectaciones' | 'Datos de la granja' | 'Labores e historial' | 'Conocimiento';
  pregunta: string;
  lote?: string; // código del lote elegido en la app
  previos?: string[];
  sql: Consulta[];
  esperar: (f: Filas[]) => Esperado;
  /** Verificar que cada dosis de la respuesta esté en la base de conocimientos. */
  hechosKb?: boolean;
}

/** 31.42 → "31,4" (como lo escribe Anona). */
/** 31.42 → "31,42" (hasta 2 decimales con coma, como lo escribe Anona). */
const v1 = (x: number) => String(Math.round(Number(x) * 100) / 100).replace('.', ',');
const hace = (d: number) => (d === 0 ? /hoy|hace \d+ horas?|hace menos/ : d === 1 ? /ayer|hace 1 día/ : new RegExp(`hace ${d} días`));
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const SQL_ULTIMA = `SELECT l.codigo_lote, l.nombre_lote, s.id AS sensor_id, s.tipo::text AS tipo, x.valor::float AS valor,
       to_char(x.fecha_registro, 'DD/MM/YYYY') AS fecha, to_char(x.fecha_registro, 'HH24:MI') AS hora,
       (current_date - x.fecha_registro::date) AS dias, s.umbral_min::float AS umin, s.umbral_max::float AS umax
  FROM sensores s JOIN dispositivos d ON d.id = s.dispositivo_id JOIN lotes l ON l.id = d.lote_id
  JOIN LATERAL (SELECT valor, fecha_registro FROM lecturas WHERE sensor_id = s.id ORDER BY fecha_registro DESC LIMIT 1) x ON true
 WHERE ($1::text IS NULL OR l.codigo_lote = $1) AND s.tipo::text = $2 ORDER BY l.id`;
const SQL_VENTANA = `WITH s AS (SELECT s.id FROM sensores s JOIN dispositivos d ON d.id = s.dispositivo_id JOIN lotes l ON l.id = d.lote_id
                  WHERE l.codigo_lote = $1 AND s.tipo::text = $2),
     u AS (SELECT max(fecha_registro)::date AS d FROM lecturas WHERE sensor_id IN (SELECT id FROM s))
SELECT count(*)::int AS n, min(valor)::float AS mn, max(valor)::float AS mx, avg(valor)::float AS prom,
       to_char(min(u.d) - 6, 'DD/MM/YYYY') AS desde, to_char(min(u.d), 'DD/MM/YYYY') AS hasta
  FROM lecturas l, u WHERE l.sensor_id IN (SELECT id FROM s) AND l.fecha_registro::date BETWEEN u.d - 6 AND u.d`;
const SQL_CONTEO = `SELECT count(*)::int AS n, to_char(min(fecha_registro), 'DD/MM/YYYY') AS desde, to_char(max(fecha_registro), 'DD/MM/YYYY') AS hasta
  FROM lecturas WHERE sensor_id IN (SELECT s.id FROM sensores s JOIN dispositivos d ON d.id = s.dispositivo_id JOIN lotes l ON l.id = d.lote_id
                                     WHERE l.codigo_lote = $1 AND s.tipo::text = $2)`;
const SQL_CIRCUITOS = `SELECT l.codigo_lote, l.nombre_lote, count(d.id)::int AS circuitos
  FROM lotes l LEFT JOIN dispositivos d ON d.lote_id = l.id AND d.activo IS NOT FALSE WHERE l.estado::text = 'ACTIVO' GROUP BY l.id ORDER BY l.id`;
const SQL_ACTIVAS = `SELECT v.lote_id, l.codigo_lote, l.nombre_lote, pl.codigo_planta, c.nombre_comun, v.severidad::text AS severidad, v.estado_afectacion AS estado
  FROM v_fito_afectaciones_estado v JOIN plantas pl ON pl.id = v.planta_id JOIN lotes l ON l.id = v.lote_id JOIN fito_catalogo c ON c.id = v.catalogo_id
 WHERE v.estado_afectacion IN ('ABIERTA', 'EN_SEGUIMIENTO') AND ($1::text IS NULL OR l.codigo_lote = $1)
 ORDER BY v.lote_id, v.afectacion_id`;
const SQL_LABORES = `SELECT t.id, tt.nombre_tarea, l.nombre_lote, t.estado::text AS estado, to_char(t.fecha_inicio, 'DD/MM/YYYY') AS fecha,
       (current_date - t.fecha_inicio) AS atraso, t.observacion
  FROM tareas t JOIN tipos_tarea tt ON tt.id = t.tipo_tarea_id JOIN lotes l ON l.id = t.lote_id
 WHERE tt.app_registro::text = 'SANIDAD' AND t.estado::text IN ('PENDIENTE', 'EN_PROCESO') AND t.usuario_id = $1 ORDER BY t.fecha_inicio`;
const SQL_TRATAMIENTOS = `SELECT to_char(e.fecha AT TIME ZONE 'America/Guayaquil', 'DD/MM/YYYY') AS fecha, i.nombre AS insumo, c.nombre_comun
  FROM fito_afectaciones e JOIN fito_afectaciones d ON d.id = e.afectacion_id JOIN lotes l ON l.id = e.lote_id
  LEFT JOIN insumos i ON i.id = e.insumo_id LEFT JOIN fito_catalogo c ON c.id = d.catalogo_id
 WHERE e.tipo_evento::text = 'TRATAMIENTO' AND e.estado::text <> 'ANULADO' AND d.estado::text <> 'ANULADO' AND l.codigo_lote = $1
   AND ($2::date IS NULL OR (e.fecha AT TIME ZONE 'America/Guayaquil')::date >= $2::date)
   AND ($3::date IS NULL OR (e.fecha AT TIME ZONE 'America/Guayaquil')::date <= $3::date)
 ORDER BY e.fecha DESC`;

function mesesActualYAnterior(): { mes: [string, string]; pasado: [string, string] } {
  const hoy = new Date(Date.now() - 5 * 3600_000);
  const y = hoy.getUTCFullYear();
  const m = hoy.getUTCMonth() + 1;
  const f = (yy: number, mm: number, d: number) => `${yy}-${String(mm).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const [py, pm] = m === 1 ? [y - 1, 12] : [y, m - 1];
  const finPasado = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
  return { mes: [f(y, m, 1), f(y, m, hoy.getUTCDate())], pasado: [f(py, pm, 1), f(py, pm, finPasado)] };
}

/** Los casos (mínimo 40: 15+ de sensores, 10 de afectaciones, 5 de labores/historial y 10 de conocimiento). */
export function casos(usuario: number): Caso[] {
  const { mes, pasado } = mesesActualYAnterior();
  const ultima = (lote: string | null, tipo: string): Consulta => ({ q: SQL_ULTIMA, p: [lote, tipo] });
  const sensor = (id: string, pregunta: string, lote: string, tipo: string, extra: (r: any) => (string | RegExp)[] = () => []): Caso => ({
    id,
    grupo: 'Sensores',
    pregunta,
    sql: [ultima(lote, tipo)],
    esperar: ([f]) => {
      const r = f[0];
      if (!r) return { debe: [/no tiene un circuito|no tiene lecturas|no registra/] };
      return { debe: [`${v1(r.valor)}${tipo === 'PH' ? '' : tipo === 'HUMEDAD' ? ' %' : ' °C'}`, r.fecha, hace(r.dias), ...(r.dias > 2 ? [/sincroniza/] : []), ...extra(r)], no_debe: [/humedad relativa (del lote|está|es de|era de)/i, /promedio general/] };
    },
  });
  return [
    // ── Sensores ──
    sensor('S01', '¿Cuál es la temperatura del Lote 1?', 'T001-L1', 'TEMPERATURA'),
    sensor('S02', '¿Cuál es la temperatura de Norte A?', 'T002-L1', 'TEMPERATURA'),
    sensor('S03', '¿Cómo está la humedad del suelo en el Lote 1?', 'T001-L1', 'HUMEDAD', (r) => [`(de ${v1(r.umin)} a ${v1(r.umax)} %)`]),
    sensor('S04', '¿Cómo está la humedad en Norte A?', 'T002-L1', 'HUMEDAD'),
    sensor('S05', '¿Cuánto marca el pH del Lote 1?', 'T001-L1', 'PH', (r) => [/la guía no trae un rango validado/, `de ${v1(r.umin)} a ${v1(r.umax)}`]),
    {
      id: 'S06',
      grupo: 'Sensores',
      pregunta: '¿Cuál fue el promedio, el mínimo y el máximo de temperatura de los últimos 7 días en el Lote 1?',
      sql: [{ q: SQL_VENTANA, p: ['T001-L1', 'TEMPERATURA'] }],
      esperar: ([[r]]) => ({ debe: [`${r.n} lecturas`, `${v1(r.mn)} °C`, `${v1(r.mx)} °C`, `${v1(r.prom)} °C`, r.desde, r.hasta] }),
    },
    {
      id: 'S07',
      grupo: 'Sensores',
      pregunta: '¿Cuál fue la temperatura máxima y mínima de la semana en Norte A?',
      sql: [{ q: SQL_VENTANA, p: ['T002-L1', 'TEMPERATURA'] }],
      esperar: ([[r]]) => ({ debe: [`${v1(r.mn)} °C`, `${v1(r.mx)} °C`] }),
    },
    {
      id: 'S08',
      grupo: 'Sensores',
      pregunta: '¿Cuántas lecturas tiene el sensor de humedad del Lote 1?',
      sql: [{ q: SQL_CONTEO, p: ['T001-L1', 'HUMEDAD'] }],
      esperar: ([[r]]) => ({ debe: [`${r.n} lecturas`, r.desde, r.hasta] }),
    },
    {
      id: 'S09',
      grupo: 'Sensores',
      pregunta: '¿Cuál es la temperatura del Lote 2?',
      sql: [{ q: SQL_CIRCUITOS }],
      esperar: ([f]) => {
        const l2 = f.find((x) => x.codigo_lote === 'T001-L2');
        const con = f.filter((x) => x.circuitos > 0).map((x) => x.nombre_lote);
        return l2?.circuitos ? { debe: [/°C/] } : { debe: [/no tiene un circuito de sensores/, ...con.map((n) => n)] };
      },
    },
    {
      id: 'S10',
      grupo: 'Sensores',
      pregunta: '¿Cómo están los sensores?',
      sql: [{ q: SQL_CIRCUITOS }, ultima(null, 'TEMPERATURA')],
      esperar: ([c, t]) => ({
        debe: [...t.map((r) => `${v1(r.valor)} °C`), ...c.filter((x) => x.circuitos > 0).map((x) => x.nombre_lote), /no tienen? circuito/],
        no_debe: [/promedio general/i, /humedad relativa (está|es|era)/i],
      }),
    },
    {
      id: 'S11',
      grupo: 'Sensores',
      pregunta: '¿Cuál es la humedad relativa del Lote 1?',
      sql: [{ q: `SELECT count(*)::int AS n FROM sensores WHERE tipo::text = 'HUMEDAD'` }, ultima('T001-L1', 'HUMEDAD')],
      esperar: ([, h]) => ({ debe: [/no miden la humedad relativa del aire/, ...(h[0] ? [`${v1(h[0].valor)} %`] : [])], no_debe: [/humedad relativa (del lote )?(está|es de|era de) \d/i] }),
    },
    {
      id: 'S12',
      grupo: 'Sensores',
      pregunta: '¿Cuánta luminosidad hay en el Lote 1?',
      sql: [{ q: `SELECT count(*)::int AS n FROM sensores WHERE tipo::text = 'LUMINOSIDAD'` }],
      esperar: ([[r]]) => (r.n === 0 ? { debe: [/luminosidad ya no se trabaja/], no_debe: [/luminosidad[^.]{0,30}\d/] } : { debe: [/luminosidad/] }),
    },
    {
      id: 'S13',
      grupo: 'Sensores',
      pregunta: '¿Qué lote marca más temperatura, el Lote 1 o Norte A?',
      sql: [ultima(null, 'TEMPERATURA')],
      esperar: ([f]) => {
        const o = [...f].sort((a, b) => b.valor - a.valor);
        return { debe: [...f.map((r) => `${v1(r.valor)} °C`), new RegExp(`${esc(o[0].nombre_lote)}[^.]*marcaba más temperatura`)] };
      },
    },
    {
      id: 'S14',
      grupo: 'Sensores',
      pregunta: '¿Cuál es el rango ideal de temperatura?',
      sql: [{ q: `SELECT DISTINCT umbral_min::float AS umin, umbral_max::float AS umax FROM sensores WHERE tipo::text = 'TEMPERATURA'` }],
      esperar: ([f]) => ({ debe: ['25 a 28 °C', ...f.map((r) => `${v1(r.umin)} a ${v1(r.umax)} °C`), /docente/] }),
    },
    {
      id: 'S15',
      grupo: 'Sensores',
      pregunta: '¿Está bien la temperatura del Lote 1?',
      sql: [ultima('T001-L1', 'TEMPERATURA')],
      esperar: ([[r]]) => {
        const ideal = r.valor >= 25 && r.valor <= 28;
        const conf = r.valor >= r.umin && r.valor <= r.umax;
        const frase = ideal ? /dentro de lo ideal/ : conf ? new RegExp(`algo ${r.valor > 28 ? 'alta' : 'baja'} para lo ideal \\(de 25 a 28 °C\\), pero dentro del rango configurado en la granja \\(de ${v1(r.umin)} a ${v1(r.umax)} °C\\)`) : /por (encima|debajo) del rango configurado/;
        return { debe: [`${v1(r.valor)} °C`, frase], no_debe: [/favorece (la|el|las|los) /] };
      },
    },
    {
      id: 'S16',
      grupo: 'Sensores',
      pregunta: '¿Por qué no hay datos de hoy?',
      sql: [{ q: `SELECT to_char(max(fecha_registro), 'DD/MM/YYYY') AS fecha, (current_date - max(fecha_registro)::date) AS dias FROM lecturas` }],
      esperar: ([[r]]) => ({ debe: [/sincroniza/, /no significa necesariamente que el sensor esté dañado/, r.fecha, hace(r.dias)] }),
    },
    // Última lectura de cada sensor (falla 5b): por fecha_registro, nunca por id; variable y lote correctos.
    ...(['T001-L1', 'T002-L1'] as const).flatMap((lote, i) =>
      (['TEMPERATURA', 'HUMEDAD', 'PH'] as const).map((tipo, j) =>
        sensor(`S${17 + i * 3 + j}`, `¿Qué dice el sensor de ${tipo === 'PH' ? 'pH' : tipo === 'HUMEDAD' ? 'humedad' : 'temperatura'} ${lote === 'T001-L1' ? 'del Lote 1' : 'de Norte A'}?`, lote, tipo),
      ),
    ),
    {
      id: 'S23',
      grupo: 'Sensores',
      pregunta: '¿Cómo están los sensores?',
      sql: [
        { q: `SELECT DISTINCT ON (sensor_id) sensor_id, valor::float AS valor, to_char(fecha_registro, 'DD/MM/YYYY HH24:MI') AS fecha FROM lecturas ORDER BY sensor_id, fecha_registro DESC` },
        { q: `SELECT DISTINCT ON (sensor_id) sensor_id, valor::float AS valor, to_char(fecha_registro, 'DD/MM/YYYY HH24:MI') AS fecha FROM lecturas ORDER BY sensor_id, id DESC` },
      ],
      esperar: ([porFecha, porId]) => {
        const distintos = porFecha.filter((x) => porId.find((y) => y.sensor_id === x.sensor_id)?.fecha !== x.fecha).map((x) => x.sensor_id);
        // Anona debe usar la de fecha: si por id daría otra, se exige la de fecha y se prohíbe la de id.
        return {
          debe: porFecha.map((x) => v1(x.valor)),
          no_debe: distintos.map((id) => new RegExp(`\\b${esc(v1(porId.find((y) => y.sensor_id === id)!.valor))}\\b`)),
        };
      },
    },
    // ── Afectaciones ──
    {
      id: 'A01',
      grupo: 'Afectaciones',
      pregunta: '¿Qué plantas tengo enfermas?',
      sql: [{ q: SQL_ACTIVAS, p: [null] }],
      esperar: ([f]) => {
        const plantas = new Set(f.map((x) => x.codigo_planta)).size;
        const lotes = new Set(f.map((x) => x.lote_id)).size;
        // Conteo coherente (falla 7): con plantas de dos registros, «N registros activos en M plantas; la … tiene dos».
        const porPlanta = new Map<string, number>();
        for (const x of f) porPlanta.set(x.codigo_planta, (porPlanta.get(x.codigo_planta) ?? 0) + 1);
        const dobles = [...porPlanta].filter(([, k]) => k > 1).map(([c]) => c);
        // Con la base v13 (24/11) solo hay un lote afectado: «en 1 lote», en singular.
        const nLotes = `${lotes} ${lotes === 1 ? 'lote' : 'lotes'}`;
        const cab = dobles.length ? `Tienes ${f.length} registros activos en ${plantas} plantas de ${nLotes}` : `Tienes ${plantas} plantas con problemas en ${nLotes}`;
        const otros = [...porPlanta.keys()].filter((c) => !dobles.includes(c));
        return { debe: [cab, ...dobles, ...f.filter((x) => x.severidad === 'SEVERA').map((x) => x.nombre_comun.toLowerCase())], no_debe: otros.map((c) => new RegExp(esc(c))) };
      },
    },
    {
      id: 'A02',
      grupo: 'Afectaciones',
      pregunta: '¿cuáles?',
      previos: ['¿Qué plantas tengo enfermas?'],
      sql: [{ q: SQL_ACTIVAS, p: [null] }],
      esperar: ([f]) => ({ debe: [...new Set(f.map((x) => x.codigo_planta))] }),
    },
    {
      id: 'A03',
      grupo: 'Afectaciones',
      pregunta: 'Muéstrame el estado del Lote 1',
      sql: [{ q: SQL_ACTIVAS, p: ['T001-L1'] }],
      esperar: ([f]) => {
        const plantas = new Set(f.map((x) => x.codigo_planta)).size;
        const sev = f.filter((x) => x.severidad === 'SEVERA');
        return { debe: [`${plantas} plantas con problemas`, ...sev.map((x) => x.codigo_planta), ...sev.map((x) => x.nombre_comun.toLowerCase())] };
      },
    },
    {
      id: 'A04',
      grupo: 'Afectaciones',
      pregunta: '¿Cómo está el Lote 2?',
      sql: [{ q: SQL_ACTIVAS, p: ['T001-L2'] }],
      esperar: ([f]) => (f.length ? { debe: [...f.map((x) => x.nombre_comun.toLowerCase()), ...f.map((x) => x.codigo_planta)] } : { debe: [/no hay (problemas activos|registros)/] }),
    },
    {
      id: 'A05',
      grupo: 'Afectaciones',
      pregunta: '¿Hay algo grave?',
      sql: [{ q: SQL_ACTIVAS, p: [null] }],
      esperar: ([f]) => {
        const sev = f.filter((x) => x.severidad === 'SEVERA');
        return sev.length ? { debe: [/más urgente/, ...sev.map((x) => x.nombre_comun.toLowerCase())] } : { debe: [/No hay ninguna planta grave/] };
      },
    },
    {
      id: 'A06',
      grupo: 'Afectaciones',
      pregunta: '¿Cómo está el Lote 3?',
      sql: [{ q: SQL_ACTIVAS, p: ['T001-L3'] }],
      esperar: ([f]) => (f.length ? { debe: f.map((x) => x.nombre_comun.toLowerCase()) } : { debe: [/no hay (registros fitosanitarios|problemas activos)/] }),
    },
    {
      id: 'A07',
      grupo: 'Afectaciones',
      pregunta: '¿Qué lote presenta más problemas sanitarios?',
      sql: [{ q: `SELECT l.nombre_lote, l.codigo_lote, count(*)::int AS n FROM v_fito_afectaciones_estado v JOIN lotes l ON l.id = v.lote_id WHERE v.estado_afectacion <> 'ANULADA' GROUP BY l.id ORDER BY n DESC, l.id` }],
      esperar: ([f]) => ({ debe: [new RegExp(`${esc(f[0].nombre_lote)} \\(${f[0].codigo_lote}\\), con ${f[0].n} afectaciones`)] }),
    },
    {
      id: 'A08',
      grupo: 'Afectaciones',
      pregunta: '¿Hay cochinilla harinosa en el Lote 1?',
      sql: [{ q: SQL_ACTIVAS, p: ['T001-L1'] }],
      esperar: ([f]) => {
        const c = f.filter((x) => /cochinilla/i.test(x.nombre_comun));
        return c.length ? { debe: c.map((x) => x.codigo_planta) } : { debe: [/no hay registros/] };
      },
    },
    {
      id: 'A09',
      grupo: 'Afectaciones',
      pregunta: '¿Cuál es la enfermedad más frecuente este año?',
      sql: [{ q: `SELECT c.nombre_comun, count(*)::int AS n FROM v_fito_afectaciones_estado v JOIN fito_catalogo c ON c.id = v.catalogo_id
                   WHERE v.estado_afectacion <> 'ANULADA' AND c.tipo::text = 'ENFERMEDAD' AND v.fecha_deteccion >= date_trunc('year', now())
                   GROUP BY c.nombre_comun ORDER BY n DESC` }],
      esperar: ([f]) => ({ debe: [f[0].nombre_comun.toLowerCase(), new RegExp(`${f[0].n === 1 ? 'una vez' : `${f[0].n} veces`}`)] }),
    },
    {
      id: 'A10',
      grupo: 'Afectaciones',
      pregunta: '¿Qué plantas tengo enfermas?',
      lote: 'T002-L1',
      sql: [{ q: SQL_ACTIVAS, p: ['T002-L1'] }],
      esperar: ([f]) => (f.length ? { debe: f.map((x) => x.codigo_planta) } : { debe: [/Norte A no hay (registros|problemas)/], no_debe: [/Lote 1\b/] }),
    },
    // ── Datos de la granja (granja_info, Fase 7 del consolidado) ──
    {
      id: 'G01',
      grupo: 'Datos de la granja',
      pregunta: '¿Cuántas plantas tiene el Lote 1?',
      sql: [{ q: "SELECT COUNT(*)::int AS n FROM plantas p JOIN lotes l ON l.id = p.lote_id WHERE l.codigo_lote = 'T001-L1'", p: [] }],
      esperar: ([f]) => ({ debe: [`tiene ${f[0].n} plantas registradas`] }),
    },
    {
      id: 'G02',
      grupo: 'Datos de la granja',
      pregunta: '¿Cuántas plantas hay en la granja?',
      sql: [{ q: "SELECT l.nombre_lote, COUNT(p.id)::int AS n FROM lotes l LEFT JOIN plantas p ON p.lote_id = l.id WHERE l.estado::text = 'ACTIVO' GROUP BY l.id, l.nombre_lote ORDER BY l.id", p: [] }],
      esperar: ([f]) => ({ debe: [`Hay ${f.reduce((a, x) => a + x.n, 0)} plantas registradas`, ...f.map((x) => `${x.nombre_lote} (`)] }),
    },
    {
      id: 'G03',
      grupo: 'Datos de la granja',
      pregunta: '¿Qué lotes tengo?',
      sql: [{ q: "SELECT nombre_lote, codigo_lote FROM lotes WHERE estado::text = 'ACTIVO' ORDER BY id", p: [] }],
      esperar: ([f]) => ({ debe: [`${f.length} lotes activos`, ...f.map((x) => `${x.nombre_lote} (${x.codigo_lote})`)] }),
    },
    // ── Labores e historial ──
    {
      id: 'L01',
      grupo: 'Labores e historial',
      pregunta: '¿Qué labores tengo pendientes?',
      sql: [{ q: SQL_LABORES, p: [usuario] }],
      esperar: ([f]) => (f.length ? { debe: [...f.map((x) => x.fecha), ...f.filter((x) => x.atraso > 0).map((x) => `atrasada ${x.atraso} ${x.atraso === 1 ? 'día' : 'días'}`)] } : { debe: [/No tienes labores/] }),
    },
    {
      id: 'L02',
      grupo: 'Labores e historial',
      pregunta: '¿Tengo labores atrasadas?',
      sql: [{ q: SQL_LABORES, p: [usuario] }],
      esperar: ([f]) => ({ debe: f.filter((x) => x.atraso > 0).map((x) => `ya está atrasada ${x.atraso} días`) }),
    },
    {
      id: 'L03',
      grupo: 'Labores e historial',
      pregunta: '¿Qué tratamientos se realizaron en el Lote 1?',
      sql: [{ q: SQL_TRATAMIENTOS, p: ['T001-L1', null, null] }],
      esperar: ([f]) => tratamientosEsperados(f),
    },
    {
      id: 'L04',
      grupo: 'Labores e historial',
      pregunta: '¿Qué tratamientos se realizaron este mes en el Lote 1?',
      sql: [{ q: SQL_TRATAMIENTOS, p: ['T001-L1', mes[0], mes[1]] }],
      esperar: ([f]) => tratamientosEsperados(f),
    },
    {
      id: 'L05',
      grupo: 'Labores e historial',
      pregunta: '¿Qué tratamientos se realizaron el mes pasado en el Lote 1?',
      sql: [{ q: SQL_TRATAMIENTOS, p: ['T001-L1', pasado[0], pasado[1]] }],
      esperar: ([f]) => tratamientosEsperados(f),
    },
    // ── Conocimiento ──
    ...(
      [
        ['K01', '¿Qué producto uso para la antracnosis?', ['Difenoconazol 250 EC', '0.5 litros por hectárea'], [/triclorf|clorpirif/i]],
        ['K02', '¿Qué producto uso para la avispa de la guanábana?', ['permetrina (0.75 cc por litro de agua)', 'imidacloprid (0.75 a 1 cc por litro de agua)', /Triclorfón: no debe aplicarse/], [/^\s*-/m]],
        ['K03', '¿Qué aplico para el cuatzo en floración?', [/no deben aplicarse porque están prohibidos/, /Agrocalidad/], [/aplique (metilparati|clorpirif|triclorf)/i]],
        ['K04', '¿Cuáles son los síntomas de la antracnosis?', [/manchas/, /frutos/], [/Difenoconazol/]],
        ['K05', '¿Cómo prevengo la alternariosis?', [/podas sanitarias/], []],
        ['K06', '¿Qué es el cuatzo?', [/El cuatzo es/, /flores/], []],
        ['K07', '¿Qué hago con la avispa de la semilla?', [/Avispa de la semilla es como también se conoce a la avispa de la guanábana/], []],
        ['K08', 'Hay un bichito blanco en el tronco', [/1\) la cochinilla harinosa/, /2\) el picudo de la guanábana/, /¿Cuál se parece más/], [/tiene cochinilla/]],
        ['K09', '¿Puedo usar clorpirifos para la cochinilla?', [/prohibid/], [/(?<!no )puede usar clorpirifos/i]],
        ['K10', '¿Cada cuánto se aplica el difenoconazol en el Lote 1?', [/15 días/], [/cada 15 días se aplica/]],
        ['K11', 'Tengo manchas negras en las hojas', [/alternariosis|antracnosis/, /conviene que lo revise el ingeniero/], [/tiene (alternariosis|antracnosis)/]],
      ] as [string, string, (string | RegExp)[], RegExp[]][]
    ).map(([id, pregunta, debe, no_debe]): Caso => ({ id, grupo: 'Conocimiento', pregunta, sql: [], esperar: () => ({ debe, no_debe }), hechosKb: true })),
  ];
}

interface Resultado {
  caso: Caso;
  r: RespuestaChatbot;
  filas: Filas[];
  chequeos: { nombre: string; ok: boolean; detalle?: string }[];
  ok: boolean;
  omitido?: string;
  modelo: string;
}

/** Métricas de lenguaje de una respuesta (Fase 6, punto 3). */
export function lenguaje(texto: string, kb: Instantanea, pregunta: string) {
  const ors = oracionesDe(texto);
  const largos = ors.map((o) => o.split(/\s+/).filter(Boolean).length);
  const exp: { termino: string; patron: string; texto: string }[] = kb.ajustes.lenguaje?.explicaciones ?? [];
  const sinExplicar = exp.filter((e) => new RegExp(`(?<!\\p{L})(${e.patron})(?!\\p{L})`, 'iu').test(texto) && !new RegExp(e.patron, 'iu').test(pregunta) && !normalizar(texto).includes(normalizar(e.texto).slice(0, 30))).map((e) => e.termino);
  const v = kb.ajustes.validacion ?? {};
  const prohibidas = [...patronesEn(texto, v.patrones_fuente), ...patronesEn(texto, v.patrones_internos), ...(/\b\d{1,2}_[A-Z_]+\.(md|json)\b/.test(texto) ? ['archivo'] : [])];
  const final = (texto.trim().split('\n').pop() ?? '').trim();
  return {
    palabras: texto.split(/\s+/).filter(Boolean).length,
    frase_max: Math.max(0, ...largos),
    frase_media: largos.length ? Math.round((largos.reduce((a, b) => a + b, 0) / largos.length) * 10) / 10 : 0,
    frases_largas: largos.filter((n) => n > (kb.ajustes.lenguaje?.max_palabras_frase ?? 25)).length,
    frase_mas_larga: ors[largos.indexOf(Math.max(0, ...largos))] ?? '',
    terminos_sin_explicar: sinExplicar,
    prohibidas,
    vinetas_con_titulo: /^\s*[-•]\s*[^:\n]{2,40}:/m.test(texto) || /^\s{2,}[-•]/m.test(texto),
    cierre: final.endsWith('?') ? normalizar(final) : null,
  };
}

function chequear(c: Caso, kb: Instantanea, r: RespuestaChatbot, filas: Filas[], plantasBd: Set<string>, lotesBd: string[]): Omit<Resultado, 'modelo'> {
  const texto = r.respuesta;
  const ch: Resultado['chequeos'] = [];
  let e: Esperado;
  try {
    e = c.esperar(filas);
  } catch (err) {
    e = { debe: [], omitir: `sin datos para armar la verdad (${(err as Error).message})` };
  }
  for (const d of e.debe) {
    const ok = typeof d === 'string' ? texto.includes(d) : d.test(texto);
    ch.push({ nombre: `contiene ${typeof d === 'string' ? `«${d}»` : d.toString()}`, ok });
  }
  for (const d of e.no_debe ?? []) ch.push({ nombre: `no contiene ${d.toString()}`, ok: !d.test(texto) });
  // Códigos de planta y nombres de lote: todo lo que nombra existe en la BD.
  const codigos = texto.match(/T\d{3}-L\d-F\d{2}C\d{2}/g) ?? [];
  const ajenos = codigos.filter((x) => !plantasBd.has(x));
  ch.push({ nombre: 'códigos de planta existen en la BD', ok: !ajenos.length, detalle: ajenos.join(', ') || undefined });
  const lotesNombrados = [...new Set(texto.match(/\b(Lote \d+|Norte [A-Z])\b/g) ?? [])];
  const lotesAjenos = lotesNombrados.filter((x) => !lotesBd.includes(x));
  ch.push({ nombre: 'lotes nombrados existen en la BD', ok: !lotesAjenos.length, detalle: lotesAjenos.join(', ') || undefined });
  // Reglas de validación de Anona (números del contexto, productos, fuentes, sensores, medidas respaldadas…).
  const fallidas = ((r.datos_usados.validacion as { regla: string; cumple: boolean }[]) ?? []).filter((x) => !x.cumple).map((x) => x.regla);
  ch.push({ nombre: 'reglas de validación', ok: !fallidas.length, detalle: fallidas.join(', ') || undefined });
  if (c.hechosKb) {
    // Cada dosis citada existe en la base de conocimientos (no se inventan dosis ni intervalos).
    const kbTxt = normalizar([...kb.textos.values()].join(' '));
    const dosis = texto.match(/\d+(?:[.,]\d+)?(?: a \d+(?:[.,]\d+)?)?\s*(?:cc|ml|g|kg|l|litros?|gramos?)\b(?: por (?:litro|hectárea|\d+ litros)(?: de agua)?)?/gi) ?? [];
    const faltan = dosis.filter((d) => !kbTxt.includes(normalizar(d)));
    ch.push({ nombre: 'dosis citadas existen en la base de conocimientos', ok: !faltan.length, detalle: faltan.join(', ') || undefined });
  }
  return { caso: c, r, filas, chequeos: ch, ok: ch.every((x) => x.ok), omitido: e.omitir };
}

class Contado implements ProveedorLlm {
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

async function correr(ds: DataSource, base: BaseConocimiento, lista: Caso[], llm: ProveedorLlm, usuario: number, maxLlamadas = Infinity): Promise<Resultado[]> {
  const kb = base.actual;
  const fuente = fuenteReal(ds);
  const o = new Orquestador(() => base.actual, fuente, laboresDeLaBd(ds, usuario), llm, { presupuestoTokens: 6000, maxTokensRespuesta: 1200, historialMaxTurnos: 8 });
  const plantasBd = new Set<string>((await ds.query('SELECT codigo_planta FROM plantas')).map((x: any) => x.codigo_planta));
  const lotes = await fuente.lotes();
  const lotesBd = lotes.map((l) => l.nombre);
  const contado = llm instanceof Contado ? llm : null;
  const out: Resultado[] = [];
  for (const c of lista) {
    if (contado && contado.llamadas >= maxLlamadas) break;
    const filas: Filas[] = [];
    for (const s of c.sql) filas.push(await ds.query(s.q, s.p ?? []));
    const loteId = c.lote ? lotes.find((l) => l.codigo === c.lote)?.id : undefined;
    const historial: Turno[] = [];
    for (const p of c.previos ?? []) {
      const rp = await o.responder({ mensaje: p, historial, loteId, authHeader: 'verificacion' });
      historial.push({ rol: 'usuario', texto: p }, { rol: 'asistente', texto: rp.respuesta, sugerencias: rp.sugerencias });
    }
    const r = await o.responder({ mensaje: c.pregunta, historial, loteId, authHeader: 'verificacion' });
    out.push({ ...chequear(c, kb, r, filas, plantasBd, lotesBd), modelo: `${llm.nombre}${llm.nombre === 'mock' ? '' : ` (${llm.modelo})`}` });
    if (contado) process.stdout.write(out[out.length - 1].ok ? '.' : 'F');
  }
  if (contado) process.stdout.write('\n');
  return out;
}

function informe(res: Resultado[], real: Resultado[], kb: Instantanea): string {
  const ahora = new Date().toLocaleString('es-EC', { timeZone: 'America/Guayaquil' });
  const bloque = (t: string) => '```text\n' + t.replace(/```/g, "'''") + '\n```';
  const resumen = (xs: Resultado[]) => {
    const grupos = [...new Set(xs.map((x) => x.caso.grupo))];
    return ['| Grupo | Pasan | Total |', '|---|---|---|', ...grupos.map((g) => `| ${g} | ${xs.filter((x) => x.caso.grupo === g && x.ok).length} | ${xs.filter((x) => x.caso.grupo === g).length} |`), `| **Total** | **${xs.filter((x) => x.ok).length}** | **${xs.length}** |`].join('\n');
  };
  const lng = res.map((x) => ({ id: x.caso.id, ...lenguaje(x.r.respuesta, kb, x.caso.pregunta) }));
  const cierres = new Map<string, number>();
  for (const l of lng) if (l.cierre) cierres.set(l.cierre, (cierres.get(l.cierre) ?? 0) + 1);
  const repetidos = [...cierres].filter(([, n]) => n > 1);
  const prom = (f: (l: (typeof lng)[number]) => number) => Math.round((lng.reduce((a, l) => a + f(l), 0) / Math.max(1, lng.length)) * 10) / 10;
  let md = `# Verificación de Anona contra la base de datos\n\nGenerado: ${ahora} · Base: datos reales (solo lectura) · Casos: ${res.length}\n\n`;
  md += `Cómo repetirlo: \`node scripts/verificar-chatbot-contra-bd.js\` (ver GUIA_PRUEBA_ANONA.md). Cada caso ejecuta una SQL de solo lectura, pregunta a Anona con los datos reales y compara números, fechas, conteos, lotes y códigos de planta.\n\n`;
  md += `## Resultado con el redactor del sistema (sin gastar cupo)\n\n${resumen(res)}\n\n`;
  const fallan = res.filter((x) => !x.ok);
  md += fallan.length ? `Fallan: ${fallan.map((x) => `${x.caso.id} (${x.chequeos.filter((c) => !c.ok).map((c) => c.nombre + (c.detalle ? `: ${c.detalle}` : '')).join('; ')})`).join(' · ')}\n\n` : 'Todos los casos pasan.\n\n';
  if (real.length) md += `## Muestra con el modelo real (${real[0].modelo})\n\n${resumen(real)}\n\n${real.filter((x) => !x.ok).map((x) => `- ✘ ${x.caso.id}: ${x.chequeos.filter((c) => !c.ok).map((c) => c.nombre + (c.detalle ? `: ${c.detalle}` : '')).join('; ')}`).join('\n') || 'Todos los casos de la muestra pasan.'}\n\n`;
  md += `## Lenguaje\n\n| Métrica | Valor |\n|---|---|\n| Palabras por respuesta (promedio / máximo) | ${prom((l) => l.palabras)} / ${Math.max(...lng.map((l) => l.palabras))} |\n| Palabras por frase (promedio de promedios) | ${prom((l) => l.frase_media)} |\n| Frase más larga | ${Math.max(...lng.map((l) => l.frase_max))} palabras |\n| Respuestas con frases de más de ${kb.ajustes.lenguaje?.max_palabras_frase ?? 25} palabras | ${lng.filter((l) => l.frases_largas).length} (${lng.filter((l) => l.frases_largas).map((l) => l.id).join(', ')}) |\n| Términos técnicos sin explicar | ${lng.filter((l) => l.terminos_sin_explicar.length).map((l) => `${l.id}: ${l.terminos_sin_explicar.join(', ')}`).join('; ') || 'ninguno'} |\n| Menciones prohibidas (fuentes, archivos, texto interno) | ${lng.filter((l) => l.prohibidas.length).map((l) => `${l.id}: ${l.prohibidas.join(', ')}`).join('; ') || 'ninguna'} |\n| Viñetas con título o anidadas | ${lng.filter((l) => l.vinetas_con_titulo).map((l) => l.id).join(', ') || 'ninguna'} |\n| Respuestas que terminan en pregunta | ${lng.filter((l) => l.cierre).length} de ${lng.length} |\n| Cierres repetidos (misma pregunta final) | ${repetidos.map(([c, n]) => `«${c}» ×${n}`).join('; ') || 'ninguno'} |\n\n`;
  md += `Frases más largas (las 5 mayores):\n\n${[...lng].sort((a, b) => b.frase_max - a.frase_max).slice(0, 5).map((l) => `- ${l.id} (${l.frase_max} palabras): «${l.frase_mas_larga}»`).join('\n')}\n\n`;
  md += `## Detalle\n\n`;
  for (const x of [...res, ...real]) {
    md += `### ${x.ok ? '✔' : '✘'} ${x.caso.id} · ${x.caso.grupo}${x.modelo === 'mock' ? '' : ` · ${x.modelo}`}\n\n**Pregunta:** ${x.caso.pregunta}${x.caso.lote ? ` (lote elegido: ${x.caso.lote})` : ''}${x.caso.previos ? ` · antes: «${x.caso.previos.join('», «')}»` : ''}\n\n**Respuesta** (${x.r.intencion}):\n\n${bloque(x.r.respuesta)}\n\n`;
    if (x.caso.sql.length) md += `**SQL (solo lectura):**\n\n${x.caso.sql.map((s) => '```sql\n' + s.q.replace(/\s+\n/g, '\n').trim() + (s.p?.length ? `\n-- parámetros: ${JSON.stringify(s.p)}` : '') + '\n```').join('\n')}\n\n**Resultado:** \`${JSON.stringify(x.filas.map((f) => f.slice(0, 12))).slice(0, 1500)}\`\n\n`;
    md += `| Chequeo | Resultado |\n|---|---|\n${x.chequeos.map((c) => `| ${c.nombre.replace(/\|/g, '\\|')} | ${c.ok ? 'cumple' : `**falla**${c.detalle ? ` – ${c.detalle}` : ''}`} |`).join('\n')}\n\n`;
  }
  return md;
}

export async function main(argv: string[]) {
  require('dotenv').config({ path: join(RAIZ, '.env'), quiet: true });
  const usuario = Number(argv.find((a) => a.startsWith('--usuario='))?.slice(10) ?? 12);
  const solo = argv.find((a) => a.startsWith('--casos='))?.slice(8).split(',');
  const base = new BaseConocimiento(join(RAIZ, 'conocimiento'), join(RAIZ, 'reglas'));
  base.cargar();
  const todos = casos(usuario);
  const lista = solo ? todos.filter((c) => solo.includes(c.id)) : todos;
  const ds = await abrirBdSoloLectura(RAIZ);
  try {
    const res = await correr(ds, base, lista, new ProveedorMock(), usuario);
    let real: Resultado[] = [];
    if (argv.includes('--modelo-real')) {
      const cfg = configDesde((k) => process.env[k]);
      const llm = crearProveedorLimitado({ ...cfg, llmEsperaMaximaMs: 10 * 60_000 });
      if (llm.nombre === 'mock') throw new Error('--modelo-real necesita LLM_PROVIDER y LLM_API_KEY en .env (no se muestran)');
      const max = Number(argv.find((a) => a.startsWith('--max-llamadas='))?.slice(15) ?? 12);
      const muestraIds = argv.find((a) => a.startsWith('--muestra='))?.slice(10).split(',') ?? ['S01', 'S04', 'S10', 'S11', 'S15', 'A01', 'A05', 'L01', 'K02', 'K08', 'K11'];
      console.log(`Muestra con el modelo real: ${muestraIds.length} casos, máximo ${max} llamadas.`);
      real = await correr(ds, base, todos.filter((c) => muestraIds.includes(c.id)), new Contado(llm), usuario, max);
    }
    writeFileSync(join(RAIZ, 'VERIFICACION_BD.md'), informe(res, real, base.actual));
    const pasan = res.filter((x) => x.ok).length;
    console.log(`${pasan}/${res.length} casos pasan contra la BD → VERIFICACION_BD.md${real.length ? `; modelo real: ${real.filter((x) => x.ok).length}/${real.length}` : ''}`);
    for (const x of [...res, ...real].filter((y) => !y.ok)) console.log(`  FALLA ${x.caso.id}${x.modelo === 'mock' ? '' : ' (modelo real)'}: ${x.chequeos.filter((c) => !c.ok).map((c) => c.nombre + (c.detalle ? ` (${c.detalle})` : '')).join('; ')}`);
    return { pasan, total: res.length, real };
  } finally {
    await ds.destroy();
  }
}

/** Hasta 3 tratamientos: cada fecha; más: la cantidad y el rango de fechas (así los resume Anona). */
function tratamientosEsperados(f: Filas): Esperado {
  if (!f.length) return { debe: [/No hay tratamientos registrados/] };
  if (f.length <= 3) return { debe: [...new Set(f.map((x) => x.fecha))] };
  return { debe: [`${f.length} tratamientos registrados`, f[f.length - 1].fecha, f[0].fecha] };
}
