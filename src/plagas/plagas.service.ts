import { Injectable, NotFoundException } from '@nestjs/common';
import { Plaga } from './interfaces/plaga.interface';

/**
 * Datos extraídos literalmente de 03_PLAGAS.md (KB auditada, 75/75 PASA).
 * TEMPORAL hasta conectar el RAG real (Fase 4). Ver nota en enfermedades.service.ts.
 */
const PLAGAS: Plaga[] = [
  {
    id: 'cuatzo',
    nombreComun: 'Cuatzo',
    nombreCientifico: 'No identificado taxonómicamente',
    clasificacion: 'Insecto masticador asociado a flores',
    nivelImportancia: 'Alto',
    sintomas: ['Insectos presentes dentro de la flor', 'Flores parcialmente consumidas', 'Aborto floral'],
    organosAfectados: ['Flores', 'botones florales'],
    condicionesFavorables: ['Etapa de floración', 'Alta humedad'],
    productosAsociados: [],
    palabrasClave: ['cuatzo', 'flor', 'aborto floral'],
  },
  {
    id: 'cochinilla-harinosa',
    nombreComun: 'Cochinilla harinosa',
    nombreCientifico: 'Planococcus spp. y Pseudococcus spp.',
    clasificacion: 'Insecto chupador (Hemiptera: Pseudococcidae)',
    nivelImportancia: 'Alto',
    sintomas: ['Masas blancas algodonosas sobre frutos, ramas y hojas', 'Presencia de fumagina asociada'],
    organosAfectados: ['Frutos', 'ramas tiernas', 'pecíolos', 'hojas'],
    condicionesFavorables: ['Ambientes cálidos y húmedos', 'Presencia de hormigas'],
    productosAsociados: [],
    palabrasClave: ['cochinilla', 'algodón blanco', 'hormigas', 'fumagina'],
  },
  {
    id: 'acaros',
    nombreComun: 'Ácaros de la guanábana',
    nombreCientifico: 'Familias Tetranychidae y Eriophyidae',
    clasificacion: 'Ácaros fitófagos',
    nivelImportancia: 'Medio - Alto',
    sintomas: ['Coloración café o bronceada en la superficie del fruto', 'Rugosidad de la epidermis'],
    organosAfectados: ['Epidermis del fruto', 'hojas'],
    condicionesFavorables: ['Periodos de menor precipitación', 'Estrés hídrico'],
    productosAsociados: [],
    palabrasClave: ['ácaros', 'fruto café', 'cáscara bronceada', 'daño superficial'],
  },
  {
    id: 'avispa-guanabana',
    nombreComun: 'Avispa de la guanábana (barrenador de semillas)',
    nombreCientifico: 'Bephratelloides cubensis Ashmead',
    clasificacion: 'Insecto perforador del fruto y de la semilla',
    nivelImportancia: 'Alto',
    sintomas: ['Pequeños orificios circulares sobre el fruto', 'Daños internos en semillas', 'Caída prematura'],
    organosAfectados: ['Frutos', 'semillas'],
    condicionesFavorables: ['Frutos jóvenes sin protección', 'Ausencia de embolsado'],
    productosAsociados: [],
    palabrasClave: ['avispa', 'bephratelloides', 'fruto perforado', 'embolsado'],
  },
  {
    id: 'perforador-fruto',
    nombreComun: 'Perforador del fruto',
    nombreCientifico: 'Cerconota anonella Sepp',
    clasificacion: 'Insecto lepidóptero perforador del fruto',
    nivelImportancia: 'Alto',
    sintomas: ['Pequeños orificios de entrada', 'Galerías internas', 'Restos de excremento', 'Pudrición interna'],
    organosAfectados: ['Frutos', 'semillas', 'pulpa'],
    condicionesFavorables: ['Frutos en desarrollo', 'Alta humedad ambiental'],
    productosAsociados: ['Permetrina', 'Imidacloprid'],
    palabrasClave: ['perforador del fruto', 'cerconota', 'galerías', 'gusano'],
  },
  {
    id: 'chinche-encaje',
    nombreComun: 'Chinche de encaje',
    nombreCientifico: 'Corythucha gossypii',
    clasificacion: 'Insecto chupador de savia',
    nivelImportancia: 'Alto',
    sintomas: ['Puntos amarillos o clorosis en el haz', 'Aspecto plateado o bronceado', 'Defoliación en casos severos'],
    organosAfectados: ['Hojas', 'brotes tiernos'],
    condicionesFavorables: ['Temperaturas cálidas y humedad elevada', 'Alta densidad de follaje'],
    productosAsociados: [],
    palabrasClave: ['chinche de encaje', 'hojas plateadas', 'clorosis'],
  },
  {
    id: 'picudo-guanabana',
    nombreComun: 'Picudo de la guanábana (barrenador del tronco)',
    nombreCientifico: 'Cratosomus inaequalis',
    clasificacion: 'Insecto barrenador (Coleoptera: Curculionidae)',
    nivelImportancia: 'Medio - Alto',
    sintomas: ['Orificios en tronco o ramas', 'Aserrín alrededor de perforaciones', 'Marchitez de ramas'],
    organosAfectados: ['Tronco', 'ramas principales', 'tallos'],
    condicionesFavorables: ['Árboles debilitados', 'Heridas en troncos o ramas'],
    productosAsociados: [],
    palabrasClave: ['picudo', 'barrenador', 'gorgojo', 'aserrín'],
  },
  {
    id: 'hormigas-cortadoras',
    nombreComun: 'Hormigas cortadoras y asociadas al cultivo',
    nombreCientifico: 'Atta spp. y Acromyrmex spp.',
    clasificacion: 'Insectos sociales (Hymenoptera: Formicidae)',
    nivelImportancia: 'Medio',
    sintomas: ['Hojas cortadas parcial o completamente', 'Caminos o senderos de hormigas', 'Incremento de cochinillas'],
    organosAfectados: ['Hojas', 'brotes tiernos', 'ramas jóvenes'],
    condicionesFavorables: ['Alta disponibilidad de vegetación', 'Presencia de cochinillas'],
    productosAsociados: [],
    palabrasClave: ['hormigas', 'hormiguero', 'hojas cortadas'],
  },
  {
    id: 'escama-hemisferica',
    nombreComun: 'Escama hemisférica',
    nombreCientifico: 'Saissetia sp.',
    clasificacion: 'Insecto chupador (Hemiptera: Coccidae)',
    nivelImportancia: 'Medio',
    sintomas: ['Estructuras convexas marrón oscuro en hojas/ramas/brotes', 'Melaza sobre la superficie', 'Fumagina asociada'],
    organosAfectados: ['Hojas', 'ramas', 'brotes tiernos'],
    condicionesFavorables: ['Aumento de población en estación seca', 'Escasa ventilación'],
    productosAsociados: ['Malatión con aceite blanco'],
    palabrasClave: ['escama', 'saissetia', 'melaza', 'fumagina'],
  },
  {
    id: 'polilla-guanabana',
    nombreComun: 'Polilla de la guanábana',
    nombreCientifico: 'Tecla ortygnus',
    clasificacion: 'Insecto lepidóptero (Lycaenidae)',
    nivelImportancia: 'Alto',
    sintomas: ['Larvas en botones florales', 'Flores dañadas o caídas', 'Frutos muy pequeños perforados'],
    organosAfectados: ['Flores', 'frutos en estado muy temprano'],
    condicionesFavorables: ['Inicio y desarrollo de la floración', 'Monitoreo insuficiente'],
    productosAsociados: [],
    palabrasClave: ['polilla de la guanábana', 'tecla ortygnus', 'aborto floral'],
  },
];

@Injectable()
export class PlagasService {
  findAll(): Plaga[] {
    return PLAGAS;
  }

  findById(id: string): Plaga {
    const plaga = PLAGAS.find((p) => p.id === id);
    if (!plaga) {
      throw new NotFoundException(`No existe información registrada sobre esa plaga dentro de la base de conocimientos del sistema.`);
    }
    return plaga;
  }

  /**
   * Puede devolver varias coincidencias a propósito: 7_REGLAS_PLAGAS.md
   * prohíbe identificar una única plaga solo por una palabra clave.
   */
  buscarPorSintoma(termino: string): Plaga[] {
    const t = termino.toLowerCase();
    return PLAGAS.filter(
      (p) =>
        p.palabrasClave.some((k) => k.toLowerCase().includes(t)) ||
        p.sintomas.some((s) => s.toLowerCase().includes(t)),
    );
  }
}