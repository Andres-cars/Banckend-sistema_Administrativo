import CargaHorariaService from '../services/cargaHoraria.service.js';
import HistorialService from '../services/historial.service.js'; 

const cargaService = new CargaHorariaService();
const historial = new HistorialService(); 


const responderError = (res, error, mensaje) => res.status(error.requiereConfirmacion ? 409 : 400).json({
  success: false,
  requiereConfirmacion: !!error.requiereConfirmacion,
  detalle: error.detalle || null,
  message: error.message || mensaje,
});


const avisoExceso = (r) => (r.superaMaximo
  ? ` Atención: el docente queda con ${r.totalDocente} h (máximo ${r.maximo} h).`
  : '');


export const getAll = async (req, res) => {
  try {
    const cargas = await cargaService.getAll();
    return res.json({
      success: true,
      data: cargas,
      total: cargas.length,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Error al obtener cargas horarias',
    });
  }
};


export const getResumen = async (req, res) => {
  try {
    const periodoId = req.query.periodo_id ? Number(req.query.periodo_id) : null;
    const data = await cargaService.resumen(periodoId);
    return res.json({ success: true, data });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message || 'Error al calcular los totales de horas',
    });
  }
};


export const getById = async (req, res) => {
  try {
    const { id } = req.params;
    const carga = await cargaService.getById(Number(id));
    return res.json({
      success: true,
      data: carga,
    });
  } catch (error) {
    return res.status(404).json({
      success: false,
      message: error.message || 'Carga horaria no encontrada',
    });
  }
};


export const create = async (req, res) => {
  try {
    const { docente_id, asignatura_id, curso_id, periodo_id, horas_semanales, confirmarExceso } = req.body;

    const resultado = await cargaService.create(
      { docente_id, asignatura_id, curso_id, periodo_id, horas_semanales },
      { confirmarExceso: confirmarExceso === true },
    );
    const { carga } = resultado;

    
    const nueva = await cargaService.getById(carga.id);
    await historial.registrar({
      usuarioId: req.user?.id,
      tabla: 'cargas_horarias',
      registroId: carga.id,
      accion: 'CREAR',
      descripcion: `${resultado.reactivada ? 'Reactivó' : 'Creó'} la carga: ${historial.describirCarga(nueva)}`
        + (resultado.superaMaximo ? ` (docente con ${resultado.totalDocente} h, confirmado)` : ''),
    });

    return res.status(201).json({
      success: true,
      message: 'Carga horaria creada correctamente.' + avisoExceso(resultado),
      data: carga,
      totalDocente: resultado.totalDocente,
      superaMaximo: resultado.superaMaximo,
    });
  } catch (error) {
    return responderError(res, error, 'Error al crear carga horaria');
  }
};


export const update = async (req, res) => {
  try {
    const { id } = req.params;
    const { docente_id, asignatura_id, curso_id, periodo_id, horas_semanales, confirmarExceso } = req.body;

    
    const antes = (await cargaService.getById(Number(id))).toJSON();

    const resultado = await cargaService.update(
      Number(id),
      { docente_id, asignatura_id, curso_id, periodo_id, horas_semanales },
      { confirmarExceso: confirmarExceso === true },
    );

    
    const despues = await cargaService.getById(Number(id));
    await historial.registrar({
      usuarioId: req.user?.id,
      tabla: 'cargas_horarias',
      registroId: Number(id),
      accion: 'EDITAR',
      descripcion: `Editó la carga ${historial.describirCarga(antes)}: ${historial.cambiosCarga(antes, despues)}`
        + (resultado.superaMaximo ? ` (docente con ${resultado.totalDocente} h, confirmado)` : ''),
    });

    return res.json({
      success: true,
      message: 'Carga horaria actualizada correctamente.' + avisoExceso(resultado),
      data: resultado.carga,
      totalDocente: resultado.totalDocente,
      superaMaximo: resultado.superaMaximo,
    });
  } catch (error) {
    return responderError(res, error, 'Error al actualizar carga horaria');
  }
};


export const deleteCarga = async (req, res) => {
  try {
    const { id } = req.params;

   
    const carga = await cargaService.getById(Number(id));

    const result = await cargaService.delete(Number(id));

    await historial.registrar({
      usuarioId: req.user?.id,
      tabla: 'cargas_horarias',
      registroId: Number(id),
      accion: 'ELIMINAR',
      descripcion: `Eliminó la carga: ${historial.describirCarga(carga)}`,
    });
    return res.json({
      success: true,
      ...result,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message || 'Error al eliminar carga horaria',
    });
  }
};


export const getByDocente = async (req, res) => {
  try {
    const { docenteId } = req.params;
    const cargas = await cargaService.getByDocente(Number(docenteId));
    return res.json({
      success: true,
      data: cargas,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Error al obtener cargas del docente',
    });
  }
};


export const getByCurso = async (req, res) => {
  try {
    const { cursoId } = req.params;
    const cargas = await cargaService.getByCurso(Number(cursoId));
    return res.json({
      success: true,
      data: cargas,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Error al obtener cargas del curso',
    });
  }
};