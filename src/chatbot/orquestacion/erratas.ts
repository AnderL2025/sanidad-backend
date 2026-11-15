import { Instantanea } from '../conocimiento/base-conocimiento';
import { distancia, normalizar } from '../conocimiento/texto';

/**
 * Tolerancia a erratas (Fase 1 del consolidado): «climatxas» → «climaticas», «antracnosi» → «antracnosis»,
 * «cochinila» → «cochinilla», «guanabna» → «guanabana». Coincidencia aproximada SOLO contra el léxico del dominio
 * (enfermedades, plagas, productos, glosario, nombres comunes, palabras de intención, lotes) y SOLO para palabras que no
 * existen en la base de conocimientos ni en una lista de palabras comunes: así «hora» no se vuelve «hoja».
 * Palabras de 5 o más letras (las de 4 daban falsos positivos: «come» → «como»). Distancia ≤ 1 hasta 7 letras y ≤ 2 en más largas;
 * si hay empate entre dos candidatos, no se corrige.
 */

const cache = new WeakMap<object, Set<string>>();

/** Palabras comunes que nunca se corrigen aunque se parezcan a una del dominio. */
const COMUNES = new Set(
  'hola gracias novio novia esposo esposa pareja amigo amiga hijo hija mama papa familia casa trabajo escuela colegio universidad examen tarea dinero precio comida receta futbol partido musica cancion pelicula telefono celular internet correo clave contraseña politica presidente iglesia dios amor triste feliz enojado cansado infiel hacer puedo quiero tengo tiene tienen estoy esta estan algo nada todo bien mal mejor peor mucho poco cuando donde como porque quien cual cuales cuanto hoy ayer mañana noche dia semana mes año hora horas minuto tiempo cosa cosas gente persona personas carro moto perro gato pollo vaca cerdo leche queso pan arroz agua cafe cerveza come abre fria frio caliente lleva llega lluvia lloviendo jugar juega duerme cocina playa mercado tienda ventana puerta camisa zapatos libro carta cielo clase'.split(
    ' ',
  ),
);

/** Léxico del dominio (una vez por instantánea de la base). */
export function lexicoDominio(kb: Instantanea): Set<string> {
  let s = cache.get(kb);
  if (s) return s;
  s = new Set<string>();
  const add = (t: string) => normalizar(t.replace(/\*/g, '')).split(' ').filter((w) => w.length >= 4).forEach((w) => s!.add(w));
  for (const e of kb.entidades) [e.nombre, ...e.alias].forEach(add);
  for (const g of kb.glosario) g.alias.forEach(add);
  for (const n of kb.ajustes.nombres_comunes?.nombres ?? []) add(n.popular);
  const ci = kb.ajustes.intenciones ?? {};
  [...(ci.palabras_dominio ?? []), ...(ci.palabras_sintoma ?? [])].forEach(add);
  for (const def of Object.values(ci.intenciones ?? {}) as { patrones: Record<string, number> }[]) Object.keys(def.patrones).forEach(add);
  for (const v of Object.values(kb.rangos.variables)) add(v.nombre);
  ['guanabana', 'guanabanas', 'climaticas', 'climatica', 'climaticos', 'ambientales', 'condiciones', 'sensores', 'lecturas', 'fungicida', 'insecticida', 'fumigar', 'inspeccion', 'tratamiento', 'seguimiento'].forEach(add);
  cache.set(kb, s);
  return s;
}

/** Corrige las palabras con erratas; devuelve el texto normalizado y las correcciones hechas. */
export function corregirErratas(normal: string, kb: Instantanea, extra: string[] = []): { texto: string; correcciones: [string, string][] } {
  const lex = lexicoDominio(kb);
  const extraLex = new Set(extra.flatMap((x) => normalizar(x).split(' ')).filter((w) => w.length >= 4));
  const desconocidas = new Set(kb.recuperador.terminosDesconocidos(normal));
  const correcciones: [string, string][] = [];
  const toks = normal.split(' ').map((w) => {
    if (w.length < 5 || /\d/.test(w) || COMUNES.has(w) || lex.has(w) || extraLex.has(w) || !desconocidas.has(w)) return w;
    const max = w.length <= 7 ? 1 : 2;
    let mejor: string | null = null;
    let dMejor = Infinity;
    let empate = false;
    for (const c of [...lex, ...extraLex]) {
      if (Math.abs(c.length - w.length) > max || c[0] !== w[0]) continue;
      const d = distancia(w, c, max);
      if (d > max) continue;
      if (d < dMejor) {
        mejor = c;
        dMejor = d;
        empate = false;
      } else if (d === dMejor && c !== mejor) empate = true;
    }
    if (!mejor || empate) return w;
    correcciones.push([w, mejor]);
    return mejor;
  });
  return { texto: toks.join(' '), correcciones };
}
