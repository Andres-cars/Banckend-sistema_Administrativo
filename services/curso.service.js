// src/services/curso.service.js
import { Op } from 'sequelize';
import Curso from '../models/curso.model.js';
import Aula from '../models/aula.model.js';
import CargaHoraria from '../models/cargaHoraria.model.js';
import { datosCurso, nombreCurso, tipoEducacionDe } from '../utils/curso.js';

// Se mantiene la exportación para el código que ya la usa
export { tipoEducacionDe };

const INCLUIR_AULA = [{ model: Aula, as: 'aula', attributes: ['id', 'nombre'] }];

// ✅ A3.3 (HU-07, criterio 2): error que el frontend muestra como advertencia con confirmación
export class AulaOcupadaError extends Error {
  constructor(aula, curso) {
    super(`El aula ${aula} ya está asignada a ${curso}. ¿Asignarla también a este curso?`);
    this.requiereConfirmacion = true;
  }
}

class CursoService {

  // 📋 Listar cursos (✅ A3.3: incluirInactivos = true también devuelve los desactivados)
  async getAll(incluirInactivos = false) {
    return await Curso.findAll({
      where: incluirInactivos ? {} : { estado: true },
      include: INCLUIR_AULA,
      order: [['tipo_educacion', 'ASC'], ['grado', 'ASC'], ['paralelo', 'ASC']],
    });
  }

  // 🔍 Obtener un curso por ID
  async getById(id) {
    const curso = await Curso.findByPk(id, { include: INCLUIR_AULA });
    if (!curso) throw new Error('Curso no encontrado');
    return curso;
  }

  // ✅ A3.3 (RN-01): el mismo grado y paralelo no se repite, ni siquiera con un curso desactivado
  async verificarCursoLibre({ grado, paralelo }, exceptoId = null) {
    const existente = await Curso.findOne({ where: { grado, paralelo } });
    if (!existente || existente.id === exceptoId) return;
    const nombre = nombreCurso(existente);
    if (!existente.estado) throw new Error(`El curso ${nombre} existe pero está desactivado. Reactívalo en lugar de crearlo de nuevo.`);
    throw new Error(`Ya existe el curso ${nombre}.`);
  }

  // ✅ A3.3 (HU-07, criterio 2): el aula debe estar activa; si ya la usa otro curso, se pide confirmación
  async verificarAula(aulaId, cursoId = null, confirmar = false) {
    if (aulaId === undefined || aulaId === null || aulaId === '') return null;
    const aula = await Aula.findByPk(Number(aulaId));
    if (!aula || !aula.estado) throw new Error('El aula elegida no existe o está desactivada.');
    if (!confirmar) {
      const otro = await Curso.findOne({ where: { aula_id: aula.id, estado: true } });
      if (otro && otro.id !== cursoId) throw new AulaOcupadaError(aula.nombre, nombreCurso(otro));
    }
    return aula.id;
  }

  // 📝 Crear un curso: el nivel y la sección se deducen del grado (RN-02)
  async create(data) {
    const curso = datosCurso(data);
    await this.verificarCursoLibre(curso);
    const aula_id = await this.verificarAula(data.aula_id, null, data.confirmarAula === true);
    return await Curso.create({ ...curso, aula_id, estado: true });
  }

  // ✏️ Actualizar un curso
  async update(id, data) {
    const curso = await this.getById(id);
    const nuevos = datosCurso({
      grado: data.grado ?? curso.grado,
      paralelo: data.paralelo ?? curso.paralelo,
    });
    if (nuevos.grado !== curso.grado || nuevos.paralelo !== curso.paralelo) {
      await this.verificarCursoLibre(nuevos, curso.id);
    }

    const cambios = { ...nuevos };
    if (data.aula_id !== undefined) {
      cambios.aula_id = await this.verificarAula(data.aula_id, curso.id, data.confirmarAula === true);
    }
    await curso.update(cambios);
    return curso;
  }

  // 🗑️ Desactivar (HU-05, criterio 2: un curso no se elimina, se desactiva)
  // ✅ A3.3: ya no se altera el paralelo, para poder reactivarlo
  async delete(id) {
    const curso = await this.getById(id);
    if (!curso.estado) throw new Error('El curso ya está desactivado');
    const cargasActivas = await CargaHoraria.count({ where: { curso_id: curso.id, estado: true } });
    await curso.update({ estado: false });
    return {
      message: 'Curso desactivado correctamente',
      cargasActivas,
      advertencia: cargasActivas > 0
        ? `El curso ${nombreCurso(curso)} tiene ${cargasActivas} carga(s) horaria(s); no se generará su horario mientras esté desactivado.`
        : null,
    };
  }

  // ♻️ Activar o desactivar
  async cambiarEstado(id, estado) {
    if (!estado) return await this.delete(id);
    const curso = await this.getById(id);
    if (curso.estado) throw new Error('El curso ya está activo');
    await this.verificarCursoLibre({ grado: curso.grado, paralelo: curso.paralelo }, curso.id);
    await curso.update({ estado: true });
    return { message: `Curso ${nombreCurso(curso)} reactivado correctamente` };
  }

  // 🔍 Buscar cursos por grado, paralelo o nivel
  async search(termino) {
    const texto = String(termino).trim();
    return await Curso.findAll({
      where: {
        estado: true,
        [Op.or]: [
          { nivel: { [Op.like]: `%${texto}%` } },
          { grado: { [Op.like]: `%${texto}%` } },
          { paralelo: { [Op.like]: `%${texto}%` } },
        ],
      },
      include: INCLUIR_AULA,
      order: [['tipo_educacion', 'ASC'], ['grado', 'ASC'], ['paralelo', 'ASC']],
    });
  }
}

export default CursoService;