/**
 * Limpieza de la respuesta de un modelo real antes de validarla y entregarla. Las apps muestran texto plano, así que:
 * - guiones y espacios tipográficos (U+2010/2011, NBSP, espacio fino) → guion y espacio normales (así "T001-L1" y "92 %"
 *   se leen y se buscan igual que en los registros);
 * - sin énfasis markdown (**negrita**, *cursiva*, __, `código`) ni encabezados (#);
 * - listas con "- " (no "* " ni "• ");
 * - sin líneas en blanco de más.
 * No cambia palabras ni números.
 */
export function limpiarSalidaModelo(t: string): string {
  return t
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/[‐‑‒]/g, '-')
    .replace(/[    ]/g, ' ')
    .replace(/\b(\d{1,2}) ?\/ ?(\d{1,2}) ?\/ ?(\d{4})\b/g, '$1/$2/$3')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/(^|[^\w*])\*(?!\s)([^*\n]+?)\*(?!\w)/g, '$1$2')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/^(\s*)[*•]\s+/gm, '$1- ')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
