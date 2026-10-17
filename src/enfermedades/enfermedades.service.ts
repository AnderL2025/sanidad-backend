import { Injectable, NotFoundException } from '@nestjs/common';
import { Enfermedad } from './interfaces/enfermedad.interface';

/**
 * Datos extraídos literalmente de 02_ENFERMEDADES.md (KB auditada, 75/75 PASA).
 * TEMPORAL: cuando se conecte el RAG (Fase 4), este arreglo se reemplaza por
 * consultas al vector store sobre el archivo .md original. La firma pública
 * del servicio no cambia, por lo que ningún consumidor debe modificarse.
 * No se agrega aquí ninguna información que no exista ya en la KB validada.
 */
const ENFERMEDADES: Enfermedad[] = [
  {
    id: 'alternariosis',
    nombreComun: 'Alternariosis',
    nombreCientifico: 'Alternaria spp.',
    clasificacion: 'Enfermedad fungosa foliar',
    nivelImportancia: 'Alto',
    sintomas: [
      'Aparición de pequeños puntos negros sobre la hoja',
      'Incremento progresivo del tamaño de las manchas',
      'Necrosis del tejido afectado',
      'Secamiento parcial o total de las hojas',
      'Defoliación',
    ],
    organosAfectados: ['Hojas'],
    condicionesFavorables: [
      'Humedad relativa elevada',
      'Lluvias frecuentes',
      'Escasa ventilación entre ramas',
    ],
    productosAsociados: ['Difenoconazol 250 EC'],
    palabrasClave: ['alternaria', 'puntos negros', 'manchas negras', 'defoliación'],
  },
  {
    id: 'antracnosis',
    nombreComun: 'Antracnosis',
    nombreCientifico: 'Colletotrichum gloeosporioides',
    clasificacion: 'Enfermedad fungosa',
    nivelImportancia: 'Muy alto',
    sintomas: [
      'Manchas de color café oscuro sobre hojas y frutos',
      'Pudrición de frutos',
      'Necrosis en brotes jóvenes',
      'Marchitez de flores',
      'Caída prematura de frutos',
    ],
    organosAfectados: ['Hojas', 'brotes', 'flores', 'ramas', 'frutos'],
    condicionesFavorables: [
      'Humedad relativa elevada y precipitaciones constantes',
      'Escasa circulación de aire',
    ],
    productosAsociados: ['Difenoconazol 250 EC'],
    palabrasClave: ['antracnosis', 'colletotrichum', 'frutos podridos', 'manchas cafés'],
  },
  {
    id: 'phytophthora',
    nombreComun: 'Pudrición radicular y del cuello (Phytophthora)',
    nombreCientifico: 'Phytophthora spp.',
    clasificacion: 'Enfermedad causada por oomicetos',
    nivelImportancia: 'Alto',
    sintomas: [
      'Amarillamiento progresivo de las hojas',
      'Marchitez de la planta, incluso con suelo húmedo',
      'Raíces oscuras y blandas',
      'Necrosis en la base del tallo',
    ],
    organosAfectados: ['Raíces', 'cuello del tallo', 'base del tronco'],
    condicionesFavorables: ['Humedad del suelo elevada', 'Drenaje deficiente'],
    productosAsociados: [],
    palabrasClave: ['phytophthora', 'pudrición de raíz', 'marchitez', 'encharcamiento'],
  },
  {
    id: 'pudricion-peduncular',
    nombreComun: 'Pudrición del pedúnculo',
    nombreCientifico: 'Colletotrichum spp. y otros patógenos oportunistas',
    clasificacion: 'Enfermedad fungosa',
    nivelImportancia: 'Medio - Alto',
    sintomas: [
      'Oscurecimiento del pedúnculo',
      'Tejidos blandos y húmedos en la unión del fruto',
      'Caída prematura de frutos',
    ],
    organosAfectados: ['Pedúnculo', 'frutos'],
    condicionesFavorables: ['Alta humedad relativa', 'Heridas mecánicas en el pedúnculo'],
    productosAsociados: [],
    palabrasClave: ['pedúnculo', 'pudrición', 'frutos caídos'],
  },
  {
    id: 'mancha-blanca',
    nombreComun: 'Mancha blanca de la hoja',
    nombreCientifico: 'Cercospora annonae',
    clasificacion: 'Enfermedad fungosa foliar',
    nivelImportancia: 'Medio - Alto',
    sintomas: [
      'Pequeñas manchas oscuras en el haz y envés de las hojas',
      'Manchas marrón oscuro con borde marrón rojizo',
      'Caída prematura de hojas en casos avanzados',
    ],
    organosAfectados: ['Hojas'],
    condicionesFavorables: ['Humedad relativa elevada', 'Malezas dentro del cultivo'],
    productosAsociados: [],
    palabrasClave: ['mancha blanca', 'cercospora', 'borde rojizo'],
  },
  {
    id: 'fumagina',
    nombreComun: 'Fumagina',
    nombreCientifico: 'Capnodium spp. y géneros relacionados',
    clasificacion: 'Enfermedad fungosa superficial, secundaria a plagas',
    nivelImportancia: 'Medio',
    sintomas: [
      'Capa negra semejante al hollín sobre hojas, ramas y frutos',
      'Disminución del brillo natural de las hojas',
      'Presencia frecuente de cochinillas',
    ],
    organosAfectados: ['Hojas', 'ramas jóvenes', 'frutos'],
    condicionesFavorables: ['Alta humedad relativa', 'Presencia de cochinillas'],
    productosAsociados: [],
    palabrasClave: ['fumagina', 'hollín', 'cochinillas', 'melaza'],
  },
  {
    id: 'pudricion-postcosecha',
    nombreComun: 'Pudriciones fungosas postcosecha del fruto',
    nombreCientifico: 'Rhizopus stolonifer, Aspergillus niger, Penicillium sp., Fusarium chlamydosporum',
    clasificacion: 'Enfermedades fungosas de fruto, mayor incidencia en poscosecha',
    nivelImportancia: 'Medio - Alto',
    sintomas: [
      'Pudrición blanda y húmeda de la pulpa',
      'Crecimiento de moho visible sobre la cáscara',
      'Ablandamiento y mal olor del fruto',
    ],
    organosAfectados: ['Fruto (poscosecha)'],
    condicionesFavorables: ['Heridas en el fruto', 'Alta humedad y temperatura en almacenamiento'],
    productosAsociados: [],
    palabrasClave: ['pudrición poscosecha', 'moho', 'fruta dañada'],
  },
];

@Injectable()
export class EnfermedadesService {
  findAll(): Enfermedad[] {
    return ENFERMEDADES;
  }

  findById(id: string): Enfermedad {
    const enfermedad = ENFERMEDADES.find((e) => e.id === id);
    if (!enfermedad) {
      throw new NotFoundException(`No existe información reg istrada sobre esa enfermedad dentro de la base de conocimientos del sistema.`);
    }
    return enfermedad;
  }

  /**
   * Búsqueda por síntomas/palabras clave. Puede devolver varias coincidencias
   * a propósito: 6_REGLAS_ENFERMEDADES.md prohíbe afirmar una única enfermedad
   * con certeza cuando solo hay síntomas descritos por el usuario.
   */
  buscarPorSintoma(termino: string): Enfermedad[] {
    const t = termino.toLowerCase();
    return ENFERMEDADES.filter(
      (e) =>
        e.palabrasClave.some((p) => p.toLowerCase().includes(t)) ||
        e.sintomas.some((s) => s.toLowerCase().includes(t)),
    );
  }
}