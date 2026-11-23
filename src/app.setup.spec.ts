import { nivelesDeRegistro } from './app.setup';

describe('LOG_LEVEL (Fase 9)', () => {
  it('cada nivel incluye los más graves', () => {
    expect(nivelesDeRegistro('error')).toEqual(['error']);
    expect(nivelesDeRegistro('warn')).toEqual(['error', 'warn']);
    expect(nivelesDeRegistro('debug')).toEqual(['error', 'warn', 'log', 'debug']);
  });

  it('vacío o desconocido = log (como antes)', () => {
    expect(nivelesDeRegistro(undefined)).toEqual(['error', 'warn', 'log']);
    expect(nivelesDeRegistro('ruidoso')).toEqual(['error', 'warn', 'log']);
    expect(nivelesDeRegistro(' WARN ')).toEqual(['error', 'warn']);
  });
});
