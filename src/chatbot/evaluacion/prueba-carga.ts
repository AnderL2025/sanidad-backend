import { writeFileSync } from 'fs';
import { join } from 'path';
import { BaseConocimiento } from '../conocimiento/base-conocimiento';
import { datosDePrueba, HOY } from '../datos/fixtures';
import { FuenteDatos } from '../datos/fuente-datos';
import { FuenteDatosMemoria } from '../datos/fuente-datos.memoria';
import { ProveedorConDisyuntor } from '../llm/disyuntor';
import { Limitador, ProveedorLimitado } from '../llm/limitador';
import { PeticionLlm, ProveedorLlm } from '../llm/proveedor';
import { humanizar } from '../orquestacion/humanizador';
import { Orquestador } from '../orquestacion/orquestador';

/**
 * Prueba de carga del chatbot (Fase 6 del consolidado), sin gastar el cupo real:
 * - mismo armado que el servidor: limitador de 8000 tokens/min y 30/min con cola corta (3 s), disyuntor y reparto justo
 *   (una respuesta del modelo en curso por usuario);
 * - modelo SIMULADO con latencia (600 a 1400 ms) que redacta con el borrador del sistema;
 * - datos en memoria con latencia simulada de BD (5 a 25 ms) por consulta.
 * Mide p50, p95, p99, errores, respuestas vacías y memoria; escribe CARGA_CHATBOT.md (fuera de git).
 *
 *   node scripts/prueba-carga-chatbot.js                 → 10, 30 y 50 usuarios + 2 minutos con 50 usuarios
 *   node scripts/prueba-carga-chatbot.js --minutos=10    → prueba de memoria de 10 minutos con 50 usuarios
 */

const RAIZ = join(__dirname, '..', '..', '..');
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const azar = (a: number, b: number) => a + Math.random() * (b - a);

const PREGUNTAS = [
  '¿Qué es la antracnosis?', '¿Qué plantas tengo enfermas?', '¿Cómo están los sensores?', '¿Qué labores tengo pendientes?',
  'Muéstrame el estado del lote 1', '¿Cómo prevengo la alternariosis?', '¿Qué producto uso para la avispa?', 'Hola',
  'Mi planta está mal', '¿Cuál es la temperatura del lote 4?', '¿Cada cuánto debo fumigar en el lote 1?', '¿Qué es la fumagina?',
  'Tengo manchas negras en las hojas', '¿Cuánto cuesta un celular?', '¿Qué lote debo inspeccionar?', '¿Qué plantas están graves?',
];

class ModeloSimulado implements ProveedorLlm {
  readonly nombre = 'simulado';
  readonly modelo = 'latencia-600-1400ms';
  llamadas = 0;
  constructor(private readonly ajustes: Record<string, any>) {}
  async generar(p: PeticionLlm): Promise<string> {
    this.llamadas++;
    await dormir(azar(600, 1400));
    return humanizar(p.borrador, this.ajustes, 'carga').texto;
  }
}

/** Fuente en memoria con latencia de BD simulada (y contador de consultas). */
function conLatencia(f: FuenteDatosMemoria): FuenteDatos & { consultas: number } {
  const o: any = { consultas: 0 };
  for (const m of ['lotes', 'afectaciones', 'historialTareas', 'sensores', 'productosRegistrados'] as const) {
    o[m] = async (...a: unknown[]) => {
      o.consultas++;
      await dormir(azar(5, 25));
      return (f as any)[m](...a);
    };
  }
  o.pendientes = () => f.pendientes();
  return o;
}

const pct = (xs: number[], p: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]);
};

interface Medida {
  ms: number;
  origen: string;
  local: number;
  error: boolean;
  vacia: boolean;
}

async function escenario(o: Orquestador, usuarios: number, porUsuario: number, segundos?: number, pausa: [number, number] = [0, 300]): Promise<{ medidas: Medida[]; memoria: number[] }> {
  const medidas: Medida[] = [];
  const memoria: number[] = [];
  const enCurso = new Map<number, number>();
  const fin = segundos ? Date.now() + segundos * 1000 : Infinity;
  const muestreo = setInterval(() => memoria.push(Math.round(process.memoryUsage().heapUsed / 1048576)), 5000);
  await Promise.all(
    Array.from({ length: usuarios }, async (_, u) => {
      for (let i = 0; segundos ? Date.now() < fin : i < porUsuario; i++) {
        await dormir(azar(pausa[0], pausa[1]));
        const mensaje = PREGUNTAS[(u * 7 + i) % PREGUNTAS.length];
        const n = enCurso.get(u) ?? 0;
        enCurso.set(u, n + 1);
        const t0 = Date.now();
        try {
          const r = await o.responder({ mensaje, loteId: u % 3 === 0 ? 1 : undefined, sinModelo: n > 0 });
          const d = r.datos_usados as any;
          medidas.push({
            ms: Date.now() - t0,
            origen: d.modelo?.origen_respuesta ?? '?',
            local: (d.ms_comprension ?? 0) + (d.ms_datos ?? 0) + (d.ms_validacion ?? 0),
            error: false,
            vacia: !r.respuesta.trim(),
          });
        } catch {
          medidas.push({ ms: Date.now() - t0, origen: 'error', local: 0, error: true, vacia: true });
        } finally {
          enCurso.set(u, (enCurso.get(u) ?? 1) - 1);
        }
      }
    }),
  );
  clearInterval(muestreo);
  memoria.push(Math.round(process.memoryUsage().heapUsed / 1048576));
  return { medidas, memoria };
}

