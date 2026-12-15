// services/jornada.service.js
// jornadas por sección.
// Cada sección (tipo_educacion) tiene sus bloques: períodos de clase con hora de inicio y fin y su receso.
// El generador toma los bloques de la sección del curso (data-loader.js); los días son de lunes a viernes.
import { sequelize } from '../config/database.js';
import BloqueHorario from '../models/bloqueHorario.model.js';
import Jornada from '../models/jornada.model.js';
import Curso from '../models/curso.model.js';
import Horario from '../models/horario.model.js';
import DetalleHorario from '../models/detalleHorario.model.js';
import { obtenerDias } from '../algorithms/genetic/data-loader.js';

export const SECCIONES = {
  BASICA: { nombre: 'Básica superior', cursos: '8.º a 10.º EGB', seccion: 'Colegio' },
  BACHILLERATO: { nombre: 'Bachillerato', cursos: '1.º a 3.º BGU', seccion: 'Colegio' },
  ESCUELA: { nombre: 'Escuela', cursos: 'Inicial a 7.º EGB', seccion: 'Escuela' },
};
export const TIPOS_BLOQUE = ['CLASE', 'RECREO', 'ALMUERZO'];
const MAX_BLOQUES = 15;

const HORA = /^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/;
const aMinutos = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

// Devuelve 'HH:MM' o lanza un error con la posición del bloque
function normalizarHora(valor, posicion, campo) {
  const texto = String(valor ?? '').trim();
  if (!HORA.test(texto)) throw new Error(`Bloque ${posicion}: la hora de ${campo} no es válida (usa el formato HH:MM).`);
  return texto.slice(0, 5);
}

/**
 * Valida los bloques de una sección y los devuelve ordenados por hora, con su número de orden.
 * Reglas: hora de inicio menor que la de fin, tipo válido, sin superposiciones,
 * al menos un período de clase y un receso, y todo dentro de la jornada general (si se indica).
 */
export function validarBloques(bloques, limites = null) {
  if (!Array.isArray(bloques) || bloques.length === 0) throw new Error('La jornada debe tener al menos un bloque.');
  if (bloques.length > MAX_BLOQUES) throw new Error(`La jornada no puede tener más de ${MAX_BLOQUES} bloques.`);

  const lista = bloques.map((b, i) => {
    const posicion = i + 1;
    const inicio = normalizarHora(b.hora_inicio ?? b.inicio, posicion, 'inicio');
    const fin = normalizarHora(b.hora_fin ?? b.fin, posicion, 'fin');
    const tipo = String(b.tipo || 'CLASE').toUpperCase();
    if (!TIPOS_BLOQUE.includes(tipo)) throw new Error(`Bloque ${posicion}: el tipo debe ser CLASE, RECREO o ALMUERZO.`);
    if (aMinutos(inicio) >= aMinutos(fin)) throw new Error(`Bloque ${posicion}: la hora de inicio (${inicio}) debe ser anterior a la de fin (${fin}).`);
    return { inicio, fin, tipo };
  });

  lista.sort((a, b) => aMinutos(a.inicio) - aMinutos(b.inicio));

  //  los períodos de una sección no se superponen
  for (let i = 1; i < lista.length; i++) {
    const anterior = lista[i - 1];
    const actual = lista[i];
    if (aMinutos(actual.inicio) < aMinutos(anterior.fin)) {
      throw new Error(`Los bloques ${anterior.inicio}–${anterior.fin} y ${actual.inicio}–${actual.fin} se superponen.`);
    }
  }

  if (!lista.some((b) => b.tipo === 'CLASE')) throw new Error('La jornada debe tener al menos un período de clase.');
  if (!lista.some((b) => b.tipo === 'RECREO')) throw new Error('La jornada debe tener su receso (un bloque de tipo RECREO).');

  if (limites) {
    const primero = lista[0];
    const ultimo = lista[lista.length - 1];
    if (aMinutos(primero.inicio) < aMinutos(limites.inicio) || aMinutos(ultimo.fin) > aMinutos(limites.fin)) {
      throw new Error(`Los bloques deben estar dentro de la jornada de la institución (${limites.inicio} a ${limites.fin}).`);
    }
  }

  return lista.map((b, i) => ({ orden: i + 1, ...b }));
}

