import { Instantanea } from '../conocimiento/base-conocimiento';
import { estimarTokens, normalizar } from '../conocimiento/texto';
import { MensajeLlm, PeticionLlm } from '../llm/proveedor';
import { Borrador, textoBase } from './borrador';
import { Turno } from './conversacion';
import { limpiarTextoKb, tituloFuente } from './kb-consultas';

export interface ResultadoPrompt {
  peticion: PeticionLlm;
  tokensEstimados: number;
  recortes: string[];
  reglasUsadas: string[];
}

/**
 * Copia textual de las secciones pedidas de un archivo de reglas (sin resumir ni reescribir). Una sección va desde su
 * encabezado hasta el siguiente encabezado del mismo nivel o mayor. Los títulos se comparan sin tildes ni mayúsculas.
 * Si un título no existe, se ignora (la prueba de prompt.json avisa).
 */
export function extraerSecciones(texto: string, titulos: string[]): string {
  const lineas = texto.split(/\r?\n/);
  const buscados = new Set(titulos.map((t) => normalizar(t)));
  const out: string[] = [];
  let nivelActivo = 0;
  for (const l of lineas) {
    const m = /^(#{1,6})\s+(.*)$/.exec(l);
    if (m) {
      const nivel = m[1].length;
      if (nivelActivo && nivel <= nivelActivo) nivelActivo = 0;
      if (!nivelActivo && buscados.has(normalizar(m[2]))) {
        nivelActivo = nivel;
        if (out.length) out.push('');
      }
    }
    if (nivelActivo && l.trim() !== '---') out.push(l);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Títulos de prompt.json › secciones que no existen en su archivo (vacío = todo bien). */
export function seccionesFaltantes(kb: Instantanea): string[] {
  const sec: Record<string, string[]> = kb.ajustes.prompt?.secciones ?? {};
  const faltan: string[] = [];
  for (const [archivo, titulos] of Object.entries(sec)) {
    const t = kb.reglas.get(archivo);
    if (!t) {
      faltan.push(`${archivo}: no existe`);
      continue;
    }
    for (const x of titulos) if (!extraerSecciones(t, [x])) faltan.push(`${archivo}: no tiene la sección "${x}"`);
  }
  return faltan;
}

/**
 * Privacidad: antes de enviar texto al modelo externo se ocultan correos, tokens y números de identificación que el usuario
 * haya escrito por error. Al modelo solo viajan la pregunta, los datos del lote y fragmentos de conocimiento.
 */
export function ocultarDatosPersonales(t: string): string {
  return t
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[correo]')
    .replace(/\bBearer\s+[\w.~+/=-]+/gi, '[token]')
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]')
    .replace(/\b(gsk|sk|csk)[-_][\w-]{10,}/gi, '[clave]')
    .replace(/(?<![\d.,/])\d{10,13}(?![\d.,/])/g, '[número de identificación]');
}

/** Arma el mensaje de sistema leyendo reglas/ (nada de reglas escritas en el código) y el material de la pregunta. */
/**
 * `hoy`: fecha del momento de responder en hora de Ecuador («18/11/2026»). Va en el material para que el modelo nunca
 * deduzca «hoy» de la fecha del último registro (Fase B de la compuerta: «19 días de retraso» contados desde el 16/11).
 */
export function construirPeticion(kb: Instantanea, b: Borrador, mensaje: string, historial: Turno[], presupuesto: number, maxTokens: number, correccion?: string[], hoy?: string): ResultadoPrompt {
  const cfg = kb.ajustes.prompt ?? {};
  const recortes: string[] = [];
  const siempre: string[] = (cfg.siempre ?? []).filter((f: string) => kb.reglas.has(f));
  let porIntencion: string[] = ((cfg.por_intencion ?? {})[b.intencion] ?? []).filter((f: string) => kb.reglas.has(f) && !siempre.includes(f));
  const operacion = cfg.instrucciones_operacion ? kb.reglas.get(cfg.instrucciones_operacion) ?? '' : '';
  const conflictos = cfg.prioridad_conflictos?.texto ? `\n\n## PRIORIDAD_CONFLICTOS\n\n${cfg.prioridad_conflictos.texto}` : '';
  // Con poco presupuesto (plan gratuito) van solo las secciones elegidas de cada regla, copiadas tal cual.
  const compacto = presupuesto < (cfg.presupuesto_reglas_completas ?? 20000);
  const secciones: Record<string, string[]> = cfg.secciones ?? {};
  const regla = (f: string) => (compacto && secciones[f] ? extraerSecciones(kb.reglas.get(f)!, secciones[f]) : kb.reglas.get(f)!);
  if (compacto) recortes.push('reglas: solo las secciones de prompt.json › secciones');

  let fragmentos = b.conocimiento.slice(0, (compacto ? cfg.maximo_fragmentos_compacto : null) ?? cfg.maximo_fragmentos ?? 8);
  if (b.conocimiento.length > fragmentos.length) recortes.push(`fragmentos: ${b.conocimiento.length} → ${fragmentos.length}`);
  let turnos = historial.map((t) => ({ ...t, texto: ocultarDatosPersonales(t.texto) }));
  const pregunta = ocultarDatosPersonales(mensaje);

  // Nombre y presentación del asistente: reglas/ajustes/identidad.json.
  // Trato configurable (identidad.json › trato): por defecto tú.
  const trato = kb.ajustes.identidad?.trato === 'usted' ? 'Trata al usuario de usted, con respeto.' : 'Trata al usuario de tú, con calidez y respeto (sin modismos).';
  const identidad = kb.ajustes.identidad?.para_el_modelo ? `# NOMBRE Y PRESENTACIÓN\n\n${kb.ajustes.identidad.para_el_modelo} ${trato}\n\n---\n\n` : '';
  const sistemaDe = () => identidad + [...siempre, ...porIntencion].map(regla).filter(Boolean).join('\n\n---\n\n') + `\n\n---\n\n${operacion}${conflictos}`;
  const materialDe = () =>
    JSON.stringify(
      {
        ...(hoy ? { hoy, nota_fechas: 'Los días transcurridos ya están calculados en los puntos; no los recalcules.' } : {}),
        intencion: b.intencion,
        aspecto: b.aspecto,
        // Lo que hay que comunicar, como datos sueltos (no un texto terminado para copiar).
        puntos: [...b.partes],
        hechos: b.hechos,
        conocimiento: fragmentos.map((c) => ({
          fuente: tituloFuente(c.fragmento, c.secciones.join(', ')),
          texto: limpiarTextoKb(c.fragmento.texto),
        })),
        limitaciones: b.limitaciones,
        advertencias: b.advertencias,
        opciones_numeradas: b.menu ? b.sugerencias : undefined,
        siguiente_paso: b.cierre,
      },
      null,
      cfg.material_compacto ? undefined : 1,
    );
  const ultimo = () =>
    `PREGUNTA DEL USUARIO:\n${pregunta}\n\nMATERIAL:\n${materialDe()}` +
    (correccion?.length ? `\n\nLA RESPUESTA ANTERIOR NO CUMPLIÓ ESTAS REGLAS; CORRÍJALA:\n- ${correccion.join('\n- ')}` : '');
  const total = () => estimarTokens(sistemaDe()) + estimarTokens(ultimo()) + turnos.reduce((s, t) => s + estimarTokens(t.texto), 0) + maxTokens;

  // Recorte por prioridad: fragmentos menos relevantes → turnos viejos → reglas por intención. "siempre" nunca se quita.
  while (total() > presupuesto && fragmentos.length > 2) {
    fragmentos = fragmentos.slice(0, -1);
    recortes.push('se quitó un fragmento de conocimiento');
  }
  while (total() > presupuesto && turnos.length > 0) {
    turnos = turnos.slice(1);
    recortes.push('se quitó un turno viejo');
  }
  while (total() > presupuesto && porIntencion.length > 0) {
    recortes.push(`se quitó la regla ${porIntencion[porIntencion.length - 1]}`);
    porIntencion = porIntencion.slice(0, -1);
  }

  const mensajes: MensajeLlm[] = [...turnos.map((t) => ({ rol: t.rol, texto: t.texto })), { rol: 'usuario' as const, texto: ultimo() }];
  // El API exige que el primer mensaje sea del usuario.
  while (mensajes.length > 1 && mensajes[0].rol !== 'usuario') mensajes.shift();
  return {
    peticion: { sistema: sistemaDe(), mensajes, borrador: { ...b, conocimiento: fragmentos }, maxTokens },
    tokensEstimados: total(),
    recortes,
    reglasUsadas: [...siempre, ...porIntencion],
  };
}

/** Texto base (lo usa el mock); se reexporta para quien arme peticiones a mano. */
export { textoBase };
