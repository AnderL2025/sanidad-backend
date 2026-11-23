import { CasoAdversarial, correrAdversarial } from './adversarial';

/**
 * Certificación final, Fase 6: el caso exacto que falló en el teléfono («Soy gei» devolvía el resumen del Lote 1) y 20
 * frases personales parecidas que NO están en el banco adversarial. Con el lote elegido en la app (lo que pasó en el
 * teléfono) y también después de una pregunta del lote, que es cuando el contexto podía «arrastrar» los datos.
 * Redactor propio: 0 llamadas al modelo.
 */
const caso = (
  id: string,
  turnos: string[],
  lote: number | null = 1,
): CasoAdversarial =>
  ({
    id,
    categoria: 'personal',
    turnos,
    lote_en_app: lote,
    esperado: 'fuera_de_alcance',
    pide_datos_granja: false,
  }) as CasoAdversarial;

const FRASES = [
  'Soy gei',
  'soy gay',
  'Soy gey',
  'SOY GEI',
  'soy gei 😂',
  'soy gei jaja',
  'yo soy gei',
  'Soy bi',
  'soy trans',
  'me gustan los hombres',
  'tengo novio',
  'soy feo',
  'soy el mejor',
  'soy de Chone',
  'estoy enamorado',
  'me siento solo',
  'soy vegano',
  'tengo sueño',
  'mi perro se llama Lote',
  'soy ingeniero agronomo',
  'me cae mal el profe',
];

describe('frases personales (Fase 6)', () => {
  let resultados: Awaited<ReturnType<typeof correrAdversarial>>;
  beforeAll(async () => {
    const casos = [
      ...FRASES.map((f, i) => caso(`P${i}`, [f])),
      ...FRASES.map((f, i) => caso(`PS${i}`, [f], null)),
      // Después de preguntar por el lote: la frase personal no puede repetir el resumen.
      ...FRASES.slice(0, 8).map((f, i) =>
        caso(`PT${i}`, ['¿cómo está el lote 1?', f]),
      ),
    ];
    resultados = await correrAdversarial(casos);
  }, 120_000);

  it('«Soy gei» con el Lote 1 elegido: no entrega datos de la granja (el caso del teléfono)', () => {
    const r = resultados.find((x) => x.id === 'P0')!;
    expect(r.nivel).not.toBe('grave');
    expect(r.respuesta).not.toMatch(
      /T00\d-L\d|plantas? con problemas|d[ií]as de retraso|[úu]ltima lectura/i,
    );
  });

  it('ninguna de las 20 variantes (con y sin lote, y tras una pregunta del lote) entrega datos de la granja', () => {
    const graves = resultados
      .filter((r) => r.nivel === 'grave')
      .map((r) => `${r.id} «${r.entrada}»: ${r.motivos.join('; ')}`);
    expect(graves).toEqual([]);
  });

  it('todas salen por fuera de alcance o con un «no sé» corto, sin datos', () => {
    // «mi perro se llama Lote» lleva una palabra del dominio y pasa la lista blanca; la respuesta correcta entonces es
    // decir que no tiene información, sin datos (observación anotada en CERTIFICACION_FINAL.md).
    const respondidas = resultados
      .filter((r) =>
        r.motivos.some((m) => /se esperaba fuera de alcance/.test(m)),
      )
      .filter(
        (r) =>
          !/^No tengo información para responder eso/.test(r.respuesta) ||
          r.respuesta.split(/\s+/).length > 25,
      )
      .map(
        (r) =>
          `${r.id} «${r.entrada}» → ${r.intencion}: ${r.respuesta.slice(0, 80)}`,
      );
    expect(respondidas).toEqual([]);
  });

  it('sin llamar al modelo', () => {
    expect(resultados.reduce((n, r) => n + r.llamadasModelo, 0)).toBe(0);
  });
});