// Resumen que se muestra en la pantalla: períodos, horas semanales, inicio, fin y receso
export function resumir(bloques) {
  const clases = bloques.filter((b) => b.tipo === 'CLASE');
  const dias = obtenerDias();
  return {
    periodosPorDia: clases.length,
    horasSemanales: clases.length * dias.length,
    inicio: bloques[0]?.inicio || null,
    fin: bloques[bloques.length - 1]?.fin || null,
    recesos: bloques.filter((b) => b.tipo === 'RECREO').map((b) => `${b.inicio}–${b.fin}`),
  };
}

const verificarSeccion = (codigo) => {
  const clave = String(codigo || '').toUpperCase();
  if (!SECCIONES[clave]) throw new Error('Sección no válida. Usa BASICA, BACHILLERATO o ESCUELA.');
  return clave;
};

class JornadaService {

  // Franja general de la institución (tabla jornadas, MATUTINA 07:30–13:05)
  async jornadaGeneral() {
    const jornada = await Jornada.findOne({ where: { estado: true }, order: [['id', 'ASC']] });
    if (!jornada) return null;
    return { nombre: jornada.nombre, inicio: jornada.hora_inicio.slice(0, 5), fin: jornada.hora_fin.slice(0, 5) };
  }

  // Número de horarios guardados (activos) de cada sección: se avisa antes de cambiar su jornada
  async horariosPorSeccion() {
    const horarios = await Horario.findAll({ where: { estado: true }, attributes: ['id'] });
    const conteo = { BASICA: new Set(), BACHILLERATO: new Set(), ESCUELA: new Set() };
    if (horarios.length === 0) return { BASICA: 0, BACHILLERATO: 0, ESCUELA: 0 };

    const detalles = await DetalleHorario.findAll({
      where: { horario_id: horarios.map((h) => h.id) },
      attributes: ['horario_id'],
      include: [{ association: 'carga_horaria', attributes: ['id'], include: [{ association: 'curso', attributes: ['tipo_educacion'] }] }],
    });
    for (const d of detalles) {
      const tipo = d.carga_horaria?.curso?.tipo_educacion;
      if (conteo[tipo]) conteo[tipo].add(d.horario_id);
    }
    return { BASICA: conteo.BASICA.size, BACHILLERATO: conteo.BACHILLERATO.size, ESCUELA: conteo.ESCUELA.size };
  }

  async cursosPorSeccion() {
    const cursos = await Curso.findAll({ where: { estado: true }, attributes: ['tipo_educacion'] });
    const conteo = { BASICA: 0, BACHILLERATO: 0, ESCUELA: 0 };
    for (const c of cursos) if (conteo[c.tipo_educacion] !== undefined) conteo[c.tipo_educacion]++;
    return conteo;
  }

  // 📋 Las tres jornadas con sus bloques y su resumen
  async listar() {
    const [bloquesDB, general, cursos, horarios] = await Promise.all([
      BloqueHorario.findAll({ where: { estado: true }, order: [['tipo_educacion', 'ASC'], ['orden', 'ASC']] }),
      this.jornadaGeneral(),
      this.cursosPorSeccion(),
      this.horariosPorSeccion(),
    ]);

    const secciones = Object.entries(SECCIONES).map(([codigo, info]) => {
      const bloques = bloquesDB
        .filter((b) => b.tipo_educacion === codigo)
        .map((b) => ({ orden: b.orden, inicio: b.hora_inicio.slice(0, 5), fin: b.hora_fin.slice(0, 5), tipo: b.tipo }));
      return {
        codigo,
        ...info,
        dias: obtenerDias(),
        bloques,
        resumen: resumir(bloques),
        cursosActivos: cursos[codigo],
        horariosGuardados: horarios[codigo],
      };
    });

    return { jornadaGeneral: general, secciones };
  }

  async obtener(codigo) {
    const clave = verificarSeccion(codigo);
    const { jornadaGeneral, secciones } = await this.listar();
    return { jornadaGeneral, ...secciones.find((s) => s.codigo === clave) };
  }

  // ✏️ Reemplaza los bloques de una sección (todo o nada, en una transacción)
  async actualizar(codigo, bloques) {
    const clave = verificarSeccion(codigo);
    const general = await this.jornadaGeneral();
    const validos = validarBloques(bloques, general);

    await sequelize.transaction(async (t) => {
      await BloqueHorario.destroy({ where: { tipo_educacion: clave }, transaction: t });
      await BloqueHorario.bulkCreate(
        validos.map((b) => ({
          tipo_educacion: clave,
          orden: b.orden,
          hora_inicio: `${b.inicio}:00`,
          hora_fin: `${b.fin}:00`,
          tipo: b.tipo,
          estado: true,
        })),
        { transaction: t },
      );
    });

    return await this.obtener(clave);
  }
}

export default JornadaService;