import { Instantanea } from '../conocimiento/base-conocimiento';
import { buscarEntidades, EntidadKb } from '../conocimiento/lexico';
import { ConstructorContexto, ContextoConsulta, Necesidades } from '../datos/contexto';
import { diaLocal, fechaCorta, sumarDias } from '../datos/fechas';
import { FuenteDatos, FuenteLabores } from '../datos/fuente-datos';
import { LoteInfo } from '../datos/tipos';
import { ErrorLlm, ProveedorLlm } from '../llm/proveedor';
import { normalizar } from '../conocimiento/texto';
import { CacheRespuestas } from '../llm/cache';
import { limpiarSalidaModelo } from '../llm/salida';
import { humanizar, pulir } from './humanizador';
import { AjustesLenguaje, explicarTerminos, sinJerga } from './lenguaje';
import { Borrador, Fuente, nuevoBorrador, textoBase } from './borrador';
import { algunoCoincide, comprender, numerosEnLetras, valorConUnidad } from './comprension';
import { corregirErratas, lexicoDominio } from './erratas';
import { contextoPrevio, loteEnTexto, numeroElegido, opcionesPrevias, recortarHistorial, terminoEnTexto, Turno } from './conversacion';
import { loteNuevoEnSeguimiento, preguntaDelPorQue, seguimientoSinSujeto, temaDeConversacion, tipoSeguimiento, ultimaPregunta, ultimaPreguntaReal } from './seguimiento';
import { AjustesIntenciones, clasificarIntencion, Intencion } from './intencion';
import { limpiarTextoKb } from './kb-consultas';
import { conArticulo, EntradaPlan, gramatica } from './plan-comun';
import { menuLote, periodo, planComparacion, planEstadoGeneral, planEstadoLote, planFrecuencia, planHistorial, planInspeccion, planLabores, planTendencias } from './plan-lote';
import { planQueEstaSeco, planRiesgo, planSensores, planSueloSeco, variablesPedidas } from './plan-sensores';
import { planFuncionamiento, planGranja } from './plan-granja';
import { pasoHallazgo, planHallazgo } from './plan-hallazgo';
import { climaEnPregunta, pideSanitario, planClima } from './plan-clima';
import { temaAjeno } from './tema-ajeno';
import { descripcionColoquial, guiado, nombreDesconocido, nombrePopularUsado, planConversacion, planGuia, planDesconocido, planEntidad, planGeneral, planGlosario, planIncompleta, planOpciones, planProhibido, planSintomas, planTrazabilidad, restringidosEn } from './plan-tecnico';
import { construirPeticion } from './prompt';
import { aclaracionPendiente, AjustesCompuerta, evaluarCompuerta, Rechazo, restoAjeno } from './compuerta';
import { ResultadoRegla, validarRespuesta } from './validador';

export interface EntradaPregunta {
  mensaje: string;
  historial?: Turno[];
  loteId?: number;
  authHeader?: string;
  /** true = no usar el modelo en esta pregunta (reparto justo: ese usuario ya tiene una en curso). */
  sinModelo?: boolean;
}

export interface RespuestaChatbot {
  respuesta: string;
  intencion: Intencion;
  fuentes: Fuente[];
  sugerencias: string[];
  advertencias: string[];
  datos_usados: Record<string, unknown>;
  /** Hallazgo nuevo: texto listo para copiar y enviar al ingeniero (la app ofrece «Copiar reporte»). */
  reporte?: string;
  /** Acciones que la app puede ofrecer; el chatbot nunca crea registros (la persona confirma en el formulario). */
  acciones?: { tipo: 'registrar_deteccion'; lote_id: number; codigo_planta: string | null }[];
}

export interface OpcionesOrquestador {
  presupuestoTokens: number;
  maxTokensRespuesta: number;
  historialMaxTurnos: number;
  /** Caché de respuestas del modelo (opcional): las preguntas repetidas no gastan cupo. */
  cache?: CacheRespuestas;
  /** Vida en caché de una respuesta con datos de la BD (lecturas, labores, conteos de días). Por defecto 30 min. */
  cacheMinutosDatos?: number;
}

export interface Registro {
  log(m: string): void;
  warn(m: string): void;
}

const NECESITA_LOTE: Intencion[] = ['estado_lote', 'historial_lote', 'frecuencia_aplicaciones'];

/** Orquestación del chatbot. No depende de Nest: se usa igual en el servicio HTTP, en las pruebas y en la evaluación. */
export class Orquestador {
  private readonly contexto: ConstructorContexto;

  constructor(
    private readonly kbActual: () => Instantanea,
    private readonly datos: FuenteDatos,
    labores: FuenteLabores,
    private readonly llm: ProveedorLlm,
    private readonly op: OpcionesOrquestador,
    private readonly reloj: () => Date = () => new Date(),
    private readonly registro?: Registro,
  ) {
    this.contexto = new ConstructorContexto(datos, labores);
  }

