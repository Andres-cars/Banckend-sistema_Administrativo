// controller/jornada.controller.js
// consultar y configurar las jornadas de cada sección
import JornadaService from '../services/jornada.service.js';

const jornadaService = new JornadaService();

// 📋 Las tres jornadas (Básica superior, Bachillerato y Escuela) con sus bloques
export const getAll = async (req, res) => {
  try {
    const data = await jornadaService.listar();
    return res.json({ success: true, data });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Error al obtener las jornadas',
    });
  }
};

// 🔍 La jornada de una sección
export const getBySeccion = async (req, res) => {
  try {
    const data = await jornadaService.obtener(req.params.seccion);
    return res.json({ success: true, data });
  } catch (error) {
    return res.status(404).json({
      success: false,
      message: error.message || 'Jornada no encontrada',
    });
  }
};

// ✏️ Guardar los bloques de una sección (períodos, receso), validando que no se superpongan
export const updateBloques = async (req, res) => {
  try {
    const data = await jornadaService.actualizar(req.params.seccion, req.body?.bloques);
    return res.json({
      success: true,
      message: 'Jornada actualizada correctamente',
      data,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message || 'Error al actualizar la jornada',
    });
  }
};