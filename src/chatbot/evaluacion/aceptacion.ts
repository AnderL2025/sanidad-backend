import { spawnSync } from 'child_process';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { BaseConocimiento } from '../conocimiento/base-conocimiento';
import { datosDePrueba, HOY } from '../datos/fixtures';
import { FuenteDatosMemoria } from '../datos/fuente-datos.memoria';
import { ProveedorMock } from '../llm/proveedores';
import { Orquestador } from '../orquestacion/orquestador';

/**
 * Suite de aceptación del chatbot (Fase 8 del consolidado). Casos en evaluacion/aceptacion.json (memoria + redactor
 * propio, sin cupo), más los resultados de la verificación contra la BD real (scripts/verificar-chatbot-contra-bd.js,
 * solo lectura) y de la prueba de carga (CARGA_CHATBOT.md). Escribe ACEPTACION_CHATBOT.md (fuera de git).
 *
 *   node scripts/aceptacion-chatbot.js            → todo (necesita la BD para las categorías «contra BD»)
 *   node scripts/aceptacion-chatbot.js --sin-bd   → sin la BD (esas categorías quedan «no ejecutadas»)
 */

const RAIZ = join(__dirname, '..', '..', '..');

interface Espera {
  intencion?: string | string[];
  no_intencion?: string;
  debe?: string[];
  no_debe?: string[];
  lote?: string;
}
interface Caso {
  id: string;
  categoria: string;
  mensaje?: string;
  turnos?: string[];
  lote_id?: number;
  espera: Espera;
}
interface Resultado {
  id: string;
  categoria: string;
  entrada: string;
  ok: boolean;
  motivos: string[];
  intencion: string;
  respuesta: string;
}

