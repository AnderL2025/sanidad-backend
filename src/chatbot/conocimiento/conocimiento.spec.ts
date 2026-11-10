import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { BaseConocimiento, verificarIntervalos, verificarRangos } from './base-conocimiento';
import { dividir } from './divisor';
import { aliasDeTermino, buscarEntidades, partesDeNombre } from './lexico';
import { Bm25Recuperador } from './recuperador';
import { distancia, normalizar, tokens } from './texto';

const RAIZ = join(__dirname, '..', '..', '..');
const DIR_C = join(RAIZ, 'conocimiento');
const DIR_R = join(RAIZ, 'reglas');

describe('texto', () => {
  it('normaliza tildes, mayúsculas y signos', () => {
    expect(normalizar('¿Qué es la ANTRACNOSIS?')).toBe('que es la antracnosis');
    expect(normalizar('Humedad: 84,5 % y 0.5 L/ha')).toBe('humedad 84,5 % y 0.5 l ha');
  });
  it('quita palabras vacías y plurales', () => {
    expect(tokens('Las hojas de los frutos')).toEqual(tokens('hoja fruta'));
    expect(tokens('secándose')).toEqual(tokens('secamiento'));
    expect(tokens('manchas negras pequeñas')).toEqual(tokens('mancha negro pequeño'));
  });
  it('mide errores de escritura', () => {
    expect(distancia('antracnosis', 'antracnossis')).toBe(1);
    expect(distancia('alternaria', 'antracnosis', 2)).toBe(3);
  });
});

describe('divisor', () => {
  it('divide markdown por encabezados', () => {
    const md = '# VARIABLE: Temperatura\n\n## Rango\n\n25 a 28\n\n## Uso\n\nTexto largo de uso para el chatbot.';
    const f = dividir('06_X.md', md, { categoria: 'SENSOR', minimo: 1 });
    expect(f.map((x) => x.secciones[0].etiqueta)).toEqual(['Rango', 'Uso']);
    expect(f[0].entidad).toBe('Temperatura');
  });

  it('divide fichas de texto con rótulos y saca nombre, científico y palabras clave', () => {
    const t = 'ENFERMEDAD 01\r\n\r\nNombre común\r\nAlternariosis\r\n\r\nNombre científico\r\nAlternaria spp.\r\n\r\nSíntomas\r\n\r\nPuntos negros.\r\n\r\nPalabras clave\r\nhongo, manchas.\r\n\r\nENFERMEDAD 02\r\n\r\nNombre común\r\nAntracnosis\r\n';
    const f = dividir('02_E.md', t, { categoria: 'ENFERMEDAD', minimo: 1 });
    expect(new Set(f.map((x) => x.bloque))).toEqual(new Set(['ENFERMEDAD 01 — Alternariosis', 'ENFERMEDAD 02 — Antracnosis']));
    const a = f.filter((x) => x.entidad === 'Alternariosis');
    expect(a[0].nombreCientifico).toBe('Alternaria spp.');
    expect(a[0].palabrasClave).toEqual(['hongo', 'manchas']);
    expect(a.flatMap((x) => x.secciones.map((s) => s.etiqueta))).toContain('Síntomas');
  });

  it('conserva el texto original sin reescribirlo', () => {
    const t = 'PRODUCTO 01\n\nNombre comercial\nDifenoconazol 250 EC\n\nDosis confirmada en la granja\n0.5 litros por hectárea (1/2 litro/ha).\n';
    const f = dividir('04_P.md', t, { categoria: 'PRODUCTO', minimo: 1 });
    expect(f.map((x) => x.texto).join('\n')).toContain('0.5 litros por hectárea (1/2 litro/ha).');
  });
});

describe('léxico', () => {
  it('separa alias de los nombres con paréntesis', () => {
    expect(partesDeNombre('Picudo de la guanábana (también: barrenador del tronco, gorgojo barrenador)')).toEqual({
      limpio: 'Picudo de la guanábana',
      extras: ['barrenador del tronco', 'gorgojo barrenador'],
    });
    expect(partesDeNombre('Cuatzo (nombre local; coleóptero presente en flores de guanábana)').extras).toEqual([]);
  });
  it('toma sinónimos del glosario', () => {
    expect(aliasDeTermino('MIPE (Manejo Integrado de Plagas y Enfermedades)', '')).toEqual(['mipe', 'manejo integrado de plagas y enfermedades']);
    expect(aliasDeTermino('Fenología / Ciclo fenológico', '')).toEqual(['fenologia', 'ciclo fenologico']);
  });
});