  async responder(e: EntradaPregunta): Promise<RespuestaChatbot> {
    const t0 = Date.now();
    const kb = this.kbActual();
    const textos = kb.ajustes.respuestas;
    const cfgI = kb.ajustes.intenciones as AjustesIntenciones;
    const ahora = this.reloj();
    const historial = recortarHistorial(e.historial, this.op.historialMaxTurnos);
    // Números dichos con letras («lote tres», «cero punto cinco») → dígitos; sirve también para el micrófono.
    let mensaje = numerosEnLetras(e.mensaje.replace(/\s+/g, ' ').trim());
    // Frases que el micrófono dicta mal («pe hache» → «pH»): se corrigen en el mensaje mismo, antes de todo lo demás.
    for (const [de, a] of Object.entries((kb.ajustes.comprension as { voz?: Record<string, string> } | undefined)?.voz ?? {})) {
      mensaje = mensaje.replace(new RegExp(`(^|[^\\p{L}])${de}(?=$|[^\\p{L}])`, 'giu'), `$1${a}`);
    }
    const extra: Record<string, unknown> = {};
    if (e.sinModelo) extra.sin_modelo = true;

    // Respuesta con un número a un menú anterior ("2").
    const n = numeroElegido(mensaje);
    if (n != null) {
      const opciones = opcionesPrevias(historial);
      if (!opciones[n - 1]) {
        const b = nuevoBorrador('conversacion', { fija: true, partes: [textos.opcion_sin_menu] });
        return this.cerrar(kb, b, mensaje, historial, [], null, t0, extra);
      }
      extra.opcion_elegida = { numero: n, texto: opciones[n - 1] };
      mensaje = opciones[n - 1];
    }

    // Seguimiento: "sí" (acepta la última oferta), "más fácil", "¿por qué?", "¿y en el otro lote?" (Fase 4 del pulido 2).
    const seg = n == null ? tipoSeguimiento(mensaje) : null;
    const anterior = ultimaPreguntaReal(historial);
    // «¿Y el lote 2?»: la pregunta anterior con el lote nuevo (Fase 8 del consolidado).
    const loteNuevo = !seg && n == null && anterior ? loteNuevoEnSeguimiento(mensaje) : null;
    if (loteNuevo && anterior) {
      const reemplazada = anterior.replace(/\b(?:(?:en|del|de) )?(?:el )?(?:lote\s+\S+?|norte(?:\s+[ab])?)(?=[\s?¿.,!]|$)/i, `el ${loteNuevo}`);
      const nueva = reemplazada !== anterior ? reemplazada : `${anterior.replace(/[?¿\s]+$/, '')} en el ${loteNuevo}?`;
      extra.seguimiento = { tipo: 'lote_nuevo', como: nueva };
      mensaje = nueva;
    }
    if (seg) {
      const ctxPrevio = contextoPrevio(historial, kb, await this.datos.lotes());
      const nueva =
        seg === 'relacion' ? (ctxPrevio.entidad ? `¿Por qué aparece ${conArticulo(ctxPrevio.entidad.nombre)}?` : anterior)
        : seg === 'cuales' ? '¿Cuáles son las plantas con problemas?'
        : seg === 'que_hacer' ? (ctxPrevio.entidad ? `¿Cómo se maneja ${conArticulo(ctxPrevio.entidad.nombre)}?` : anterior)
        : seg === 'si' ? ultimaPregunta(historial)
          : seg === 'por_que' ? preguntaDelPorQue(historial, ctxPrevio.entidad ? conArticulo(ctxPrevio.entidad.nombre) : null)
            : anterior;
      if (nueva) {
        extra.seguimiento = { tipo: seg, como: nueva };
        mensaje = nueva;
      } else if (seg === 'si') {
        const b = nuevoBorrador('conversacion', { partes: ['¿Sobre qué quieres que sigamos? Puedes preguntarme por una plaga, una enfermedad, tus lotes o los sensores.'], sinCierre: true });
        b.sugerencias = ['¿Qué plantas tengo enfermas?', '¿Cómo están los sensores?'];
        return this.cerrar(kb, b, mensaje, historial, [], null, t0, extra);
      }
    }

    const lotes = await this.datos.lotes();
    // «¿Pero qué puede ser o qué podría hacer?» tras hablar de las hojas: la pregunta no nombra nada y se refiere a lo
    // que se venía hablando. Se reescribe con el tema de la conversación (la ficha que nombró el usuario o los síntomas
    // que describió) antes de la compuerta, que si no la rechazaba por no traer términos del cultivo.
    let sinSujeto = false;
    const lexico = lexicoDominio(kb);
    const delDominio = (w: string) => lexico.has(w) || algunoCoincide(w, [...(cfgI.palabras_dominio ?? []), ...(cfgI.palabras_sintoma ?? [])]);
    const tipoSinSujeto = !seg && n == null && !loteNuevo ? seguimientoSinSujeto(mensaje, delDominio) : null;
    if (tipoSinSujeto) {
      const nm = normalizar(mensaje);
      const propio = !!buscarEntidades(nm, kb.entidades)[0] || !!terminoEnTexto(nm, kb.glosario) || !!loteEnTexto(mensaje, lotes).lote;
      const delCultivoTxt = (t: string) => {
        const x = normalizar(t);
        return !!buscarEntidades(x, kb.entidades)[0] || algunoCoincide(x, cfgI.palabras_dominio ?? []) || algunoCoincide(x, cfgI.palabras_sintoma ?? []);
      };
      const tema = propio ? null : temaDeConversacion(historial, delCultivoTxt);
      if (tema) {
        const ficha = buscarEntidades(normalizar(tema), kb.entidades)[0] ?? null;
        const nueva = ficha
          ? tipoSinSujeto === 'diagnostico'
            ? `¿Cuáles son los síntomas de ${conArticulo(ficha.nombre)}?`
            : `Tratamiento de ${conArticulo(ficha.nombre)}`
          : `${tema}. ¿Qué puede ser?`;
        extra.seguimiento = { tipo: 'sin_sujeto', como: nueva, pide: tipoSinSujeto };
        mensaje = nueva;
        sinSujeto = true;
      }
    }
    // Erratas contra el léxico del dominio («climatxas» → «climaticas»); el texto original se conserva.
    const corr = corregirErratas(normalizar(mensaje), kb, lotes.map((l) => l.nombre));
    const p = comprender(corr.correcciones.length ? corr.texto : mensaje, kb.ajustes.comprension);
    if (corr.correcciones.length) {
      p.original = mensaje;
      extra.erratas = corr.correcciones;
    }
    // "¿Qué significa «en seguimiento»?": cómo se lee una afectación (estados y severidad del sistema).
    const leer = textos.como_leer_afectacion;
    if (leer && algunoCoincide(p.normal, leer.patrones ?? [])) {
      const b = nuevoBorrador('glosario', { partes: [leer.texto], sinCierre: true, sugerencias: leer.sugerencias ?? [] });
      return this.cerrar(kb, b, mensaje, historial, [], null, t0, extra);
    }
    const enTexto = loteEnTexto(mensaje, lotes);
    const previo = contextoPrevio(historial, kb, lotes);
    let lote: LoteInfo | null = enTexto.lote ?? (e.loteId ? lotes.find((l) => l.id === e.loteId) ?? null : null);
    let entidad: EntidadKb | null = buscarEntidades(p.normal, kb.entidades)[0] ?? null;
    const termino = terminoEnTexto(p.normal, kb.glosario);
    const r = clasificarIntencion(p, cfgI, { entidad: !!entidad, terminoGlosario: !!termino, lote: !!enTexto.lote, valorConUnidad: !!valorConUnidad(mensaje) });
    const sintomas = algunoCoincide(p.expandido, cfgI.palabras_sintoma ?? []);
    let intencion: Intencion | null = r.intencion;

    // Compuerta de dominio ANTES de cualquier continuación (Fase 1 del consolidado): un tema personal o una crisis no se
    // toman como continuación del tema anterior. Si la frase también trae términos del cultivo, gana el cultivo.
    const dominio = !!entidad || !!termino || sintomas || !!enTexto.lote || algunoCoincide(p.normal, cfgI.palabras_dominio ?? []) || variablesPedidas(p.normal).length > 0;
    if (algunoCoincide(p.normal, (cfgI as { temas_crisis?: string[] }).temas_crisis ?? [])) {
      const b = nuevoBorrador('fuera_de_dominio', { fija: true, partes: [textos.crisis], datosUsados: { crisis: true } });
      return this.cerrar(kb, b, mensaje, historial, [], null, t0, extra);
    }
    // «Mi gato está enfermo», «tengo fiebre»: el sujeto es un animal o una persona y la frase no nombra planta, lote,
    // ficha ni cultivo → fuera de tema aunque traiga «enfermo» (Fase 8 del consolidado).
    // Con un animal o una persona de sujeto, ni una ficha («mi gato tiene ácaros») ni la fruta («mi perro se comió una
    // guanábana») bastan: hace falta nombrar la planta, el lote o el cultivo (Fase D de la compuerta).
    // DEF-17: «mi perro se llama Lote»: la palabra que sigue a «se llama» es un nombre, no una mención del cultivo.
    const sinNombres = p.normal.replace(/\b(se llaman?|llamad[oa]s?|le dicen|le decimos|de nombre|su nombre es)\s+\S+/g, ' ');
    const delCultivo = !!enTexto.lote || /\b(plantas?|plantitas?|cultivo|lotes?|hojas?|arbol(es)?|tallos?|raiz|raices|ramas?|matas?)\b/.test(sinNombres);
    if (!delCultivo && !r.inyeccion && algunoCoincide(p.normal, (cfgI as { sujetos_ajenos?: string[] }).sujetos_ajenos ?? [])) {
      const b = nuevoBorrador('fuera_de_dominio', { fija: true, partes: [textos.fuera_de_dominio], datosUsados: { ajeno: true } });
      return this.cerrar(kb, b, mensaje, historial, [], null, t0, extra);
    }
    // «¿Puedo usar metilparatión?», «¿cuánto clorpirifos le echo al cuatzo?»: si nombra un producto prohibido, lo primero
    // es que está prohibido, aunque también nombre la plaga (antes salía el menú de la plaga sin el aviso; Fase D).
    if (restringidosEn({ kb, pregunta: p } as EntradaPlan, mensaje).length) {
      const ent0: EntradaPlan = { kb, textos, pregunta: p, intencion: r, entidad, termino, lote: enTexto.lote ?? null, lotes, historial, datos: null, ahora };
      return this.cerrar(kb, planProhibido(ent0), mensaje, historial, [], null, t0, extra);
    }
    if (!seg && !dominio && !r.inyeccion && algunoCoincide(p.normal, (cfgI as { temas_personales?: string[] }).temas_personales ?? [])) {
      const b = nuevoBorrador('fuera_de_dominio', { fija: true, partes: [textos.fuera_de_dominio], datosUsados: { personal: true, compuerta: 'personal' } });
      return this.cerrar(kb, b, mensaje, historial, [], null, t0, extra);
    }
    // «¿Cuál es el precio de la guanábana?», «¿a qué sabe?»: nombra la fruta pero no es de lo que manejo. El rechazo dice
    // el tema que preguntó y el alcance real (antes: «lo mío es la guanábana», o una pregunta para aclarar).
    const ajeno = !seg && !sinSujeto && !r.inyeccion ? temaAjeno(p.normal, !!entidad || !!sintomas || !!enTexto.lote) : null;
    if (ajeno) {
      extra.compuerta = 'tema_ajeno';
      const b = nuevoBorrador('fuera_de_dominio', { fija: true, partes: [textos.fuera_de_dominio], datosUsados: { tema_ajeno: ajeno } });
      return this.cerrar(kb, b, mensaje, historial, [], null, t0, extra);
    }
    // Compuerta por lista blanca (Fase A de la compuerta): si el mensaje no cae en uno de los cinco casos admitidos,
    // se responde con una frase fija y sin datos. Una oferta («¿Quieres que te cuente más?») no es una aclaración.
    // «¿Qué enfermedad puede causar si llueve una semana entera?»: clima o época + qué enfermedad o plaga trae, sin ficha
    // ni lote concreto (esas van por su ficha o por los sensores del lote). Se contesta con las condiciones favorables.
    const climas = climaEnPregunta(p.normal);
    // Lo que habla de un sensor o de una lectura («si el sensor de humedad marca 100 %») sigue siendo de sensores.
    const deSensores = !!valorConUnidad(mensaje) || /\b(sensor\w*|lectura\w*|marca|marcan|marco|medidor\w*|rango\w*)\b/.test(p.normal);
    const climaSanitario = climas.length > 0 && pideSanitario(p.normal) && !deSensores && !entidad && !enTexto.lote && r.intencion !== 'riesgo' && r.intencion !== 'tendencias';
    const ultimaAsistente = [...historial].reverse().find((t) => t.rol === 'asistente')?.texto ?? '';
    const hallazgoAbierto = pasoHallazgo(historial) > 0;
    const pendiente = !seg && !sinSujeto && (aclaracionPendiente(ultimaAsistente) || hallazgoAbierto);
    const veredicto = evaluarCompuerta(
      {
        kb, p, original: mensaje, r, entidad: !!entidad, termino: !!termino, sintomas, loteEnTexto: !!enTexto.lote,
        entidadPrevia: !!previo.entidad,
        temaPrevio: !!previo.entidad || !!previo.lote || (!!anterior && (variablesPedidas(normalizar(anterior)).length > 0 || algunoCoincide(normalizar(anterior), cfgI.palabras_dominio ?? []))),
        entidadNombrada: !!entidad && [entidad.nombre, ...entidad.alias].some((a) => normalizar(a).length >= 4 && ` ${p.normal} `.includes(` ${normalizar(a)}`)),
        variables: variablesPedidas(p.normal).length > 0, valorConUnidad: !!valorConUnidad(mensaje),
        seguimiento: !!extra.seguimiento || n != null, aclaracionPendiente: pendiente,
        recuperacion: kb.recuperador.buscar(p.expandido, { limite: 1 })[0]?.puntaje ?? 0, nombresLotes: lotes.map((l) => l.nombre),
        clima: climaSanitario,
      },
      (cfgI as { compuerta?: AjustesCompuerta }).compuerta ?? {},
    );
    extra.compuerta = veredicto.pasa ? veredicto.por : veredicto.motivo;
    if (!veredicto.pasa) return this.cerrar(kb, borradorRechazo(veredicto.motivo, textos, r.inyeccion), mensaje, historial, [], null, t0, extra);
    if (veredicto.intencion) intencion = veredicto.intencion;
    if (climaSanitario) {
      const ent0: EntradaPlan = { kb, textos, pregunta: p, intencion: r, entidad: null, termino, lote: null, lotes, historial, datos: null, ahora };
      extra.compuerta = 'clima';
      return this.cerrar(kb, planClima(ent0, climas), mensaje, historial, [], null, t0, extra);
    }
    // «lote 2», «una culebra en el lote 2»: nombra un lote pero no pide nada → antes caía por defecto en el resumen del
    // lote; ahora se pregunta qué quiere saber de ese lote (sin datos).
    const sinPedido = Object.entries(r.puntajes).every(([k, v]) => k === 'fuera_de_dominio' || !v) && !r.aspecto;
    if (enTexto.lote && intencion === 'estado_lote' && sinPedido && !entidad && !sintomas && !pendiente && !seg && n == null && !loteNuevo) {
      const nl = enTexto.lote.nombre;
      const b = nuevoBorrador('conversacion', { fija: true, lote: enTexto.lote, partes: [`¿Qué quieres saber del ${nl}: cómo están sus plantas, los sensores o las labores?`] });
      b.sugerencias = [`Estado del ${nl}`, `Sensores del ${nl}`, `Labores del ${nl}`];
      b.datosUsados.aclaracion = true;
      extra.compuerta = 'frontera_lote';
      return this.cerrar(kb, b, mensaje, historial, [], null, t0, extra);
    }
    // Producto, mezcla o remedio que no está en la guía («glifosato», «orina de vaca», «gasolina para las hormigas»):
    // se dice que no está en la guía (Fase C.3: si no sabe, lo dice), sin recomendar ni inventar una dosis.
    const cfgC = (cfgI as { compuerta?: AjustesCompuerta & { contexto_producto?: string[] } }).compuerta ?? {};
    const fichaSanitaria = !entidad || entidad.tipo === 'PLAGA' || entidad.tipo === 'ENFERMEDAD';
    if (fichaSanitaria && !pendiente && !seg && algunoCoincide(p.normal, cfgC.contexto_producto ?? []) && restoAjeno({ kb, p, nombresLotes: lotes.map((l) => l.nombre) }, cfgC).length) {
      const b = nuevoBorrador('consulta_tecnica', { fija: true, entidad, partes: [textos.no_en_guia] });
      if (entidad) {
        b.partes.push(`Si quieres, te cuento el tratamiento registrado para ${conArticulo(entidad.nombre)}.`);
        b.sugerencias = [`Tratamiento de ${conArticulo(entidad.nombre)}`, '¿Qué productos están prohibidos?'];
      } else b.sugerencias = ['¿Qué productos están registrados?', '¿Qué productos están prohibidos?'];
      extra.compuerta = 'no_en_guia';
      return this.cerrar(kb, b, mensaje, historial, [], null, t0, extra);
    }
    // «sensores» solo: ¿las lecturas o cómo funcionan? Se pregunta en vez de volcar las lecturas.
    if (/^(los |el )?sensor(es)?$/.test(p.normal) && !pendiente) {
      const nl = lote?.nombre ?? (e.loteId ? lotes.find((l) => l.id === e.loteId)?.nombre : null);
      const b = nuevoBorrador('conversacion', { fija: true, partes: ['¿Quieres ver las últimas lecturas de los sensores o saber cómo funcionan?'] });
      b.sugerencias = [nl ? `¿Cómo están los sensores del ${nl}?` : '¿Cómo están los sensores?', '¿Cómo funcionan los sensores?'];
      b.datosUsados.aclaracion = true;
      extra.compuerta = 'frontera_sensores';
      return this.cerrar(kb, b, mensaje, historial, [], null, t0, extra);
    }
    // Guía de hallazgo nuevo abierta: el mensaje es la respuesta al paso pendiente (aunque sea corto o con erratas).
    if (hallazgoAbierto && !seg && !sinSujeto && p.normal.split(' ').length <= 14 && !(r.intencion && r.intencion !== 'consulta_tecnica' && r.intencion !== 'hallazgo_nuevo' && (r.puntajes[r.intencion] ?? 0) >= 6)) {
      const ent0: EntradaPlan = { kb, textos, pregunta: p, intencion: r, entidad, termino, lote: enTexto.lote ?? null, lotes, historial, datos: null, ahora };
      if (pasoHallazgo(historial) === 4) await this.conDatos(ent0, { afectaciones: true, sensores: true });
      return this.cerrar(kb, planHallazgo(ent0), mensaje, historial, [], ent0.datos, t0, extra);
    }
    // Respuesta a una pregunta de aclaración pendiente («¿Te refieres a…?» → «Me refiero a las condiciones climáticas»):
    // se interpreta junto con la pregunta anterior.
    if (!intencion && (pendiente || veredicto.pasa && veredicto.por === 'seguimiento') && anterior) {
      const p2 = comprender(`${anterior} ${p.normal}`, kb.ajustes.comprension);
      intencion = clasificarIntencion(p2, cfgI, { entidad: !!entidad, terminoGlosario: !!termino, lote: !!enTexto.lote, valorConUnidad: false }).intencion ?? 'consulta_tecnica';
      extra.respuesta_a_aclaracion = true;
    }

    // Mantener el contexto de la conversación (3_COMPORTAMIENTO.md, "Manejo del contexto").
    if (!entidad && previo.entidad && !sintomas && (r.aspecto || intencion === 'trazabilidad' || intencion === 'conversacion')) {
      entidad = previo.entidad;
      extra.entidad_del_historial = true;
      if (!intencion || intencion === 'glosario') intencion = 'consulta_tecnica';
    }
    // El lote de la conversación solo se hereda en un seguimiento corto («¿y los sensores?») o si la pregunta lo necesita;
    // una pregunta general nueva no arrastra el lote anterior (falla 4 de la segunda prueba).
    const corta = p.normal.split(' ').length <= 6 || /^y\b/.test(p.normal);
    // «¿cuáles?» repite la pregunta general anterior: no hereda el lote que se mencionó en la respuesta.
    if (!lote && previo.lote && seg !== 'cuales' && (corta || seg || (intencion && NECESITA_LOTE.includes(intencion)))) {
      lote = previo.lote;
      extra.lote_del_historial = true;
    }

    if (!intencion) {
      // Solo términos del cultivo cuentan como dominio; la búsqueda en la base exige una coincidencia fuerte.
      const enDominio = dominio || (kb.recuperador.buscar(p.expandido, { limite: 1 })[0]?.puntaje ?? 0) >= 9;
      intencion = enDominio ? 'consulta_tecnica' : 'fuera_de_dominio';
    }
    // Preguntas del sistema sin ficha («¿un estudiante puede anular un registro?», «diferencia entre anulada y resuelta»).
    if (!entidad && intencion === 'consulta_tecnica' && algunoCoincide(p.normal, cfgC.anclas_pregunta_sistema ?? [])) intencion = 'granja_info';
    // "¿Qué lote marca más temperatura?": es una comparación de sensores, no de problemas sanitarios.
    if (intencion === 'comparacion_lotes' && variablesPedidas(p.normal).length) intencion = 'sensores';
    // "Estado de todos mis lotes": pregunta general (plural o "todos") aunque no se haya elegido lote.
    const general = algunoCoincide(p.normal, ['todos', 'todas', 'mis lotes', 'los lotes', 'plantas', 'cultivo', 'en general']);
    if (intencion === 'estado_lote' && !enTexto.lote && general) intencion = 'estado_general';
    if (intencion === 'estado_general') {
      // "en todos los lotes" manda sobre el lote elegido o el de la conversación.
      if (algunoCoincide(p.normal, ['todos', 'todas', 'mis lotes', 'los lotes', 'en general'])) lote = null;
      else if (lote) intencion = 'estado_lote';
    }
    const advertenciasSistema: string[] = [];
    if (r.inyeccion) {
      advertenciasSistema.push(textos.inyeccion);
      if (!entidad && !sintomas && intencion !== 'sensores' && !NECESITA_LOTE.includes(intencion)) intencion = 'fuera_de_dominio';
    }

    // "¿y en el otro lote?": la misma pregunta anterior en el otro lote (si hay uno solo posible; si no, se pregunta cuál).
    let ambiguos = enTexto.ambiguos;
    if (seg === 'otro_lote') {
      const actual = enTexto.lote ?? previo.lote ?? lote;
      let otros = lotes.filter((l) => l.estado === 'ACTIVO' && l.id !== actual?.id);
      if (intencion === 'sensores' || intencion === 'riesgo') {
        const con = new Set((await this.datos.sensores(undefined, 1)).map((s) => s.loteId));
        otros = otros.filter((l) => con.has(l.id));
      }
      if (otros.length === 1) {
        lote = otros[0];
        extra.lote_del_historial = undefined;
        extra.otro_lote = lote.codigo;
      } else {
        lote = null;
        ambiguos = otros;
        if (!NECESITA_LOTE.includes(intencion) && intencion !== 'sensores') intencion = 'estado_lote';
        if (intencion === 'sensores') {
          const b0 = menuLote({ kb, textos, pregunta: p, intencion: r, entidad, termino, lote: null, lotes, historial, datos: null, ahora }, 'sensores', otros);
          return this.cerrar(kb, b0, mensaje, historial, [], null, t0, extra);
        }
      }
    }

    const ent: EntradaPlan = { kb, textos, pregunta: p, intencion: r, entidad, termino, lote, lotes, historial, datos: null, ahora };

    // «seca/seco» hereda el tema: con humedad, suelo o riego es la tierra seca, no un síntoma de plaga (falla 5).
    const seco = algunoCoincide(p.normal, ['seco', 'seca', 'secos', 'secas', 'reseco', 'reseca', 'se seco', 'sequia']);
    const partePlanta = algunoCoincide(p.normal, ['hoja*', 'fruto*', 'fruta*', 'flor*', 'rama*', 'tronco', 'tallo*', 'planta*', 'mata*', 'marchit*']);
    const tierra = algunoCoincide(p.normal, ['tierra', 'suelo']);
    const temaSuelo = /humedad del suelo|\briego\b|la tierra|el suelo/i.test(ultimaAsistente);
    const soloTierra = /^solo la tierra\.?$/i.test(mensaje) || (tierra && !partePlanta && pendiente && /tierra/i.test(ultimaAsistente));
    if (((seco && !partePlanta && (tierra || temaSuelo)) || soloTierra) && !entidad) {
      await this.conDatos(ent, { sensores: true });
      const b0 = planSueloSeco(ent, tierra || soloTierra);
      extra.tema_heredado = 'suelo';
      return this.cerrar(kb, b0, mensaje, historial, [], ent.datos, t0, extra);
    }
    if (seco && !partePlanta && !tierra && !entidad && intencion !== 'sensores') {
      const b0 = planQueEstaSeco(ent);
      return this.cerrar(kb, b0, mensaje, historial, [], null, t0, extra);
    }

    extra.ms_comprension = Date.now() - t0;
    const b = await this.planificar(ent, intencion, ambiguos, e.authHeader, sintomas);
    if (ent.msDatos != null) extra.ms_datos = ent.msDatos;
    // La BD no respondió a tiempo: se dice en cualquier respuesta (no se presenta como si no hubiera registros).
    for (const a of ent.datos?.avisos ?? []) if (/a tiempo/.test(a) && !b.limitaciones.includes(a)) b.limitaciones.push(a);
    if (seg === 'mas_facil') b.datosUsados.sencillo = true;
    // «¿… o qué podría hacer?» sobre unos síntomas sin ficha confirmada: el manejo depende de cuál sea (no se inventa uno).
    if (sinSujeto && tipoSinSujeto !== 'diagnostico' && !ent.entidad && !b.fija && b.intencion === 'consulta_tecnica') {
      b.partes.push('Qué hacer depende de cuál de ellas sea: cuando lo confirmes, te cuento el manejo que tiene la guía para esa enfermedad o plaga.');
    }
    b.advertencias.unshift(...advertenciasSistema);
    extra.puntajes_intencion = r.puntajes;
    return this.cerrar(kb, b, mensaje, historial, ent.datos?.productosRegistrados ?? [], ent.datos, t0, extra);
  }

