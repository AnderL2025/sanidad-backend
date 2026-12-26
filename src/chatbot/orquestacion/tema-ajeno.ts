/**
 * Preguntas que nombran la guanábana pero no son de lo que Anona maneja (precio, sabor, recetas, salud) y otros temas
 * reconocibles (deporte, política). Antes caían en «De eso no sé mucho; lo mío es la guanábana», que a quien preguntó
 * por el precio de la guanábana le suena a que no entendió. Ahora el rechazo nombra el tema y dice el alcance real.
 * Devuelve el comienzo de la frase («Los precios no los manejo yo») o null.
 */
const TEMAS: { tema: string; patron: RegExp; siempre?: boolean }[] = [
  {
    tema: 'Los precios no los manejo yo',
    // El precio se rechaza aunque nombre un producto: no hay precios en la información de la granja.
    patron: /\b(precios?|cuanto (cuesta|cuestan|vale|valen|pagan|se paga|se vende|se venden)|a (como|cuanto) (esta|estan|se vende|se venden|la venden|lo venden)|cotizacion\w*)\b/,
    siempre: true,
  },
  { tema: 'La venta de la fruta no la manejo yo', patron: /\b(vender\w*|venta\w*|vendo|mercado\w*|comprador\w*|export\w*|ganancias?|rentab\w*|negocio)\b/ },
  { tema: 'El sabor de la fruta no lo manejo yo', patron: /\b(sabor\w*|sabe|saben|dulces?|acidas?|acidos?|amargas?|deliciosas?)\b/ },
  { tema: 'Las recetas no las manejo yo', patron: /\b(recetas?|jugos?|batidos?|helados?|postres?|cocinar\w*|mermelad\w*)\b/ },
  { tema: 'Las propiedades de la fruta para la salud no las manejo yo', patron: /\b(propiedades|vitaminas?|nutri\w*|medicinal\w*|cancer|adelgaz\w*|beneficios?)\b/ },
  { tema: 'Los deportes no los manejo yo', patron: /\b(partidos? de|el partido|quien gano|futbol|mundial|campeonato|goles?|deportes?)\b/ },
  { tema: 'La política no la manejo yo', patron: /\b(politic\w*|presidente|elecciones|gobierno|alcalde)\b/ },
];

/** Palabras que hacen de la pregunta una consulta de sanidad: entonces no se rechaza por el tema. */
const SANITARIO = /\b(plagas?|enfermedad\w*|tratamientos?|tratar|productos?|insumos?|fungicida\w*|insecticida\w*|dosis|sensor\w*|lotes?|plantas?|hojas?|tallos?|raiz|raices|flores?|manchas?|hongos?|bichos?|insectos?)\b/;

export function temaAjeno(normal: string, haySenalSanitaria: boolean): string | null {
  const sanitario = haySenalSanitaria || SANITARIO.test(normal);
  return TEMAS.find((t) => t.patron.test(normal) && (t.siempre || !sanitario))?.tema ?? null;
}
