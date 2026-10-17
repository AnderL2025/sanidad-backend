export interface Enfermedad {
  id: string;
  nombreComun: string;
  nombreCientifico: string;
  clasificacion: string;
  nivelImportancia: string;
  sintomas: string[];
  organosAfectados: string[];
  condicionesFavorables: string[];
  productosAsociados: string[]; 
  palabrasClave: string[];
}