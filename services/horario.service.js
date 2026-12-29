// services/horario.service.js
import { generarHorario } from '../algorithms/genetic/genetic-algorithm.js';
import { validarHorario } from '../algorithms/genetic/validador.js'; 
import Horario from '../models/horario.model.js';
import DetalleHorario from '../models/detalleHorario.model.js';
import CargaHoraria from '../models/cargaHoraria.model.js';
import Docente from '../models/docente.model.js';
import Asignatura from '../models/asignatura.model.js';
import Curso from '../models/curso.model.js';
import Aula from '../models/aula.model.js';
import Usuario from '../models/usuario.model.js';
import PeriodoAcademico from '../models/periodoAcademico.model.js';
import Jornada from '../models/jornada.model.js';
import { sequelize } from '../config/database.js';
import { nombreCurso } from '../utils/curso.js';

class HorarioService {

 
  async generar(periodoId, jornadaId, cursoId = null, escenario = null) {
    console.log('🧬 Generando horario...');

    const resultado = await generarHorario({
      periodoId,
      jornadaId,
      cursoId,
      escenario, 
      tamañoPoblacion: 100,
      generaciones: 500,
      tasaCruce: 0.8,
      tasaMutacion: 0.05,
      fitnessMinimo: 95,
    });
  if (!resultado.completo) {
    console.warn(`⚠️ ATENCIÓN: Faltan ${resultado.clasesFaltantes} clases por asignar`);
  }

    return resultado;
  }


  async validar(periodoId, cursoId, clases, escenario = null) {
    const r = await validarHorario({ periodoId, cursoId, clases, escenario });
    const { clases: _omitidas, ...resumen } = r;   // al navegador solo le interesa el resultado
    return resumen;
  }


  async guardar(periodoId, jornadaId, nombre, clases, cursoId = null, escenario = null, usuarioId = null) {
    // Si el navegador no envía el curso, se obtiene de la primera clase
    if (!cursoId && clases.length) {
      const carga = await CargaHoraria.findByPk(clases[0].cargaHorariaId);
      cursoId = carga?.curso_id;
    }

    const validacion = await validarHorario({ periodoId, cursoId, clases, escenario });
    if (!validacion.valido) {
      const error = new Error(`No se puede guardar: el horario tiene ${validacion.conflictos} cruce(s) o error(es).`);
      error.status = 409;
      error.detalle = { cruces: validacion.cruces, errores: validacion.errores };
      throw error;
    }

    const nombreEscenario = validacion.escenario?.nombre || 'General';

    const transaccion = await sequelize.transaction();
    try {
      
      const previos = await DetalleHorario.findAll({
        attributes: ['horario_id'],
        include: [
          { model: CargaHoraria, as: 'carga_horaria', attributes: [], where: { curso_id: cursoId } },
          { model: Horario, as: 'horario', attributes: [], where: { periodo_id: periodoId, escenario: nombreEscenario } },
        ],
        transaction: transaccion,
      });
      const version = new Set(previos.map((p) => p.horario_id)).size + 1;

      const horario = await Horario.create({
        periodo_id: periodoId,
        jornada_id: jornadaId,
        nombre,
        escenario: nombreEscenario, 
        version,                    
        usuario_id: usuarioId,      
        generado_automaticamente: true,
        estado: true,
      }, { transaction: transaccion });


      const detalles = validacion.clases.map(c => ({
        horario_id: horario.id,
        carga_horaria_id: c.cargaHorariaId,
        aula_id: c.aulaId,
        dia_semana: c.dia,
        hora_inicio: c.horaInicio,
        hora_fin: c.horaFin,
      }));

      await DetalleHorario.bulkCreate(detalles, { transaction: transaccion });
      await transaccion.commit();

      return { id: horario.id, nombre: horario.nombre, totalClases: detalles.length, escenario: nombreEscenario, version };
    } catch (error) {
      await transaccion.rollback();
      throw error;
    }
  }