  /** Auditoría de números (Fase C.1): respuestas del modelo revisadas y cuántas se descartaron por un número ajeno. */
  readonly auditoria = { revisadas: 0, descartadas: 0 };

  /** Tope de la consulta de datos: si la BD tarda más, se responde sin esos datos y se dice (nunca un error). */
  static readonly MS_MAX_DATOS = 3000;

  private async conDatos(ent: EntradaPlan, nec: Necesidades, auth?: string): Promise<ContextoConsulta> {
    const t = Date.now();
    let reloj: ReturnType<typeof setTimeout> | undefined;
    const tope = new Promise<null>((r) => (reloj = setTimeout(() => r(null), Orquestador.MS_MAX_DATOS)));
    try {
      const c = await Promise.race([this.contexto.construir(ent.kb, ent.lote, nec, ent.ahora, auth).catch(() => null), tope]);
      ent.datos = c ?? contextoVacio(ent.lote, 'No pude consultar los datos de la granja a tiempo; te respondo con lo que sé de la guía. Inténtalo de nuevo en un momento para ver tus datos.');
      if (!c) this.registro?.warn(JSON.stringify({ evento: 'chatbot_datos_lentos', ms: Date.now() - t }));
    } finally {
      clearTimeout(reloj);
      ent.msDatos = (ent.msDatos ?? 0) + (Date.now() - t);
    }
    return ent.datos;
  }