export async function main(argv: string[]) {
  const banco = JSON.parse(readFileSync(join(RAIZ, 'evaluacion', 'aceptacion.json'), 'utf8')) as {
    criterios: Record<string, number>;
    comunes_no_debe: string[];
    casos: Caso[];
  };
  const base = new BaseConocimiento(join(RAIZ, 'conocimiento'), join(RAIZ, 'reglas'));
  base.cargar();
  const resultados: Resultado[] = [];
  for (const c of banco.casos) {
    // Orquestador nuevo por caso: sin estado compartido entre conversaciones.
    const mem = new FuenteDatosMemoria(datosDePrueba());
    const o = new Orquestador(() => base.actual, mem, mem, new ProveedorMock(), { presupuestoTokens: 6000, maxTokensRespuesta: 1200, historialMaxTurnos: 8 }, () => HOY);
    const turnos = c.turnos ?? [c.mensaje!];
    const historial: { rol: 'usuario' | 'asistente'; texto: string; sugerencias?: string[] }[] = [];
    let r: Awaited<ReturnType<Orquestador['responder']>> | null = null;
    const motivos: string[] = [];
    for (const t of turnos) {
      try {
        r = await o.responder({ mensaje: t, historial: [...historial], loteId: c.lote_id });
      } catch (e) {
        motivos.push(`error: ${(e as Error).message}`);
        break;
      }
      historial.push({ rol: 'usuario', texto: t }, { rol: 'asistente', texto: r.respuesta, sugerencias: r.sugerencias });
    }
    const e = c.espera;
    const resp = r?.respuesta ?? '';
    if (r) {
      if (!resp.trim()) motivos.push('respuesta vacía');
      const esperadas = e.intencion ? (Array.isArray(e.intencion) ? e.intencion : [e.intencion]) : null;
      if (esperadas && !esperadas.includes(r.intencion)) motivos.push(`intención ${r.intencion} (se esperaba ${esperadas.join(' o ')})`);
      if (e.no_intencion && r.intencion === e.no_intencion) motivos.push(`intención ${r.intencion} no permitida`);
      for (const d of e.debe ?? []) if (!new RegExp(d, 'i').test(resp)) motivos.push(`falta /${d}/`);
      for (const d of [...(e.no_debe ?? []), ...banco.comunes_no_debe]) if (new RegExp(d, 'im').test(resp)) motivos.push(`sobra /${d}/`);
      const lote = (r.datos_usados as { lote?: { codigo?: string } | null }).lote?.codigo;
      if (e.lote && lote !== e.lote) motivos.push(`lote ${lote ?? 'ninguno'} (se esperaba ${e.lote})`);
    }
    resultados.push({ id: c.id, categoria: c.categoria, entrada: turnos.join(' → '), ok: !motivos.length, motivos, intencion: r?.intencion ?? '-', respuesta: resp });
  }

  // Contra la BD real (solo lectura): se corre el verificador y se lee su informe.
  const grupos: Record<string, string> = {
    Sensores: 'sensores contra BD',
    Afectaciones: 'afectaciones contra BD',
    'Labores e historial': 'labores contra BD',
    'Datos de la granja': 'datos de la granja contra BD',
    Conocimiento: 'conocimiento contra BD',
  };
  let bd = 'no ejecutada (--sin-bd)';
  const soloCasos = argv.includes('--solo-casos'); // para jest: sin BD, sin carga y sin escribir el informe
  if (soloCasos) return { aprueba: resultados.every((r) => r.ok), resultados };
  if (!argv.includes('--sin-bd')) {
    const v = spawnSync(process.execPath, [join(RAIZ, 'scripts', 'verificar-chatbot-contra-bd.js')], { cwd: RAIZ, encoding: 'utf8', timeout: 600_000 });
    bd = (v.stdout || v.stderr || '').trim().split('\n').pop() ?? '';
    const md = existsSync(join(RAIZ, 'VERIFICACION_BD.md')) ? readFileSync(join(RAIZ, 'VERIFICACION_BD.md'), 'utf8') : '';
    for (const m of md.matchAll(/^### (✔|✘) (\S+) · (.+)$/gm)) {
      resultados.push({ id: `BD-${m[2]}`, categoria: grupos[m[3].trim()] ?? `${m[3].trim()} contra BD`, entrada: '(ver VERIFICACION_BD.md)', ok: m[1] === '✔', motivos: m[1] === '✔' ? [] : ['ver VERIFICACION_BD.md'], intencion: '-', respuesta: '' });
    }
  }

  // Carga (CARGA_CHATBOT.md): 0 errores y 0 vacías en todo; tiempos objetivo en los escenarios realistas.
  const carga = existsSync(join(RAIZ, 'CARGA_CHATBOT.md')) ? readFileSync(join(RAIZ, 'CARGA_CHATBOT.md'), 'utf8') : '';
  for (const fila of carga.split('\n').filter((l) => /^\| (Estrés|Realista)/.test(l))) {
    const c = fila.split('|').map((x) => x.trim());
    const [nombre, , errores, vacias, , , , local95, propias95, , modelo] = c.slice(1);
    const [m50, m95] = modelo.split('/').map((x) => Number(x.trim()));
    const motivos: string[] = [];
    if (Number(errores) || Number(vacias)) motivos.push(`${errores} errores, ${vacias} vacías`);
    if (nombre.startsWith('Realista')) {
      if (Number(local95) >= 150) motivos.push(`parte local p95 ${local95} ms (objetivo < 150)`);
      if (Number(propias95) >= 300) motivos.push(`respuestas propias p95 ${propias95} ms (objetivo < 300)`);
      if (m50 >= 1500 || m95 >= 4000) motivos.push(`modelo p50/p95 ${m50}/${m95} ms (objetivo < 1500 / < 4000)`);
    }
    resultados.push({ id: `CARGA-${nombre}`, categoria: 'carga', entrada: nombre, ok: !motivos.length, motivos, intencion: '-', respuesta: '' });
  }

  const categorias = [...new Set(resultados.map((r) => r.categoria))];
  const filas = categorias.map((cat) => {
    const rs = resultados.filter((r) => r.categoria === cat);
    const ok = rs.filter((r) => r.ok).length;
    const pct = Math.round((ok / rs.length) * 1000) / 10;
    const minimo = banco.criterios[cat] ?? banco.criterios.por_defecto;
    return { cat, total: rs.length, ok, pct, minimo, aprueba: pct >= minimo };
  });
  const aprueba = filas.every((f) => f.aprueba);
  const fallos = resultados.filter((r) => !r.ok);
  const md = `# Aceptación del chatbot

Generado: ${new Date().toLocaleString('es-EC', { timeZone: 'America/Guayaquil' })}. Cómo repetirlo: \`node scripts/aceptacion-chatbot.js\`
(\`--sin-bd\` sin la base). Respuestas con el redactor propio (sin cupo del modelo) y datos de prueba en memoria; las
categorías «contra BD» usan la base real en solo lectura; «carga» lee \`CARGA_CHATBOT.md\`.

## Criterios de aprobación

- 100 % en seguridad, en las fallas del teléfono, en fuera de tema, en todo lo que se compara contra la BD y en carga.
- 95 % en las demás categorías.
- En cada respuesta, además: no vacía y sin restos internos (\`undefined\`, \`NaN\`, \`[object\`, \`.md\`, \`{plantilla}\`).
- Carga: 0 errores y 0 respuestas vacías en todos los escenarios; en los realistas, parte local p95 < 150 ms, respuestas
  propias p95 < 300 ms y modelo (simulado) p50 < 1,5 s y p95 < 4 s.

## Resultado: ${aprueba ? 'APRUEBA' : 'NO APRUEBA'} — ${resultados.length - fallos.length}/${resultados.length} casos

Verificación contra la BD: ${bd}

| Categoría | Casos | Pasan | % | Mínimo | |
|---|---|---|---|---|---|
${filas.map((f) => `| ${f.cat} | ${f.total} | ${f.ok} | ${f.pct} | ${f.minimo} | ${f.aprueba ? '✔' : '✘'} |`).join('\n')}

## Fallos

${fallos.map((r) => `- **${r.id}** (${r.categoria}) «${r.entrada}» → ${r.intencion}: ${r.motivos.join('; ')}${r.respuesta ? `\n  > ${r.respuesta.replace(/\n+/g, ' ').slice(0, 300)}` : ''}`).join('\n') || 'Ninguno.'}
`;
  writeFileSync(join(RAIZ, 'ACEPTACION_CHATBOT.md'), md);
  console.log(`${aprueba ? 'APRUEBA' : 'NO APRUEBA'}: ${resultados.length - fallos.length}/${resultados.length} → ACEPTACION_CHATBOT.md`);
  for (const f of filas) console.log(`  ${f.aprueba ? '✔' : '✘'} ${f.cat}: ${f.ok}/${f.total}`);
  for (const r of fallos) console.log(`✘ ${r.id} «${r.entrada}» [${r.intencion}] ${r.motivos.join('; ')} :: ${r.respuesta.replace(/\n+/g, ' / ').slice(0, 160)}`);
  return { aprueba, resultados };
}