  async getAll() {
    return await Horario.findAll({
      where: { estado: true },
      include: [
        { model: PeriodoAcademico, as: 'periodo', attributes: ['id', 'nombre'] },
        { model: Jornada, as: 'jornada', attributes: ['id', 'nombre'] },
        { model: Usuario, as: 'autor', attributes: ['id', 'usuario'] }, 
      ],
      order: [['id', 'DESC']],
    });
  }


  async getById(id) {
    const horario = await Horario.findByPk(id, {
      include: [
               { model: PeriodoAcademico, as: 'periodo', attributes: ['id', 'nombre'] },
        { model: Jornada, as: 'jornada', attributes: ['id', 'nombre', 'hora_inicio', 'hora_fin'] },
         {
          model: DetalleHorario,
          as: 'detalles',
          include: [
            {
              model: CargaHoraria,
              as: 'carga_horaria',
              include: [
                { model: Docente, as: 'docente', attributes: ['id', 'nombres', 'apellidos'] },
                { model: Asignatura, as: 'asignatura', attributes: ['id', 'nombre', 'codigo'] },
                { model: Curso, as: 'curso', attributes: ['id', 'nivel', 'grado', 'paralelo'] },
              ],
            },
            {
              model: Aula,
              as: 'aula',
              attributes: ['id', 'nombre', 'tipo'],
            },
          ],
        },
      ],
    });

    if (!horario) {
      throw new Error('Horario no encontrado');
    }

    return horario;
  }


  async getMisClases(usuarioId) {
    const usuario = await Usuario.findByPk(usuarioId, {
      include: [{ model: Docente, as: 'docente', attributes: ['id', 'nombres', 'apellidos', 'especialidad'] }],
    });

    if (!usuario || !usuario.docente) {
      throw new Error('Este usuario no está vinculado a ningún docente');
    }

    return this.getClasesDocente(usuario.docente);
  }