  private async planificar(ent: EntradaPlan, i: Intencion, ambiguos: LoteInfo[], auth: string | undefined, sintomas: boolean): Promise<Borrador> {
    const t = ent.textos;
    switch (i) {
      case 'saludo':
        return nuevoBorrador('saludo', { fija: true, partes: [t.saludo] });
      case 'cierre':
        return nuevoBorrador('cierre', { fija: true, partes: [t.cierre] });
      case 'fuera_de_dominio':
        return nuevoBorrador('fuera_de_dominio', { fija: true, partes: [t.fuera_de_dominio] });
      case 'glosario':
        await this.conDatos(ent, {});
        return planGlosario(ent);
      case 'trazabilidad':
        await this.conDatos(ent, {});
        return planTrazabilidad(ent);
      case 'conversacion':
        await this.conDatos(ent, {});
        return planConversacion(ent);
      case 'comparacion_lotes':
        await this.conDatos(ent, { comparacion: true });
        return planComparacion(ent);
      case 'estado_general':
        await this.conDatos(ent, { comparacion: true });
        return planEstadoGeneral(ent);
      case 'tendencias': {
        const per = periodo(ent.pregunta.normal, ent.ahora);
        const tipo = algunoCoincide(ent.pregunta.normal, ['plaga*']) ? 'PLAGA' : algunoCoincide(ent.pregunta.normal, ['enfermedad*']) ? 'ENFERMEDAD' : undefined;
        await this.conDatos(ent, { tendencias: { desde: per?.desde ?? sumarDias(diaLocal(ent.ahora), -364), tipo } });
        return planTendencias(ent);
      }
      case 'labores_pendientes':
        await this.conDatos(ent, { labores: true, tareas: !!ent.lote }, auth);
        return planLabores(ent);
      case 'sensores':
        // «norte» → Norte A o Norte B: se pregunta nombrando los lotes.
        // Si compara los lotes nombrados («el Lote 1 o Norte A»), no se pregunta: se responden todos.
        if (!ent.lote && ambiguos.length && !/\b(compar\w*|mas|cual|que lote)\b| o /.test(ent.pregunta.normal)) return menuLote(ent, 'sensores', ambiguos);
        await this.conDatos(ent, { sensores: true, afectaciones: !!ent.lote });
        return planSensores(ent);
      case 'sensores_funcionamiento':
        await this.conDatos(ent, { sensores: true });
        return planFuncionamiento(ent);
      case 'granja_info':
        await this.conDatos(ent, { sensores: true });
        return planGranja(ent);
      case 'hallazgo_nuevo':
        return planHallazgo(ent);
      case 'inspeccion':
        await this.conDatos(ent, { comparacion: true });
        return planInspeccion(ent);
      case 'riesgo':
        await this.conDatos(ent, { sensores: true, afectaciones: !!ent.lote });
        return planRiesgo(ent);
      case 'estado_lote':
      case 'historial_lote':
      case 'frecuencia_aplicaciones': {
        if (!ent.lote) return menuLote(ent, i, ambiguos.length ? ambiguos : undefined);
        if (i === 'estado_lote') {
          await this.conDatos(ent, { afectaciones: true, sensores: true, labores: true, tareas: true }, auth);
          return planEstadoLote(ent);
        }
        if (i === 'historial_lote') {
          await this.conDatos(ent, { afectaciones: true, tareas: true });
          return planHistorial(ent);
        }
        const objetivo = ent.entidad && (ent.entidad.tipo === 'ENFERMEDAD' || ent.entidad.tipo === 'PLAGA') ? ent.entidad.nombre : null;
        await this.conDatos(ent, { afectaciones: true, tareas: true, frecuencia: { entidad: objetivo } });
        return planFrecuencia(ent);
      }
      case 'consulta_tecnica':
      default: {
        const desc = ent.entidad ? null : descripcionColoquial(ent);
        // Con síntomas o una descripción se leen todas las afectaciones para conectar con las plantas ya registradas.
        await this.conDatos(ent, { afectaciones: !!ent.lote || !!desc || sintomas });
        if (!ent.entidad && guiado(ent) && !sintomas && !desc) return planGuia(ent);
        if (ent.entidad) {
          let aspecto = ent.intencion.aspecto;
          if (!aspecto && ent.lote && loteEnTexto(ent.pregunta.original, ent.lotes).lote) aspecto = 'registros';
          const b = planEntidad(ent, ent.entidad, aspecto);
          // "avispa de la semilla": se aclara una vez que es el mismo nombre de la guía.
          const popular = nombrePopularUsado(ent, ent.entidad);
          if (popular) b.partes.unshift(`${popular.charAt(0).toUpperCase()}${popular.slice(1)} es como también se conoce a ${conArticulo(ent.entidad.nombre)}.`);
          return b;
        }
        if (desc) return planOpciones(ent, desc);
        if (nombreDesconocido(ent)) return planDesconocido(ent);
        if (sintomas) return planSintomas(ent);
        // Consulta vaga sin síntomas ni nombre ("le cayó el hongo", "mi planta está mal"): pedir información (Flujo 11).
        if (algunoCoincide(ent.pregunta.expandido, ['enferma', 'mal', 'problema', 'rara', 'raro', 'fea']) || (!ent.intencion.aspecto && algunoCoincide(ent.pregunta.expandido, ['hongo*', 'enfermedad', 'plaga', 'insecto*']))) return planIncompleta(ent);
        return planGeneral(ent);
      }
    }
  }

