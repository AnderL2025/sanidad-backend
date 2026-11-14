import { Instantanea } from '../conocimiento/base-conocimiento';
import { estimarTokens } from '../conocimiento/texto';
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

/** Arma el mensaje de sistema leyendo reglas/ (nada de reglas escritas en el código) y el material de la pregunta. */
export function construirPeticion(kb: Instantanea, b: Borrador, mensaje: string, historial: Turno[], presupuesto: number, maxTokens: number, correccion?: string[]): ResultadoPrompt {
  const cfg = kb.ajustes.prompt ?? {};
  const recortes: string[] = [];
  const siempre: string[] = (cfg.siempre ?? []).filter((f: string) => kb.reglas.has(f));
  let porIntencion: string[] = ((cfg.por_intencion ?? {})[b.intencion] ?? []).filter((f: string) => kb.reglas.has(f) && !siempre.includes(f));
  const operacion = cfg.instrucciones_operacion ? kb.reglas.get(cfg.instrucciones_operacion) ?? '' : '';
  const conflictos = cfg.prioridad_conflictos?.texto ? `\n\n## PRIORIDAD_CONFLICTOS\n\n${cfg.prioridad_conflictos.texto}` : '';

  let fragmentos = b.conocimiento.slice(0, cfg.maximo_fragmentos ?? 8);
  if (b.conocimiento.length > fragmentos.length) recortes.push(`fragmentos: ${b.conocimiento.length} → ${fragmentos.length}`);
  let turnos = [...historial];

  // Nombre y presentación del asistente: reglas/ajustes/identidad.json.
  const identidad = kb.ajustes.identidad?.para_el_modelo ? `# NOMBRE Y PRESENTACIÓN\n\n${kb.ajustes.identidad.para_el_modelo}\n\n---\n\n` : '';
  const sistemaDe = () => identidad + [...siempre, ...porIntencion].map((f) => kb.reglas.get(f)!).join('\n\n---\n\n') + `\n\n---\n\n${operacion}${conflictos}`;
  const materialDe = () =>
    JSON.stringify(
      {
        intencion: b.intencion,
        aspecto: b.aspecto,
        hechos: b.hechos,
        conocimiento: fragmentos.map((c) => ({
          fuente: tituloFuente(c.fragmento, c.secciones.join(', ')),
          texto: limpiarTextoKb(c.fragmento.texto),
        })),
        limitaciones: b.limitaciones,
        advertencias: b.advertencias,
        borrador: textoBase(b),
        cierre: b.cierre,
      },
      null,
      1,
    );
  const ultimo = () =>
    `PREGUNTA DEL USUARIO:\n${mensaje}\n\nMATERIAL:\n${materialDe()}` +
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