  async getClasesDocente(docenteOId, periodoId = null) {
    const docente = typeof docenteOId === 'object'
      ? docenteOId
      : await Docente.findByPk(docenteOId, { attributes: ['id', 'nombres', 'apellidos', 'especialidad'] });

    if (!docente) {
      throw new Error('Docente no encontrado');
    }

    
    const periodo = periodoId
      ? await PeriodoAcademico.findByPk(periodoId)
      : await PeriodoAcademico.findOne({ where: { estado: true }, order: [['fecha_inicio', 'DESC']] });
    const filtroPeriodo = periodo ? { periodo_id: periodo.id } : {};

    const cargas = await CargaHoraria.findAll({
      where: { docente_id: docente.id, estado: true, ...filtroPeriodo },
      include: [
        { model: Asignatura, as: 'asignatura', attributes: ['id', 'nombre', 'codigo'] },
        { model: Curso, as: 'curso', attributes: ['id', 'nivel', 'grado', 'paralelo'] },
      ],
      order: [['id', 'ASC']],
    });

    const cargaPorId = new Map(cargas.map(c => [c.id, c]));
    let clases = [];

    if (cargas.length > 0) {
      const detalles = await DetalleHorario.findAll({
        where: { carga_horaria_id: [...cargaPorId.keys()] },
        include: [
          { model: Horario, as: 'horario', where: { estado: true, publicado: true, ...filtroPeriodo }, attributes: ['id', 'nombre'] },
          { model: Aula, as: 'aula', attributes: ['id', 'nombre'] },
        ],
        order: [['horario_id', 'DESC']],
      });


      const horarioVigentePorCurso = new Map();
      for (const d of detalles) {
        const cursoId = cargaPorId.get(d.carga_horaria_id).curso_id;
        if (!horarioVigentePorCurso.has(cursoId)) {
          horarioVigentePorCurso.set(cursoId, d.horario_id);
        }
      }

      const ordenDias = { LUNES: 1, MARTES: 2, MIERCOLES: 3, JUEVES: 4, VIERNES: 5, SABADO: 6 };

      clases = detalles
        .filter(d => horarioVigentePorCurso.get(cargaPorId.get(d.carga_horaria_id).curso_id) === d.horario_id)
        .map(d => {
          const carga = cargaPorId.get(d.carga_horaria_id);
          return {
            id: d.id,
            dia: d.dia_semana,
            hora_inicio: String(d.hora_inicio).slice(0, 5),
            hora_fin: String(d.hora_fin).slice(0, 5),
            asignatura: carga.asignatura?.nombre || '',
            curso: nombreCurso(carga.curso), 
            nivel: carga.curso?.nivel || '',
            aula: d.aula?.nombre || '',
            horario: d.horario?.nombre || '',
          };
        })
        .sort((a, b) => (ordenDias[a.dia] - ordenDias[b.dia]) || a.hora_inicio.localeCompare(b.hora_inicio));
    }

    // 5. Respuesta
    return {
      periodo: periodo ? { id: periodo.id, nombre: periodo.nombre } : null, 
      docente: {
        id: docente.id,
        nombres: docente.nombres,
        apellidos: docente.apellidos,
        especialidad: docente.especialidad,
      },
      cargas: cargas.map(c => ({
        id: c.id,
        asignatura: c.asignatura?.nombre || '',
        codigo: c.asignatura?.codigo || '',
        curso: nombreCurso(c.curso), 
        nivel: c.curso?.nivel || '',
        horas_semanales: c.horas_semanales,
      })),
      totalHoras: cargas.reduce((suma, c) => suma + Number(c.horas_semanales || 0), 0),
      clases,
    };
  }

  
  async cambiarPublicacion(id, publicado) {
    const horario = await Horario.findByPk(id);
    if (!horario || !horario.estado) {
      throw new Error('Horario no encontrado');
    }

    const transaccion = await sequelize.transaction();
    try {
      let retirados = [];

      if (publicado) {
        const detalles = await DetalleHorario.findAll({
          where: { horario_id: id },
          include: [{ model: CargaHoraria, as: 'carga_horaria', attributes: ['curso_id'] }],
          transaction: transaccion,
        });
        const cursoIds = [...new Set(detalles.map(d => d.carga_horaria?.curso_id).filter(Boolean))];

        if (cursoIds.length) {
          const otros = await DetalleHorario.findAll({
            attributes: ['horario_id'],
            include: [
              { model: CargaHoraria, as: 'carga_horaria', attributes: [], where: { curso_id: cursoIds } },
              { model: Horario, as: 'horario', attributes: ['id', 'nombre'], where: { estado: true, publicado: true } },
            ],
            transaction: transaccion,
          });
          const idsOtros = [...new Set(otros.map(o => o.horario_id))].filter(x => x !== id);

          if (idsOtros.length) {
            await Horario.update(
              { publicado: false },
              { where: { id: idsOtros }, transaction: transaccion }
            );
            retirados = [...new Map(otros.filter(o => idsOtros.includes(o.horario_id))
              .map(o => [o.horario_id, o.horario?.nombre])).values()];
          }
        }
      }

      await horario.update(
        publicado ? { publicado: true, fecha_publicacion: new Date() } : { publicado: false },
        { transaction: transaccion }
      );

      await transaccion.commit();
      return { id: horario.id, nombre: horario.nombre, publicado, retirados };
    } catch (error) {
      await transaccion.rollback();
      throw error;
    }
  }

  
  async delete(id) {
    const horario = await Horario.findByPk(id);
    if (!horario) {
      throw new Error('Horario no encontrado');
    }
    const estabaPublicado = !!horario.publicado;
    await horario.update({ estado: false, publicado: false });
    return {
      message: 'Horario eliminado correctamente',
      nombre: horario.nombre,      
      estabaPublicado,
    };
  }
}

export default HorarioService;