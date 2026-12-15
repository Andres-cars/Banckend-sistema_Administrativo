// src/controllers/curso.controller.js
import CursoService from '../services/curso.service.js';

const cursoService = new CursoService();

// Respuesta de error: 409 cuando el aula ya está asignada y hace falta confirmar 
const responderError = (res, error, mensaje) => res.status(error.requiereConfirmacion ? 409 : 400).json({
  success: false,
  requiereConfirmacion: !!error.requiereConfirmacion,
  message: error.message || mensaje,
});

// 📋 Listar cursos ( ?todos=true incluye los desactivados)
export const getAll = async (req, res) => {
  try {
    const cursos = await cursoService.getAll(req.query.todos === 'true');
    return res.json({
      success: true,
      data: cursos,
      total: cursos.length,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Error al obtener cursos',
    });
  }
};

// 🔍 Obtener curso por ID
export const getById = async (req, res) => {
  try {
    const { id } = req.params;
    const curso = await cursoService.getById(Number(id));
    return res.json({
      success: true,
      data: curso,
    });
  } catch (error) {
    return res.status(404).json({
      success: false,
      message: error.message || 'Curso no encontrado',
    });
  }
};

// 📝 Crear curso (el nivel y la sección se deducen del grado)
export const create = async (req, res) => {
  try {
    const { grado, paralelo, aula_id, confirmarAula } = req.body;

    if (!grado || !paralelo) {
      return res.status(400).json({
        success: false,
        message: 'Grado y paralelo son obligatorios',
      });
    }

    const curso = await cursoService.create({ grado, paralelo, aula_id, confirmarAula });

    return res.status(201).json({
      success: true,
      message: 'Curso creado correctamente',
      data: curso,
    });
  } catch (error) {
    return responderError(res, error, 'Error al crear curso');
  }
};

// ✏️ Actualizar curso
export const update = async (req, res) => {
  try {
    const { id } = req.params;
    const { grado, paralelo, aula_id, confirmarAula } = req.body;

    const curso = await cursoService.update(Number(id), { grado, paralelo, aula_id, confirmarAula });

    return res.json({
      success: true,
      message: 'Curso actualizado correctamente',
      data: curso,
    });
  } catch (error) {
    return responderError(res, error, 'Error al actualizar curso');
  }
};

// 🗑️ Desactivar curso (visa si tiene cargas horarias)
export const deleteCurso = async (req, res) => {
  try {
    const { id } = req.params;
    const result = await cursoService.delete(Number(id));
    return res.json({
      success: true,
      ...result,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message || 'Error al desactivar curso',
    });
  }
};

// ♻️ Activar / desactivar curso 
export const cambiarEstado = async (req, res) => {
  try {
    const { estado } = req.body;
    if (typeof estado !== 'boolean') {
      return res.status(400).json({ success: false, message: 'El estado debe ser true o false' });
    }
    const result = await cursoService.cambiarEstado(Number(req.params.id), estado);
    return res.json({ success: true, ...result });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message || 'Error al cambiar el estado del curso',
    });
  }
};

// 🔍 Buscar cursos
export const search = async (req, res) => {
  try {
    const { termino } = req.query;
    if (!termino || !String(termino).trim()) {
      return await getAll(req, res);
    }
    const cursos = await cursoService.search(termino);
    return res.json({
      success: true,
      data: cursos,
      total: cursos.length,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Error al buscar cursos',
    });
  }
};