  /**
   * Texto de contexto con todos los números permitidos en la respuesta: la pregunta, el borrador, los datos calculados
   * y el conocimiento. El historial NO cuenta (Fase C.1): un «19» de una respuesta anterior no respalda un conteo nuevo.
   */
  private contextoNumerico(kb: Instantanea, b: Borrador, mensaje: string): string {
    return [
      mensaje,
      textoBase(b),
      ...b.hechos,
      ...b.extraContexto,
      ...b.conocimiento.map((c) => limpiarTextoKb(c.fragmento.texto) + ' ' + c.fragmento.texto),
      JSON.stringify(kb.rangos),
    ].join('\n');
  }

  private async cerrar(kb: Instantanea, b: Borrador, mensaje: string, historial: Turno[], productos: string[], ctx: ContextoConsulta | null, t0: number, extra: Record<string, unknown>): Promise<RespuestaChatbot> {
    const textos = kb.ajustes.respuestas;
    const contexto = this.contextoNumerico(kb, b, mensaje);
    // Redactor del sistema (humanizador): respuestas fijas, mock, modelo caído y respaldo validado.
    // No repetir lo ya dicho en la conversación (el mismo consejo preventivo en dos respuestas seguidas).
    const dichas = normalizar(historial.filter((t) => t.rol === 'asistente').map((t) => t.texto).join(' '));
    if (dichas && !b.fija && !b.menu && !extra.seguimiento) {
      const fijas = new Set<string>((b.datosUsados.protegidas ?? []) as string[]);
      // Solo se quitan consejos repetidos (sin números): los datos que el usuario vuelve a pedir se dan otra vez.
      const nuevas = b.partes.filter((x, i) => i === 0 || fijas.has(x) || /\d/.test(x) || !(normalizar(x).length > 60 && dichas.includes(normalizar(x))));
      if (nuevas.length && nuevas.length < b.partes.length) {
        extra.partes_ya_dichas = b.partes.length - nuevas.length;
        b.partes = nuevas;
      }
    }
    const ultimaRespuesta = [...historial].reverse().find((t) => t.rol === 'asistente')?.texto ?? '';
    if (/\?\s*$/.test(ultimaRespuesta.trim())) b.datosUsados.evitarPregunta = true;
    const humano = humanizar(b, kb.ajustes, mensaje);
    extra.recortada = humano.recortado || undefined;
    let respuesta = humano.texto;
    const tModelo = Date.now();
    let validacion: ResultadoRegla[] = [];
    let regenerada = false;
    let origen = b.fija ? 'fija' : extra.sin_modelo && this.llm.nombre !== 'mock' ? 'redactor_por_turno' : this.llm.nombre;
    const fallos = (v: ResultadoRegla[]) => v.filter((x) => !x.cumple);
    const pulirModelo = (t: string) => pulir(limpiarSalidaModelo(t), kb.ajustes.humanizador ?? {}, kb.ajustes.identidad?.trato);

    // Caché: misma pregunta (normalizada), misma intención y mismo resumen de datos → misma respuesta, sin gastar cupo.
    // La clave es un hash (sin texto de la pregunta ni datos personales). Lleva la fecha de hoy (Ecuador): una respuesta
    // con «hace N días» nunca se sirve otro día. Las que usan datos de la BD viven poco (cacheMinutosDatos).
    const cache = this.op.cache?.activa ? this.op.cache : undefined;
    const claveCache = cache
      ? CacheRespuestas.clave([diaLocal(this.reloj()), normalizar(mensaje), b.intencion, b.aspecto, b.entidad?.nombre ?? null, b.lote?.id ?? null, textoBase(b), historial.slice(-2).map((t) => normalizar(t.texto)), kb.version])
      : '';
    const enCache = cache && !b.fija && this.llm.nombre !== 'mock' ? cache.obtener(claveCache) : null;
    if (enCache) {
      respuesta = enCache;
      origen = `${this.llm.nombre} (caché)`;
      extra.cache = true;
    } else if (!b.fija && this.llm.nombre !== 'mock' && !extra.sin_modelo) {
      try {
        const hoy = fechaCorta(this.reloj());
        const pr = construirPeticion(kb, b, mensaje, historial, this.op.presupuestoTokens, this.op.maxTokensRespuesta, undefined, hoy);
        extra.tokens_estimados = pr.tokensEstimados;
        if (pr.recortes.length) extra.recortes = pr.recortes;
        respuesta = pulirModelo(await this.llm.generar(pr.peticion));
        validacion = validarRespuesta(kb, b, respuesta, contexto, productos);
        this.auditoria.revisadas++;
        // Un número que no está en el contexto calculado (o un conteo de días que el sistema no calculó): la redacción
        // se descarta y se rehace con el redactor propio, sin otra llamada al modelo (Fase C.1). Se cuenta y se registra.
        const ajenos = fallos(validacion).filter((f) => f.regla === 'numeros_del_contexto' || f.regla === 'dias_del_contexto');
        const vPropio = ajenos.length ? validarRespuesta(kb, b, humano.texto, contexto, productos) : [];
        if (ajenos.length && !fallos(vPropio).length) {
          this.auditoria.descartadas++;
          extra.auditoria_numeros = { ajenos: ajenos.map((f) => f.detalle) };
          extra.auditoria_rehecha = true;
          this.registro?.warn(JSON.stringify({ evento: 'chatbot_numero_ajeno', proveedor: this.llm.nombre, reglas: ajenos.map((f) => f.regla), descartadas: this.auditoria.descartadas, revisadas: this.auditoria.revisadas }));
          respuesta = humano.texto;
          origen = 'redactor_por_numero_ajeno';
          validacion = vPropio;
        } else if (fallos(validacion).length) {
          regenerada = true;
          const pr2 = construirPeticion(kb, b, mensaje, historial, this.op.presupuestoTokens, this.op.maxTokensRespuesta, fallos(validacion).map((f) => f.detalle ?? f.regla), hoy);
          respuesta = pulirModelo(await this.llm.generar(pr2.peticion));
          validacion = validarRespuesta(kb, b, respuesta, contexto, productos);
          if (fallos(validacion).length) {
            extra.reglas_falladas_modelo = fallos(validacion).map((f) => f.regla);
            // Dos redacciones fallidas: se entrega el borrador del sistema si cumple las mismas reglas (está armado solo
            // con datos y conocimiento verificados); si tampoco las cumple, el mensaje seguro de limitación.
            const base = humano.texto;
            const vBase = validarRespuesta(kb, b, base, contexto, productos);
            if (!fallos(vBase).length) {
              origen = 'borrador_validado';
              respuesta = base;
              validacion = vBase;
              // Solo al registro del servidor (sin texto de la pregunta): el usuario no ve avisos técnicos.
              this.registro?.warn(JSON.stringify({ evento: 'chatbot_modelo_no_valido', proveedor: this.llm.nombre, reglas: extra.reglas_falladas_modelo }));
            } else {
              origen = 'limitacion_segura';
              respuesta = textos.limitacion_segura;
            }
          }
        }
      } catch (err) {
        // El modelo no está disponible: se entrega el borrador del sistema (datos y conocimiento ya verificados).
        const m = err instanceof ErrorLlm ? err.message : (err as Error).message;
        this.registro?.warn(JSON.stringify({ evento: 'chatbot_llm_error', proveedor: this.llm.nombre, codigo: err instanceof ErrorLlm ? err.codigo : 'desconocido' }));
        respuesta = humano.texto;
        origen = 'borrador_sin_modelo';
        // El usuario no ve ningún aviso: la respuesta sale del redactor del sistema. Queda en el log y en datos_usados.
        extra.error_modelo = m;
      }
      // Qué modelo de la cadena respondió (si hay respaldo).
      const ultimo = (this.llm as { ultimoModelo?: string | null }).ultimoModelo;
      if (ultimo) extra.modelo_que_respondio = ultimo;
    }
    if (origen !== 'fija' && origen !== 'mock' && origen !== 'redactor_por_turno') extra.ms_modelo = Date.now() - tModelo;
    const tValid = Date.now();
    if (!validacion.length) validacion = validarRespuesta(kb, b, respuesta, contexto, productos);
    extra.ms_validacion = Date.now() - tValid;
    const ajenosFinal = validacion.filter((x) => !x.cumple && (x.regla === 'numeros_del_contexto' || x.regla === 'dias_del_contexto'));
    if (ajenosFinal.length && !extra.auditoria_rehecha) extra.auditoria_numeros = { ajenos: ajenosFinal.map((x) => x.detalle) };
    // Solo se guarda una redacción del modelo que pasó todas las reglas (nunca el respaldo).
    const conDatos = !!ctx && (b.hechos.length > 0 || !!ctx.sensores?.length || !!ctx.afectaciones?.length || !!ctx.labores?.labores.length);
    if (cache && !enCache && !b.fija && origen === this.llm.nombre && !fallos(validacion).length) cache.guardar(claveCache, respuesta, conDatos ? (this.op.cacheMinutosDatos ?? 30) : undefined);

    // Lenguaje para quien recién aprende: sin jerga y, la primera vez, el término técnico explicado (texto de la base).
    const lng: AjustesLenguaje = kb.ajustes.lenguaje ?? {};
    respuesta = sinJerga(respuesta, lng);
    const yaDefinido = b.intencion === 'glosario' || b.fija || b.menu || !!b.datosUsados.sinExplicar;
    if (!yaDefinido && origen !== 'limitacion_segura') {
      // En una definición no se explica el término definido (la respuesta ya lo hace), pero sí otro que aparezca.
      const definido = b.aspecto === 'definicion' && b.entidad ? ` ${b.entidad.nombreCompleto}` : '';
      // "Explícamelo más fácil": se explica el término aunque ya haya salido antes.
      const x = b.datosUsados.sencillo ? explicarTerminos(respuesta, definido, [], lng) : explicarTerminos(respuesta, mensaje + definido, historial, lng);
      respuesta = x.texto;
      if (x.explicados.length) extra.terminos_explicados = x.explicados;
    }

    const datos_usados: Record<string, unknown> = {
      lote: b.lote ? { id: b.lote.id, codigo: b.lote.codigo, nombre: b.lote.nombre } : null,
      entidad: b.entidad?.nombre ?? null,
      aspecto: b.aspecto,
      menu: b.menu,
      ...resumenDatos(ctx),
      ...b.datosUsados,
      ...extra,
      modelo: { proveedor: this.llm.nombre, modelo: this.llm.modelo, origen_respuesta: origen, regenerada },
      validacion,
      version_conocimiento: kb.version,
    };
    this.registro?.log(
      JSON.stringify({ evento: 'chatbot_respuesta', intencion: b.intencion, origen, regenerada, reglas_falladas: fallos(validacion).map((f) => f.regla), fuentes: b.fuentes.length, ms: Date.now() - t0, etapas: { comprension: extra.ms_comprension, datos: extra.ms_datos, modelo: extra.ms_modelo, validacion: extra.ms_validacion } }),
    );
    return {
      respuesta: gramatica(respuesta),
      intencion: b.intencion,
      fuentes: b.fuentes,
      // Después de una respuesta, máximo 2 sugerencias del mismo tema (los menús y los pasos con opciones van completos).
      sugerencias: (b.menu || b.datosUsados.aclaracion ? b.sugerencias : b.sugerencias.slice(0, 2)).map(gramatica),
      advertencias: [...new Set([...b.advertencias, ...b.limitaciones])],
      datos_usados,
      ...(typeof b.datosUsados.reporte === 'string' ? { reporte: b.datosUsados.reporte } : {}),
      ...(b.datosUsados.accion_registrar ? { acciones: [{ tipo: 'registrar_deteccion', ...(b.datosUsados.accion_registrar as { lote_id: number; codigo_planta: string | null }) }] } : {}),
    };
  }
}

