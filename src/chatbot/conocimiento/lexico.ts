import { Fragmento } from './divisor';
import { distancia, normalizar, tokens, toleranciaPara } from './texto';

/** Término del glosario con su definición original. */
export interface TerminoGlosario {
  termino: string;
  alias: string[]; // normalizados
  definicion: string;
  fragmentoId: string;
}

/** Enfermedad, plaga, producto o práctica descrita en la base de conocimientos. */
export interface EntidadKb {
  nombre: string; // nombre limpio para mostrar ("Picudo de la guanábana")
  nombreCompleto: string; // tal como figura en la ficha
  tipo: string; // ENFERMEDAD | PLAGA | PRODUCTO | PRACTICA | SENSOR | CULTIVO
  nombreCientifico: string | null;
  alias: string[]; // frases normalizadas
  bloque: string;
  archivo: string;
}

const NO_ALIAS = /nombre|ver |no identificad|recomendad|^\s*$/i;

/** "Avispa de la guanábana (barrenador de semillas)" → ["Avispa de la guanábana", "barrenador de semillas"]. */
export function partesDeNombre(nombre: string, maxPalabras = 4): { limpio: string; extras: string[] } {
  const sinMarca = nombre.split(/\s+—\s+/)[0]; // quita "— NO RECOMENDADO (…)"
  const extras: string[] = [];
  const limpio = sinMarca.replace(/\(([^)]*)\)/g, (_, dentro: string) => {
    const t = dentro.replace(/^\s*también:?\s*/i, '');
    for (const p of t.split(/[;,]|\s+o\s+/)) {
      const x = p.replace(/^base de [^:]+:\s*/i, '').trim();
      if (x && !NO_ALIAS.test(x) && x.split(/\s+/).length <= maxPalabras) extras.push(x);
    }
    return '';
  });
  return { limpio: limpio.replace(/\s+/g, ' ').trim().replace(/\.$/, ''), extras };
}

/** Alias de un término del glosario: "MIPE (Manejo…)", "Fenología / Ciclo fenológico", "también referido como X o Y". */
export function aliasDeTermino(termino: string, definicion: string): string[] {
  const out = new Set<string>();
  for (const parte of termino.split(/\s+\/\s+/)) {
    const { limpio, extras } = partesDeNombre(parte, 8);
    if (limpio) out.add(limpio);
    extras.forEach((e) => out.add(e));
  }
  const m = /(?:también (?:referid[oa]|llamad[oa]|conocid[oa]) como|conocid[oa] también como)\s+([^.()]+)/i.exec(definicion);
  if (m) m[1].split(/,|\s+o\s+|\s+y\s+/).map((x) => x.trim()).filter((x) => x && x.split(/\s+/).length <= 4).forEach((x) => out.add(x));
  return [...out].map(normalizar).filter(Boolean);
}

export function glosarioDesde(fragmentos: Fragmento[]): TerminoGlosario[] {
  const out: TerminoGlosario[] = [];
  for (const f of fragmentos.filter((x) => x.categoria === 'GLOSARIO')) {
    for (const s of f.secciones) {
      const et = normalizar(s.etiqueta);
      if (!s.etiqueta || ['objetivo', 'uso para el chatbot', 'nota de mantenimiento'].includes(et)) continue;
      out.push({ termino: s.etiqueta, alias: aliasDeTermino(s.etiqueta, s.texto), definicion: s.texto, fragmentoId: f.id });
    }
  }
  return out;
}

export function entidadesDesde(fragmentos: Fragmento[], glosario: TerminoGlosario[]): EntidadKb[] {
  const porBloque = new Map<string, EntidadKb>();
  for (const f of fragmentos) {
    if (!f.entidad || !['ENFERMEDAD', 'PLAGA', 'PRODUCTO', 'PRACTICA'].includes(f.categoria)) continue;
    const clave = `${f.archivo}|${f.bloque}`;
    if (porBloque.has(clave)) continue;
    const { limpio, extras } = partesDeNombre(f.entidad);
    const alias = new Set<string>([limpio, ...extras].map(normalizar));
    const cient = f.nombreCientifico && !/^no /i.test(f.nombreCientifico) ? f.nombreCientifico : null;
    if (cient) {
      const c = normalizar(cient.replace(/\b(spp?|sp|l)\b\.?/gi, ''));
      if (c) alias.add(c);
      const genero = c.split(' ')[0];
      if (genero && genero.length >= 5) alias.add(genero);
    }
    // Sinónimos que da el glosario para el mismo término (p. ej. "gorgojo barrenador").
    const nl = normalizar(limpio);
    for (const g of glosario) if (g.alias.includes(nl)) g.alias.forEach((a) => alias.add(a));
    // Todo el sistema es de guanábana: "la avispa" basta para "Avispa de la guanábana".
    for (const a of [...alias]) {
      const corto = a.replace(/ de la guanabana$/, '');
      if (corto !== a && corto.length >= 4) alias.add(corto);
    }
    // Nombres compuestos con « y »: la primera parte también nombra la ficha si tiene dos o más palabras
    // («pudrición radicular y del cuello» → «pudrición radicular»; «hormigas cortadoras y hormigas…» → «hormigas cortadoras»).
    // Productos: el ingrediente sin la formulación («difenoconazol 250 ec» → «difenoconazol») y el género sin «spp».
    if (f.categoria === 'PRODUCTO') {
      for (const a of [...alias]) {
        const sin = a.replace(/\s+\d+\s*(ec|sc|wp|wg|sl|sp)$/, '').replace(/\s+spp?$/, '');
        if (sin !== a && sin.length >= 6) alias.add(sin);
      }
    }
    if (f.categoria === 'ENFERMEDAD' || f.categoria === 'PLAGA') {
      for (const a of [...alias]) {
        const primera = a.split(' y ')[0];
        if (primera !== a && primera.split(' ').length >= 2) alias.add(primera);
      }
    }
    porBloque.set(clave, {
      nombre: limpio,
      nombreCompleto: f.entidad,
      tipo: f.categoria,
      nombreCientifico: cient,
      alias: [...alias].filter((a) => a.length >= 3),
      bloque: f.bloque,
      archivo: f.archivo,
    });
  }
  return [...porBloque.values()];
}

/** ¿Están todas las palabras de `frase` en `toks` (con tolerancia a errores de escritura)? */
export function cubre(toks: string[], frase: string): boolean {
  const req = tokens(frase);
  if (!req.length) return false;
  return req.every((r) => toks.some((t) => t === r || (toleranciaPara(r) > 0 && distancia(t, r, toleranciaPara(r)) <= toleranciaPara(r))));
}

/** Entidades nombradas en el texto, de la más específica (alias más largo) a la menos. */
export function buscarEntidades(texto: string, entidades: EntidadKb[], tipos?: string[]): EntidadKb[] {
  const toks = tokens(texto);
  const hallados: { e: EntidadKb; peso: number }[] = [];
  for (const e of entidades) {
    if (tipos && !tipos.includes(e.tipo)) continue;
    let mejor = 0;
    for (const a of e.alias) if (cubre(toks, a)) mejor = Math.max(mejor, tokens(a).length);
    if (mejor) hallados.push({ e, peso: mejor });
  }
  return hallados.sort((a, b) => b.peso - a.peso).map((h) => h.e);
}