function resumen(nombre: string, m: Medida[], memoria: number[], modelo: ModeloSimulado, consultas: number) {
  const conModelo = m.filter((x) => x.origen === 'simulado' || x.origen === 'borrador_validado');
  const propias = m.filter((x) => !['simulado', 'borrador_validado', 'error'].includes(x.origen));
  return {
    nombre,
    respuestas: m.length,
    errores: m.filter((x) => x.error).length,
    vacias: m.filter((x) => x.vacia).length,
    p50: pct(m.map((x) => x.ms), 50),
    p95: pct(m.map((x) => x.ms), 95),
    p99: pct(m.map((x) => x.ms), 99),
    local_p95: pct(m.map((x) => x.local), 95),
    propias_p95: pct(propias.map((x) => x.ms), 95),
    modelo_p50: pct(conModelo.map((x) => x.ms), 50),
    modelo_p95: pct(conModelo.map((x) => x.ms), 95),
    con_modelo: conModelo.length,
    llamadas_modelo: modelo.llamadas,
    consultas_bd: consultas,
    memoria_mb: memoria.length ? `${Math.min(...memoria)} a ${Math.max(...memoria)} (final ${memoria[memoria.length - 1]})` : '-',
  };
}

export async function main(argv: string[]) {
  const minutos = Number(argv.find((a) => a.startsWith('--minutos='))?.slice(10) ?? 0);
  const base = new BaseConocimiento(join(RAIZ, 'conocimiento'), join(RAIZ, 'reglas'));
  base.cargar();
  const kb = base.actual;
  const mem = new FuenteDatosMemoria(datosDePrueba());
  const filas: ReturnType<typeof resumen>[] = [];
  const crear = () => {
    const modelo = new ModeloSimulado(kb.ajustes);
    const lim = new Limitador({ peticionesPorMinuto: 30, tokensPorMinuto: 8000, peticionesPorDia: 1000 });
    const llm = new ProveedorConDisyuntor(new ProveedorLimitado(modelo, lim, 3000));
    const datos = conLatencia(mem);
    const o = new Orquestador(() => base.actual, datos, mem, llm, { presupuestoTokens: 6000, maxTokensRespuesta: 1200, historialMaxTurnos: 8 }, () => HOY);
    return { o, modelo, datos };
  };
  // Estrés: pausas de 0 a 300 ms entre preguntas (mucho más que personas reales). Realista: pausas de 3 a 10 s.
  const ESTRES: [number, number] = [0, 300];
  const REAL: [number, number] = [3000, 10000];
  const planes: [string, number, number, number | undefined, [number, number]][] = minutos
    ? [[`Realista: 50 usuarios durante ${minutos} min`, 50, 0, minutos * 60, REAL]]
    : [
        ['Estrés: 10 usuarios × 6 preguntas', 10, 6, undefined, ESTRES],
        ['Estrés: 30 usuarios × 6 preguntas', 30, 6, undefined, ESTRES],
        ['Estrés: 50 usuarios × 6 preguntas', 50, 6, undefined, ESTRES],
        ['Estrés: 50 usuarios durante 2 min', 50, 0, 120, ESTRES],
        ['Realista: 10 usuarios, pausas 3–10 s, 1 min', 10, 0, 60, REAL],
        ['Realista: 30 usuarios, pausas 3–10 s, 1 min', 30, 0, 60, REAL],
        ['Realista: 50 usuarios, pausas 3–10 s, 2 min', 50, 0, 120, REAL],
      ];
  for (const [nombre, u, n, s, pausa] of planes) {
    const { o, modelo, datos } = crear();
    const r = await escenario(o, u, n, s, pausa);
    filas.push(resumen(nombre, r.medidas, r.memoria, modelo, datos.consultas));
    console.log(JSON.stringify(filas[filas.length - 1]));
  }
  const ahora = new Date().toLocaleString('es-EC', { timeZone: 'America/Guayaquil' });
  const md = `# Prueba de carga del chatbot

Generado: ${ahora}. Modelo SIMULADO con latencia (600–1400 ms), mismo limitador (30 peticiones/min, 8000 tokens/min,
cola de 3 s), disyuntor y reparto por usuario que el servidor; datos en memoria con latencia de BD simulada (5–25 ms).
No gasta el cupo real. Cómo repetirlo: \`node scripts/prueba-carga-chatbot.js\` (\`--minutos=10\` para la de memoria).

Objetivos: parte local < 150 ms; respuestas propias < 300 ms; con modelo p50 < 1,5 s y p95 < 4 s; 50 usuarios sin errores;
memoria estable; nadie sin respuesta.

| Escenario | Respuestas | Errores | Vacías | p50 ms | p95 ms | p99 ms | Local p95 ms | Propias p95 ms | Con modelo (n) | Modelo p50 / p95 ms | Llamadas al modelo | Consultas BD | Memoria (MB) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
${filas.map((f) => `| ${f.nombre} | ${f.respuestas} | ${f.errores} | ${f.vacias} | ${f.p50} | ${f.p95} | ${f.p99} | ${f.local_p95} | ${f.propias_p95} | ${f.con_modelo} | ${f.modelo_p50} / ${f.modelo_p95} | ${f.llamadas_modelo} | ${f.consultas_bd} | ${f.memoria_mb} |`).join('\n')}

Lectura: con el cupo gratuito (8000 tokens/min ≈ 2 o 3 respuestas redactadas por el modelo por minuto) la mayoría de las
respuestas bajo carga las da el redactor propio, al instante y con las mismas reglas de validación; el modelo atiende las
que caben en el cupo. «Propias» = fijas, redactor propio, reparto por turno y respaldo cuando el modelo no cabe.
`;
  writeFileSync(join(RAIZ, 'CARGA_CHATBOT.md'), md);
  const errores = filas.reduce((a, f) => a + f.errores + f.vacias, 0);
  console.log(`→ CARGA_CHATBOT.md; errores o respuestas vacías: ${errores}`);
  return { errores };
}