describe('base de conocimientos real', () => {
  const base = new BaseConocimiento(DIR_C, DIR_R);
  const kb = base.cargar();

  it('carga todos los archivos y reglas', () => {
    expect([...kb.textos.keys()]).toEqual(expect.arrayContaining(['02_ENFERMEDADES.md', '03_PLAGAS.md', '04_PRODUCTOS.md', '08_GLOSARIO.md']));
    expect([...kb.reglas.keys()].filter((k) => !k.startsWith('ajustes/'))).toHaveLength(14);
    expect(kb.fragmentos.length).toBeGreaterThan(200);
    expect(kb.avisos).toEqual([]);
  });

  it('reconoce las enfermedades, plagas y productos de las fichas', () => {
    const nombres = kb.entidades.map((e) => e.nombre);
    expect(nombres).toEqual(expect.arrayContaining(['Alternariosis', 'Antracnosis', 'Cuatzo', 'Picudo de la guanábana', 'Difenoconazol 250 EC']));
    expect(buscarEntidades('tengo alternaria en el lote', kb.entidades)[0].nombre).toBe('Alternariosis');
    expect(buscarEntidades('y la avispa?', kb.entidades)[0].nombre).toBe('Avispa de la guanábana');
    expect(buscarEntidades('gorgojo barrenador', kb.entidades)[0].nombre).toBe('Picudo de la guanábana');
  });

  it('busca sin distinguir tildes ni mayúsculas', () => {
    const r = kb.recuperador.buscar('SINTOMAS DE LA ANTRACNÓSIS', { limite: 3 });
    expect(r[0].fragmento.entidad).toBe('Antracnosis');
    const r2 = kb.recuperador.buscar('sintomas de la antracnosis', { limite: 3 });
    expect(r2.map((x) => x.fragmento.id)).toEqual(r.map((x) => x.fragmento.id));
  });

  it('tolera errores de escritura', () => {
    expect(kb.recuperador.buscar('antracnossis', { limite: 1 })[0].fragmento.entidad).toBe('Antracnosis');
  });

  it('usa los sinónimos del glosario', () => {
    const r = kb.recuperador.buscar('qué es MIPE', { limite: 5, categorias: ['GLOSARIO'] });
    expect(r.length).toBeGreaterThan(0);
    expect(r[0].fragmento.secciones.some((s) => s.etiqueta.startsWith('MIPE'))).toBe(true);
  });

  it('no devuelve nada si no hay coincidencias', () => {
    expect(kb.recuperador.buscar('zzxq wkkp')).toEqual([]);
    expect(kb.recuperador.terminosDesconocidos('hongo rojo espiral')).toContain('espiral');
  });

  it('rangos_sensores.json coincide con 06_SENSORES.md', () => {
    expect(verificarRangos(kb.rangos, kb.textos.get('06_SENSORES.md')!)).toEqual([]);
    expect(kb.rangos.variables.PH.sin_rango_validado).toBe(true);
    expect(kb.rangos.variables.LUMINOSIDAD.sin_rango_validado).toBe(true);
  });

  it('detecta un rango que no coincide con el .md', () => {
    const malo = JSON.parse(JSON.stringify(kb.rangos));
    malo.variables.TEMPERATURA.rango_recomendado.max = 30;
    expect(verificarRangos(malo, kb.textos.get('06_SENSORES.md')!).join(' ')).toMatch(/30 no aparece/);
    malo.variables.PH.rango_recomendado = { min: 5, max: 7, cita: 'x' };
    expect(verificarRangos(malo, kb.textos.get('06_SENSORES.md')!).join(' ')).toMatch(/PH: no debe tener/);
  });

  it('intervalos_aplicacion.json coincide con 04_PRODUCTOS.md', () => {
    expect(verificarIntervalos(kb.intervalos, kb.textos.get('04_PRODUCTOS.md')!)).toEqual([]);
  });
});

describe('recarga', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'kb-'));
    cpSync(DIR_C, join(dir, 'conocimiento'), { recursive: true });
    cpSync(DIR_R, join(dir, 'reglas'), { recursive: true });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('editar un archivo y recargar cambia la respuesta del índice', () => {
    const base = new BaseConocimiento(join(dir, 'conocimiento'), join(dir, 'reglas'));
    const v1 = base.cargar();
    expect(v1.recuperador.buscar('xilofagia')).toEqual([]);
    const ruta = join(dir, 'conocimiento', '08_GLOSARIO.md');
    writeFileSync(ruta, readFileSync(ruta, 'utf8') + '\n\nXilofagia\n\nTérmino de prueba agregado.\n');
    const v2 = base.cargar();
    expect(v2.version).toBe(v1.version + 1);
    expect(v2.recuperador.buscar('xilofagia').length).toBe(1);
  });

  it('si un ajuste está roto, la recarga falla y queda la versión anterior', () => {
    const base = new BaseConocimiento(join(dir, 'conocimiento'), join(dir, 'reglas'));
    const v1 = base.cargar();
    writeFileSync(join(dir, 'reglas', 'ajustes', 'comprension.json'), '{ roto');
    expect(() => base.cargar()).toThrow(/comprension\.json/);
    expect(base.actual.version).toBe(v1.version);
  });
});

describe('Bm25Recuperador aislado', () => {
  it('ordena por relevancia', () => {
    const r = new Bm25Recuperador();
    const f = (id: string, texto: string) => ({ id, archivo: 'x', categoria: 'G', bloque: '', entidad: null, nombreCientifico: null, secciones: [], palabrasClave: [], texto });
    r.indexar([f('a', 'hongo en hojas'), f('b', 'insecto en frutos'), f('c', 'hongo hongo hongo en frutos')], []);
    expect(r.buscar('hongo').map((x) => x.fragmento.id)).toEqual(['c', 'a']);
  });
});
