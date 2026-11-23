/** Códigos de permiso de Sanidad que entrega el login (/auth/me › permisos, vista v_permisos_efectivos). */
export const PERMISO_REGISTRO = 'FITO_REGISTRAR';
/** Cualquiera de estos permite consultar la bitácora, el catálogo activo y hablar con Anona. */
export const PERMISOS_CONSULTA = [
  'FITO_CONSULTAR',
  'FITO_REGISTRAR',
  'FITO_CONOCIMIENTO',
];
