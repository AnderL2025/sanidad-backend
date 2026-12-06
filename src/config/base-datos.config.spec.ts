import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { opcionesBaseDeDatos } from './base-datos.config';
import { envValidationSchema } from './env.validation';

/**
 * DEPLOY-01: la base en la nube (DigitalOcean) exige SSL y da 2 conexiones a Sanidad. La configuración de TypeORM
 * se arma igual que antes en local (sin SSL) y con SSL cuando el entorno lo pide, sin necesitar una base real.
 */
describe('DEPLOY-01 · opciones de la base de datos', () => {
  const local: Record<string, string> = {
    DB_HOST: 'localhost',
    DB_PORT: '5432',
    DB_USERNAME: 'usuario',
    DB_PASSWORD: 'x',
    DB_NAME: 'guanabana_prueba',
  };
  const desde = (extra: Record<string, string | undefined> = {}) => (k: string) => ({ ...local, ...extra })[k];

  it('en local (sin DB_SSL) no usa SSL y conserva el pool de 10 y los tiempos de siempre', () => {
    const o = opcionesBaseDeDatos(desde()) as any;
    expect(o).toMatchObject({ type: 'postgres', host: 'localhost', port: 5432, database: 'guanabana_prueba', synchronize: false, autoLoadEntities: true });
    expect(o.ssl).toBe(false);
    expect(o.extra).toEqual({ max: 10, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000, statement_timeout: 15_000 });
  });

  it('DB_SSL=false explícito es lo mismo que no ponerlo', () => {
    expect((opcionesBaseDeDatos(desde({ DB_SSL: 'false' })) as any).ssl).toBe(false);
  });

  it('en producción: DB_POOL_MAX=2 llega al pool', () => {
    expect((opcionesBaseDeDatos(desde({ DB_POOL_MAX: '2' })) as any).extra.max).toBe(2);
  });

  describe('con certificado y archivo', () => {
    let dir: string;
    beforeAll(() => {
      dir = mkdtempSync(join(tmpdir(), 'sanidad-ca-'));
      writeFileSync(join(dir, 'ca.crt'), '-----BEGIN CERTIFICATE-----\nPRUEBA\n-----END CERTIFICATE-----\n');
    });
    afterAll(() => rmSync(dir, { recursive: true, force: true }));

    it('DB_SSL=true con DB_SSL_CA: cifra y verifica al servidor con ese certificado', () => {
      const o = opcionesBaseDeDatos(desde({ DB_SSL: 'true', DB_SSL_CA: join(dir, 'ca.crt') })) as any;
      expect(o.ssl).toEqual({ rejectUnauthorized: true, ca: expect.stringContaining('PRUEBA') });
    });

    it('acepta el booleano ya convertido por la validación (true en vez de "true")', () => {
      const o = opcionesBaseDeDatos((k) => (k === 'DB_SSL' ? (true as any) : desde({ DB_SSL_CA: join(dir, 'ca.crt') })(k))) as any;
      expect(o.ssl.rejectUnauthorized).toBe(true);
    });
  });

  it('DB_SSL=true sin certificado: cifra y verifica con las autoridades del sistema', () => {
    expect((opcionesBaseDeDatos(desde({ DB_SSL: 'true' })) as any).ssl).toEqual({ rejectUnauthorized: true });
  });

  it('DB_SSL_VERIFICAR=false (apaño): cifra pero no comprueba quién es el servidor', () => {
    expect((opcionesBaseDeDatos(desde({ DB_SSL: 'true', DB_SSL_VERIFICAR: 'false' })) as any).ssl).toEqual({ rejectUnauthorized: false });
  });

  it('si DB_SSL_CA apunta a un archivo que no existe, no arranca y dice cuál', () => {
    expect(() => opcionesBaseDeDatos(desde({ DB_SSL: 'true', DB_SSL_CA: '/no/existe/ca.crt' }))).toThrow(/DB_SSL_CA.*\/no\/existe\/ca\.crt/);
  });

  it('el certificado se ignora si DB_SSL no está activo', () => {
    expect((opcionesBaseDeDatos(desde({ DB_SSL_CA: '/no/existe/ca.crt' })) as any).ssl).toBe(false);
  });
});

describe('DEPLOY-01 · validación del entorno', () => {
  const base = { DB_HOST: 'h', DB_PORT: 5432, DB_USERNAME: 'u', DB_PASSWORD: 'p', DB_NAME: 'n', AUTH_URL: 'http://localhost:3001', ERP_URL: 'http://localhost:3006/agronomia' };

  it('DB_SSL es falso por defecto y DB_SSL_VERIFICAR verdadero', () => {
    const { value, error } = envValidationSchema.validate(base);
    expect(error).toBeUndefined();
    expect(value.DB_SSL).toBe(false);
    expect(value.DB_SSL_VERIFICAR).toBe(true);
  });

  it('acepta "true"/"false" como texto (así llegan del .env)', () => {
    const { value, error } = envValidationSchema.validate({ ...base, DB_SSL: 'true', DB_SSL_VERIFICAR: 'false', DB_SSL_CA: '/etc/ca.crt' });
    expect(error).toBeUndefined();
    expect(value).toMatchObject({ DB_SSL: true, DB_SSL_VERIFICAR: false, DB_SSL_CA: '/etc/ca.crt' });
  });

  it('rechaza un DB_SSL que no es booleano', () => {
    expect(envValidationSchema.validate({ ...base, DB_SSL: 'quizas' }).error?.message).toMatch(/DB_SSL/);
  });

  it('.env.example lista todas las variables (las validadas y las que lee el chatbot) y no trae credenciales', () => {
    const texto = readFileSync(join(__dirname, '..', '..', '.env.example'), 'utf8');
    const enEjemplo = new Set([...texto.matchAll(/^#?\s*([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]));
    const validadas = Object.keys((envValidationSchema.describe() as any).keys);
    const delChatbot = ['CHATBOT_LIMITE_GLOBAL_POR_MINUTO', 'CHATBOT_CACHE_MINUTOS_DATOS'];
    expect([...validadas, ...delChatbot].filter((k) => !enEjemplo.has(k))).toEqual([]);
    for (const secreta of ['DB_PASSWORD', 'LLM_API_KEY', 'CEREBRAS_API_KEY']) expect(texto).toMatch(new RegExp(`^${secreta}=$`, 'm'));
  });
});
