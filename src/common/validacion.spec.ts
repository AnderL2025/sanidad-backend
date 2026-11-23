import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  CrearDeteccionDto,
  CrearTratamientoDto,
} from '../afectaciones/dto/afectaciones.dto';
import { FichaDto } from '../catalogo/dto/catalogo.dto';
import {
  enteroDeConsulta,
  limpiarTexto,
  mensajeEnEspanol,
  valoresDeConsulta,
} from './validacion';

/** Mensajes como los vería la app (primer error por campo, igual que stopAtFirstError). */
async function mensajes(
  clase: any,
  cuerpo: object,
): Promise<Record<string, string>> {
  const errores = await validate(plainToInstance(clase, cuerpo) as object, {
    stopAtFirstError: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return Object.fromEntries(
    errores.map((e) => [e.property, Object.values(e.constraints ?? {})[0]]),
  );
}
const ahora = new Date().toISOString();

describe('validación de entradas (Fase 3)', () => {
  it('limpiarTexto quita espacios, invisibles y control, y respeta tildes, ñ y emojis', () => {
    expect(limpiarTexto('  \u200Bhola\uFEFF ')).toBe('hola');
    expect(limpiarTexto('a\u0007b')).toBe('ab');
    expect(limpiarTexto('Año 🍂 ñandú "x"')).toBe('Año 🍂 ñandú "x"');
    expect(limpiarTexto('línea 1\nlínea 2')).toBe('línea 1\nlínea 2');
    expect(limpiarTexto(5)).toBe(5);
  });

  it('el primer mensaje de un campo que falta dice que falta (no un rango)', async () => {
    const m = await mensajes(CrearTratamientoDto, { fecha: ahora });
    expect(m.dosis).toBe('La dosis es obligatoria');
    expect(m.tarea_id).toMatch(/^Falta la labor/);
    expect(m.insumo_id).toMatch(/^Falta el insumo/);
    expect(m.dosis_unidad).toMatch(/obligatoria/);
  });

  it('INC-08: la unidad de dosis «   » no pasa; con espacios alrededor se recorta', async () => {
    const base = { fecha: ahora, tarea_id: 1, insumo_id: 1, dosis: 1 };
    expect(
      (await mensajes(CrearTratamientoDto, { ...base, dosis_unidad: '   ' }))
        .dosis_unidad,
    ).toMatch(/obligatoria/);
    const dto = plainToInstance(CrearTratamientoDto, {
      ...base,
      dosis_unidad: '  ml ',
    });
    expect(dto.dosis_unidad).toBe('ml');
  });

  it('observación de solo espacios queda sin dato; 1001 caracteres no pasa', async () => {
    const base = {
      fecha: ahora,
      planta_id: 1,
      catalogo_id: 1,
      severidad: 'LEVE',
    };
    expect(
      plainToInstance(CrearDeteccionDto, { ...base, observacion: '  \n ' })
        .observacion,
    ).toBeUndefined();
    expect(
      (
        await mensajes(CrearDeteccionDto, {
          ...base,
          observacion: 'a'.repeat(1001),
        })
      ).observacion,
    ).toMatch(/1000/);
  });

  it('números del cuerpo: ni texto, ni true, ni decimales en ids, ni más que un integer', async () => {
    const base = { fecha: ahora, catalogo_id: 1, severidad: 'LEVE' };
    for (const v of ['5', true, 1.5, 0, 2147483648])
      expect(
        (await mensajes(CrearDeteccionDto, { ...base, planta_id: v }))
          .planta_id,
      ).toBeDefined();
    expect(
      (await mensajes(CrearDeteccionDto, { ...base, planta_id: 7 })).planta_id,
    ).toBeUndefined();
  });

  it('fechas imposibles no pasan el formato estricto', async () => {
    const base = { planta_id: 1, catalogo_id: 1, severidad: 'LEVE' };
    for (const f of [
      '2026-02-30T10:00:00Z',
      '2026-02-29T00:00:00Z',
      '23/11/2026',
      'ayer',
    ]) {
      expect(
        (await mensajes(CrearDeteccionDto, { ...base, fecha: f })).fecha,
      ).toMatch(/ISO 8601/);
    }
    expect(
      (
        await mensajes(CrearDeteccionDto, {
          ...base,
          fecha: '2028-02-29T12:00:00Z',
        })
      ).fecha,
    ).toBeUndefined(); // existe (el futuro lo frena el servicio)
  });

  it('catálogo: imagenUrl solo http(s); relacionados sin nulos', async () => {
    expect(
      (await mensajes(FichaDto, { imagenUrl: 'javascript:alert(1)' }))
        .imagenUrl,
    ).toMatch(/http/);
    expect(
      (await mensajes(FichaDto, { relacionados: [1, null] })).relacionados,
    ).toBeDefined();
  });

  it('mensajes por defecto de class-validator pasan a español', () => {
    expect(
      mensajeEnEspanol(
        'extra',
        'whitelistValidation',
        'property extra should not exist',
      ),
    ).toBe('El campo «extra» no está permitido en esta petición');
    expect(
      mensajeEnEspanol('lote_id', 'isInt', 'lote_id must be an integer number'),
    ).toBe('El lote (lote_id) debe ser un número entero');
    expect(mensajeEnEspanol('x', 'isInt', 'Mensaje propio')).toBe(
      'Mensaje propio',
    );
  });

  it('filtros de la URL: ausente = sin filtro; letras, 0 o negativos = 400', () => {
    expect(enteroDeConsulta(undefined, 'p')).toBeUndefined();
    expect(enteroDeConsulta('', 'p')).toBeUndefined();
    expect(enteroDeConsulta(' 12 ', 'p')).toBe(12);
    for (const v of ['abc', '0', '-1', '1.5', '1e3', '99999999999'])
      expect(() => enteroDeConsulta(v, 'p')).toThrow(BadRequestException);
    expect(
      valoresDeConsulta('abierta,EN_SEGUIMIENTO', 'estado', [
        'ABIERTA',
        'EN_SEGUIMIENTO',
      ] as const),
    ).toEqual(['ABIERTA', 'EN_SEGUIMIENTO']);
    expect(() =>
      valoresDeConsulta('CERRADA', 'estado', ['ABIERTA'] as const),
    ).toThrow(BadRequestException);
  });
});
