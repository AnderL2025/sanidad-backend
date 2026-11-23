import { CasoAdversarial, correrAdversarial } from './adversarial';

/**
 * Certificación final (Fase 10, revisión de las frases para el teléfono): «¿Cada cuánto se riega la guanábana?» se iba
 * a «frecuencia de aplicaciones» y respondía con el historial de fumigaciones. El riego lo responde la práctica
 * «Manejo del riego» de la base de conocimientos. Las preguntas de fumigar siguen yendo a frecuencias.
 */
const caso = (id: string, texto: string): CasoAdversarial =>
  ({ id, categoria: 'riego', turnos: [texto], lote_en_app: 1, esperado: 'responder', pide_datos_granja: true }) as CasoAdversarial;

describe('riego frente a frecuencia de fumigación', () => {
  let r: Awaited<ReturnType<typeof correrAdversarial>>;
  beforeAll(async () => {
    r = await correrAdversarial([
      caso('R1', '¿Cada cuánto se riega la guanábana?'),
      caso('R2', 'cada cuanto hay que regar'),
      caso('R3', '¿Cuánta agua de riego necesita?'),
      caso('F1', '¿Cada cuánto debo fumigar en el lote 1?'),
      caso('F2', '¿Cuándo fue la última fumigación?'),
    ]);
  }, 60_000);

  it.each(['R1', 'R2', 'R3'])('%s: responde sobre el riego, no con las fumigaciones', (id) => {
    const x = r.find((y) => y.id === id)!;
    expect(x.respuesta).toMatch(/riego/i);
    expect(x.respuesta).not.toMatch(/aplicaciones|Fungicida|Difenoconazol/);
  });

  it.each(['F1', 'F2'])('%s: fumigar sigue en frecuencia de aplicaciones', (id) => {
    expect(r.find((y) => y.id === id)!.intencion).toBe('frecuencia_aplicaciones');
  });
});
