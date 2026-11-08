import { ENFERMEDADES } from './enfermedades.seed';
import { PLAGAS } from './plagas.seed';
import { FichaExistente, IndiceFichas, faltantes, slug, tratamientosFaltantes } from './sembrar';

// Las tres fichas reales de guanabana_prueba: códigos con otro formato que el seed.
const baseActual: FichaExistente[] = [
  { id: 1, tipo: 'ENFERMEDAD', codigo: 'ANTRACNOSIS', nombreComun: 'Antracnosis' },
  { id: 2, tipo: 'PLAGA', codigo: 'PERFORADOR', nombreComun: 'Perforador del fruto' },
  { id: 3, tipo: 'TRATAMIENTO', codigo: 'COBRE', nombreComun: 'Fungicida a base de cobre' },
];

/** Simula guardar: a cada ficha nueva le da un id y la agrega al índice. */
function sembrar(existentes: FichaExistente[]) {
  const indice = new IndiceFichas(existentes);
  let id = 100;
  const enfs = faltantes('ENFERMEDAD', ENFERMEDADES, indice);
  const plagas = faltantes('PLAGA', PLAGAS, indice);
  enfs.forEach((e) => indice.agregar({ id: ++id, tipo: 'ENFERMEDAD', codigo: e.id, nombreComun: e.nombreComun }));
  plagas.forEach((p) => indice.agregar({ id: ++id, tipo: 'PLAGA', codigo: p.id, nombreComun: p.nombreComun }));
  const trats = tratamientosFaltantes(
    [{ tipo: 'ENFERMEDAD', semillas: ENFERMEDADES }, { tipo: 'PLAGA', semillas: PLAGAS }],
    indice,
  );
  return { indice, enfs, plagas, trats };
}

describe('carga del catálogo por lo que falte', () => {
  it('sobre la base 1/1/1 carga solo lo que falta, sin duplicar Antracnosis ni Perforador', () => {
    const r = sembrar(baseActual);
    expect(r.enfs).toHaveLength(ENFERMEDADES.length - 1);
    expect(r.plagas).toHaveLength(PLAGAS.length - 1);
    expect(r.enfs.map((e) => e.id)).not.toContain('antracnosis');
    expect(r.plagas.map((p) => p.id)).not.toContain('perforador-fruto');
    expect(r.trats).toHaveLength(4);
  });

  it('un tratamiento nuevo enlaza también con la ficha que ya existía', () => {
    const r = sembrar(baseActual);
    const dif = r.trats.find((t) => t.nombre === 'Difenoconazol 250 EC')!;
    expect(dif.relacionados).toContain(1); // Antracnosis, id real
    expect(dif.relacionados).toHaveLength(2); // y Alternariosis
    expect(r.trats.find((t) => t.nombre === 'Permetrina')!.relacionados).toEqual([2]);
  });

  it('cargar dos veces no agrega nada', () => {
    const primera = sembrar(baseActual);
    const todo: FichaExistente[] = [
      ...baseActual,
      ...primera.enfs.map((e, i) => ({ id: 200 + i, tipo: 'ENFERMEDAD' as const, codigo: e.id, nombreComun: e.nombreComun })),
      ...primera.plagas.map((p, i) => ({ id: 300 + i, tipo: 'PLAGA' as const, codigo: p.id, nombreComun: p.nombreComun })),
      ...primera.trats.map((t, i) => ({ id: 400 + i, tipo: 'TRATAMIENTO' as const, codigo: t.codigo, nombreComun: t.nombre })),
    ];
    const r = sembrar(todo);
    expect(r.enfs).toHaveLength(0);
    expect(r.plagas).toHaveLength(0);
    expect(r.trats).toHaveLength(0);
  });

  it('una ficha editada con otro nombre pero mismo código no se vuelve a crear', () => {
    const r = sembrar([{ id: 9, tipo: 'ENFERMEDAD', codigo: 'fumagina', nombreComun: 'Fumagina negra (editada)' }]);
    expect(r.enfs.map((e) => e.id)).not.toContain('fumagina');
  });

  it('el índice incluye las inactivas: quien la pasa no la reactiva porque no la considera faltante', () => {
    const inactiva = { id: 9, tipo: 'PLAGA' as const, codigo: 'cuatzo', nombreComun: 'Cuatzo', estado: 'INACTIVO' };
    expect(sembrar([inactiva]).plagas.map((p) => p.id)).not.toContain('cuatzo');
  });

  it('el mismo nombre en otro tipo no cuenta como existente', () => {
    const r = sembrar([{ id: 9, tipo: 'PLAGA', codigo: 'fumagina', nombreComun: 'Fumagina' }]);
    expect(r.enfs.map((e) => e.id)).toContain('fumagina');
  });

  it('el seed no tiene códigos ni nombres repetidos', () => {
    for (const lista of [ENFERMEDADES, PLAGAS]) {
      expect(new Set(lista.map((x) => x.id)).size).toBe(lista.length);
      expect(new Set(lista.map((x) => slug(x.nombreComun))).size).toBe(lista.length);
    }
  });
});