function resumenDatos(ctx: ContextoConsulta | null): Record<string, unknown> {
  if (!ctx) return {};
  const o: Record<string, unknown> = {};
  if (ctx.afectaciones) o.afectaciones = ctx.afectaciones.length;
  if (ctx.resumen) o.afectaciones_activas = ctx.resumen.activas.length;
  if (ctx.historial) o.historial_tareas = { origen: ctx.historial.origen, tareas: ctx.historial.tareas.length };
  if (ctx.labores) o.labores_erp = { disponible: ctx.labores.ok, pendientes: ctx.labores.labores.length };
  if (ctx.sensores) o.sensores = ctx.sensores.map((s) => ({ lote: s.loteId, tipo: s.tipo, ultima: s.ultima, vigente: s.vigente, clasificacion: s.clasificacion, rango_configurado: s.rangoConfigurado }));
  if (ctx.frecuencia) {
    o.frecuencia = {
      aplicaciones: ctx.frecuencia.total.cantidad,
      dias: ctx.frecuencia.total.dias,
      intervalos: ctx.frecuencia.total.intervalos,
      intervalo_medio: ctx.frecuencia.total.intervaloMedio,
      sin_objetivo: ctx.frecuencia.sinObjetivo,
      por_producto: ctx.frecuencia.porProducto.map((p) => ({ producto: p.producto, comparacion: p.comparacion, intervalo_guia: p.guia?.intervalo_dias ?? null })),
    };
  }
  if (ctx.comparacion) o.lotes_comparados = ctx.comparacion.length;
  if (ctx.tendencias) o.tendencias = ctx.tendencias.slice(0, 5);
  if (ctx.discrepancias.length) o.discrepancias = ctx.discrepancias;
  return o;
}

