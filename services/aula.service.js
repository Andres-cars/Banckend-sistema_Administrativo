// src/services/aula.service.js
import { Op } from 'sequelize';
import Aula from '../models/aula.model.js';
import Curso from '../models/curso.model.js';
import { nombreCurso } from '../utils/curso.js';

class AulaService {

  //  cursos activos que usan cada aula, para mostrarlo en la lista
  async cursosPorAula() {
    const cursos = await Curso.findAll({ where: { estado: true }, attributes: ['id', 'nivel', 'grado', 'paralelo', 'aula_id'] });
    const mapa = new Map();
    for (const c of cursos) {
      if (!c.aula_id) continue;
      if (!mapa.has(c.aula_id)) mapa.set(c.aula_id, []);
      mapa.get(c.aula_id).push(nombreCurso(c));
    }
    return mapa;
  }

  // 📋 Listar aulas ( incluirInactivas = true también devuelve las desactivadas)
  async getAll(incluirInactivas = false) {
    const aulas = await Aula.findAll({
      where: incluirInactivas
        ? { nombre: { [Op.notLike]: '%\\_DEL\\_%' } } // oculta las eliminadas con el método antiguo
        : { estado: true },
      order: [['estado', 'DESC'], ['nombre', 'ASC']],
    });
    const cursos = await this.cursosPorAula();
    return aulas.map((a) => ({ ...(a.toJSON ? a.toJSON() : a), cursos: cursos.get(a.id) || [] }));
  }

  // 🔍 Obtener aula por ID
  async getById(id) {
    const aula = await Aula.findByPk(id);
    if (!aula) throw new Error('Aula no encontrada');
    return aula;
  }

  // (RN-01): el nombre no se repite, ni siquiera con un aula desactivada
  async verificarNombreLibre(nombre, exceptoId = null) {
    const existente = await Aula.findOne({ where: { nombre } });
    if (!existente || existente.id === exceptoId) return;
    if (!existente.estado) throw new Error('Ya existe un aula con este nombre, pero está desactivada. Reactívala en lugar de crearla de nuevo.');
    throw new Error('Ya existe un aula con este nombre');
  }

  // 📝 Crear aula
  async create(data) {
    const nombre = String(data.nombre || '').trim();
    if (!nombre) throw new Error('El nombre del aula es obligatorio');
    await this.verificarNombreLibre(nombre);
    return await Aula.create({ nombre, capacidad: data.capacidad || null, tipo: data.tipo || null, estado: true });
  }

  // ✏️ Actualizar aula
  async update(id, data) {
    const aula = await this.getById(id);
    const cambios = {};
    if (data.nombre !== undefined) {
      const nombre = String(data.nombre).trim();
      if (!nombre) throw new Error('El nombre del aula es obligatorio');
      if (nombre !== aula.nombre) await this.verificarNombreLibre(nombre, aula.id);
      cambios.nombre = nombre;
    }
    if (data.capacidad !== undefined) cambios.capacidad = data.capacidad || null;
    if (data.tipo !== undefined) cambios.tipo = data.tipo || null;
    await aula.update(cambios);
    return aula;
  }

  // 🗑️ Desactivar aula
  // no se altera el nombre y no se desactiva un aula que todavía usa un curso activo
  async delete(id) {
    const aula = await this.getById(id);
    if (!aula.estado) throw new Error('El aula ya está desactivada');
    const usada = await Curso.findAll({ where: { aula_id: aula.id, estado: true }, attributes: ['id', 'nivel', 'grado', 'paralelo'] });
    if (usada.length > 0) {
      throw new Error(`El aula ${aula.nombre} está asignada a ${usada.map(nombreCurso).join(', ')}. Asigna otra aula a ese curso antes de desactivarla.`);
    }
    await aula.update({ estado: false });
    return { message: 'Aula desactivada correctamente' };
  }

  // ♻️ Activar o desactivar
  async cambiarEstado(id, estado) {
    if (!estado) return await this.delete(id);
    const aula = await this.getById(id);
    if (aula.estado) throw new Error('El aula ya está activa');
    await this.verificarNombreLibre(aula.nombre, aula.id);
    await aula.update({ estado: true });
    return { message: 'Aula reactivada correctamente' };
  }

  // 🔍 Buscar aulas
  async search(termino) {
    const texto = String(termino).trim();
    return await Aula.findAll({
      where: {
        estado: true,
        [Op.or]: [
          { nombre: { [Op.like]: `%${texto}%` } },
          { tipo: { [Op.like]: `%${texto}%` } },
        ],
      },
      order: [['nombre', 'ASC']],
    });
  }
}

export default AulaService;