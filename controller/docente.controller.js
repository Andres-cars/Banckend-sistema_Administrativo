// src/controllers/docente.controller.js
import DocenteService from '../services/docente.service.js';

const docenteService = new DocenteService();

// 📋 Listar docentes (?todos=true incluye los desactivados)
export const getAll = async (req, res) => {
  try {
    const docentes = await docenteService.getAll(req.query.todos === 'true');
    return res.json({
      success: true,
      data: docentes,
      total: docentes.length,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Error al obtener docentes',
    });
  }
};

// 🔍 Obtener un docente por ID
export const getById = async (req, res) => {
  try {
    const { id } = req.params;
    const docente = await docenteService.getById(Number(id));
    return res.json({
      success: true,
      data: docente,
    });
  } catch (error) {
    return res.status(404).json({
      success: false,
      message: error.message || 'Docente no encontrado',
    });
  }
};

// 📝 Crear un nuevo docente (con usuario opcional)
export const create = async (req, res) => {
  try {
    const { nombres, apellidos, identificacion, especialidad, usuario, password } = req.body;

    if (!nombres?.trim() || !apellidos?.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Nombres y apellidos son obligatorios',
      });
    }

    // Si se proporciona usuario, la contraseña también es obligatoria
    if (usuario && !password) {
      return res.status(400).json({
        success: false,
        message: 'La contraseña es obligatoria si se crea un usuario',
      });
    }

    // La contraseña debe tener al menos 8 caracteres
    if (password && password.length < 8) {
      return res.status(400).json({
        success: false,
        message: 'La contraseña debe tener al menos 8 caracteres',
      });
    }

    // ✅ A3.2: la identificación (obligatoria, cédula o pasaporte, única) se valida en el servicio
    const docente = await docenteService.create({
      nombres,
      apellidos,
      identificacion,
      especialidad,
      usuario,
      password,
    });

    return res.status(201).json({
      success: true,
      message: usuario ? 'Docente y usuario creados correctamente' : 'Docente creado correctamente',
      data: docente,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message || 'Error al crear docente',
    });
  }
};

// ✏️ Actualizar un docente
export const update = async (req, res) => {
  try {
    const { id } = req.params;
    const { nombres, apellidos, identificacion, especialidad } = req.body;

    if ((nombres !== undefined && !String(nombres).trim()) || (apellidos !== undefined && !String(apellidos).trim())) {
      return res.status(400).json({
        success: false,
        message: 'Nombres y apellidos son obligatorios',
      });
    }

    const docente = await docenteService.update(Number(id), {
      nombres,
      apellidos,
      identificacion,
      especialidad,
    });

    return res.json({
      success: true,
      message: 'Docente actualizado correctamente',
      data: docente,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message || 'Error al actualizar docente',
    });
  }
};

// 🗑️ Desactivar un docente (✅ A3.2: avisa si tiene cargas horarias activas)
export const deleteDocente = async (req, res) => {
  try {
    const { id } = req.params;
    const result = await docenteService.delete(Number(id));
    return res.json({
      success: true,
      ...result,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message || 'Error al desactivar docente',
    });
  }
};

// ♻️ Reactivar un docente desactivado (✅ A3.2)
export const reactivar = async (req, res) => {
  try {
    const docente = await docenteService.reactivar(Number(req.params.id));
    return res.json({
      success: true,
      message: 'Docente reactivado correctamente',
      data: docente,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message || 'Error al reactivar docente',
    });
  }
};

// 🔍 Buscar docentes por nombre, apellido o identificación
export const search = async (req, res) => {
  try {
    const { termino } = req.query;
    if (!termino || !String(termino).trim()) {
      return await getAll(req, res);
    }
    const docentes = await docenteService.search(termino);
    return res.json({
      success: true,
      data: docentes,
      total: docentes.length,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Error al buscar docentes',
    });
  }
};

// 🔑 Restablecer contraseña de un docente (solo ADMIN)
export const resetPassword = async (req, res) => {
  try {
    const { id } = req.params;
    const { password, usuario } = req.body;

    // La nueva contraseña debe tener al menos 8 caracteres
    if (!password || password.length < 8) {
      return res.status(400).json({
        success: false,
        message: 'La contraseña debe tener al menos 8 caracteres',
      });
    }

    const result = await docenteService.resetPassword(Number(id), { password, usuario });

    return res.json({
      success: true,
      message: result.creado ? 'Acceso creado correctamente' : 'Contraseña restablecida correctamente',
      data: result,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message || 'Error al restablecer la contraseña',
    });
  }
};