// src/services/asignatura.service.js
import { Op } from 'sequelize';
import Asignatura from '../models/asignatura.model.js';
import CargaHoraria from '../models/cargaHoraria.model.js';

class AsignaturaService {
  
  // 📋 Listar todas las asignaturas
    // 📋 Listar asignaturas
  // - Por defecto solo las ACTIVAS (para cargas horarias, dashboard, etc.)
  // - Con incluirInactivas = true, también las desactivadas (pantalla de Asignaturas)
  async getAll(incluirInactivas = false) {
    const where = incluirInactivas
      ? { nombre: { [Op.notLike]: '%\\_DEL\\_%' } } // oculta las eliminadas con el método antiguo
      : { estado: true };

    return await Asignatura.findAll({
      where,
      order: [['estado', 'DESC'], ['nombre', 'ASC']],
    });
  }

  // 🔍 Obtener asignatura por ID
  async getById(id) {
    const asignatura = await Asignatura.findByPk(id);
    if (!asignatura) {
      throw new Error('Asignatura no encontrada');
    }
    return asignatura;
  }

  // 📝 Crear asignatura
  async create(data) {
    const { nombre, codigo, horas_semanales } = data;

    // Verificar si ya existe por nombre
    const existingNombre = await Asignatura.findOne({ where: { nombre } });
      if (existingNombre) {
      throw new Error(existingNombre.estado
        ? 'Ya existe una asignatura con este nombre'
        : 'Ya existe una asignatura con este nombre, pero está desactivada. Actívala en lugar de crearla de nuevo.');
    }

    // Verificar si ya existe por código
    if (codigo) {
      const existingCodigo = await Asignatura.findOne({ where: { codigo } });
          if (existingCodigo) {
        throw new Error(existingCodigo.estado
          ? 'Ya existe una asignatura con este código'
          : 'Ya existe una asignatura con este código, pero está desactivada. Actívala en lugar de crearla de nuevo.');
      }
    }

    const asignatura = await Asignatura.create({
      nombre,
      codigo,
      horas_semanales,
      estado: true,
    });

    return asignatura;
  }

  // ✏️ Actualizar asignatura
  async update(id, data) {
    const asignatura = await this.getById(id);

    //  tampoco se repite con una asignatura desactivada
    if (data.nombre && data.nombre !== asignatura.nombre) {
      const existing = await Asignatura.findOne({ where: { nombre: data.nombre } });
      if (existing && existing.id !== asignatura.id) {
        throw new Error(existing.estado
          ? 'Ya existe una asignatura con este nombre'
          : 'Ya existe una asignatura con este nombre, pero está desactivada. Actívala en lugar de usar el mismo nombre.');
      }
    }

    if (data.codigo && data.codigo !== asignatura.codigo) {
      const existing = await Asignatura.findOne({ where: { codigo: data.codigo } });
      if (existing && existing.id !== asignatura.id) {
        throw new Error(existing.estado
          ? 'Ya existe una asignatura con este código'
          : 'Ya existe una asignatura con este código, pero está desactivada.');
      }
    }

    await asignatura.update(data);
    return asignatura;
  }

  //  (HU-06, criterio 2): horas que quedarían sin asignar si se desactiva la asignatura
  async impacto(id) {
    const asignatura = await this.getById(id);
    const cargas = await CargaHoraria.findAll({
      where: { asignatura_id: asignatura.id, estado: true },
      attributes: ['id', 'curso_id', 'horas_semanales'],
    });
    const horas = cargas.reduce((total, c) => total + Number(c.horas_semanales || 0), 0);
    const cursos = new Set(cargas.map((c) => c.curso_id)).size;
    return {
      asignatura: asignatura.nombre,
      cargas: cargas.length,
      horas,
      cursos,
      mensaje: horas > 0
        ? `Al desactivar ${asignatura.nombre} quedan ${horas} hora(s) semanales sin asignar en ${cursos} curso(s). `
          + 'Dejará de generarse en todos los cursos. Para un reajuste temporal, usa el escenario «Sin una materia» al generar el horario.'
        : `${asignatura.nombre} no tiene cargas horarias activas.`,
    };
  }

  // 🔄 Activar / desactivar asignatura (no se borra nada)
  //  al desactivar devuelve cuántas horas quedan sin asignar
  async cambiarEstado(id, estado) {
    const asignatura = await this.getById(id);
    if (!!estado === !!asignatura.estado) {
      throw new Error(estado ? 'La asignatura ya está activa' : 'La asignatura ya está desactivada');
    }
    const impacto = estado ? null : await this.impacto(id);
    await asignatura.update({ estado: !!estado });
    return { asignatura, impacto };
  }

  // 🗑️ Eliminar = desactivar ( ya no se altera el nombre ni el código)
  async delete(id) {
    const { impacto } = await this.cambiarEstado(id, false);
    return { message: 'Asignatura desactivada correctamente', impacto };
  }

  // 🔍 Buscar asignaturas
  async search(termino) {
    const { Op } = await import('sequelize');
    return await Asignatura.findAll({
      where: {
        estado: true,
        [Op.or]: [
          { nombre: { [Op.like]: `%${termino}%` } },
          { codigo: { [Op.like]: `%${termino}%` } },
        ],
      },
      order: [['nombre', 'ASC']],
    });
  }
}

export default AsignaturaService;