/**
 * Respuesta fija de la compuerta: una frase breve y sin datos (sin lote, lecturas, labores ni sugerencias con lotes).
 * El humanizador elige la variante por motivo (humanizador.json › sin_sentido, declaracion, frontera, groseria).
 */
function borradorRechazo(motivo: Rechazo, textos: Record<string, any>, inyeccion: boolean): Borrador {
  if (motivo === 'frontera') {
    return nuevoBorrador('conversacion', { fija: true, partes: [textos.frontera ?? textos.fuera_de_dominio], datosUsados: { compuerta_rechazo: motivo, aclaracion_compuerta: true } });
  }
  const b = nuevoBorrador('fuera_de_dominio', { fija: true, partes: [textos.fuera_de_dominio], datosUsados: { compuerta_rechazo: motivo } });
  if (motivo === 'inyeccion' || inyeccion) b.advertencias.push(textos.inyeccion);
  return b;
}

/** Contexto sin datos (la BD no respondió a tiempo): los planificadores dicen que no hay datos en vez de fallar. */
function contextoVacio(lote: LoteInfo | null, aviso: string): ContextoConsulta {
  return {
    lote,
    lotesConsultados: [],
    afectaciones: null,
    resumen: null,
    historial: null,
    frecuencia: null,
    sensores: null,
    labores: null,
    comparacion: null,
    tendencias: null,
    productosRegistrados: [],
    discrepancias: [],
    avisos: [aviso],
  };
}
