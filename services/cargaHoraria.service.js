import CargaHoraria from '../models/cargaHoraria.model.js';
import Docente from '../models/docente.model.js';
import Asignatura from '../models/asignatura.model.js';
import Curso from '../models/curso.model.js';
import PeriodoAcademico from '../models/periodoAcademico.model.js';
import BloqueHorario from '../models/bloqueHorario.model.js';
import { nombreCurso } from '../utils/curso.js';
import {
  MAX_HORAS_DOCENTE, sumarHoras, validarHorasCarga, horasEsperadasCurso, estadoHorasCurso,
} from '../utils/cargas.js';


export class ExcesoHorasError extends Error {
  constructor(docente, horasActuales, horasCarga, maximo) {
    const total = horasActuales + horasCarga;
    super(`${docente} quedaría con ${total} h semanales (máximo ${maximo} h). ¿Guardar de todos modos?`);
    this.requiereConfirmacion = true;
    this.detalle = { docente, horasActuales, horasCarga, total, maximo };
  }
}

const nombreDocente = (d) => `${d?.nombres || ''} ${d?.apellidos || ''}`.trim();


function normalizar(data) {
  const ids = ['docente_id', 'asignatura_id', 'curso_id', 'periodo_id'].map((k) => Number(data[k]));
  if (ids.some((v) => !Number.isInteger(v) || v <= 0) || data.horas_semanales === undefined || data.horas_semanales === '') {
    throw new Error('Todos los campos son obligatorios');
  }
  const [docente_id, asignatura_id, curso_id, periodo_id] = ids;
  return { docente_id, asignatura_id, curso_id, periodo_id, horas_semanales: validarHorasCarga(data.horas_semanales) };
}

class CargaHorariaService {

  
  async getAll() {
    return await CargaHoraria.findAll({
      where: { estado: true },
      include: [
        { model: Docente, as: 'docente', attributes: ['id', 'nombres', 'apellidos', 'estado'] },
        { model: Asignatura, as: 'asignatura', attributes: ['id', 'nombre', 'codigo'] },
        { model: Curso, as: 'curso', attributes: ['id', 'nivel', 'grado', 'paralelo', 'tipo_educacion'] },
        { model: PeriodoAcademico, as: 'periodo', attributes: ['id', 'nombre'] },
      ],
      order: [['id', 'DESC']],
    });
  }

 
  async getById(id) {
    const carga = await CargaHoraria.findByPk(id, {
      include: [
        { model: Docente, as: 'docente' },
        { model: Asignatura, as: 'asignatura' },
        { model: Curso, as: 'curso' },
        { model: PeriodoAcademico, as: 'periodo' },
      ],
    });
    if (!carga) {
      throw new Error('Carga horaria no encontrada');
    }
    return carga;
  }


  async verificarRelaciones({ docente_id, asignatura_id, curso_id, periodo_id }) {
    const [docente, asignatura, curso, periodo] = await Promise.all([
      Docente.findByPk(docente_id),
      Asignatura.findByPk(asignatura_id),
      Curso.findByPk(curso_id),
      PeriodoAcademico.findByPk(periodo_id),
    ]);
    if (!docente) throw new Error('El docente no existe');
    if (docente.estado === false) throw new Error(`${nombreDocente(docente)} está desactivado; elige un docente activo`);
    if (!asignatura) throw new Error('La asignatura no existe');
    if (asignatura.estado === false) throw new Error(`La asignatura ${asignatura.nombre} está desactivada`);
    if (!curso) throw new Error('El curso no existe');
    if (curso.estado === false) throw new Error(`El curso ${nombreCurso(curso)} está desactivado`);
    if (!periodo) throw new Error('El período académico no existe');
    return { docente, asignatura, curso };
  }

  
  async horasDocente(docenteId, periodoId, excluirId = null) {
    const cargas = await CargaHoraria.findAll({
      where: { docente_id: docenteId, periodo_id: periodoId, estado: true },
      attributes: ['id', 'horas_semanales'],
    });
    return sumarHoras(cargas.filter((c) => Number(c.id) !== Number(excluirId)));
  }

  
  async verificarLimite(docente, periodoId, horasCarga, excluirId, confirmarExceso) {
    const horasActuales = await this.horasDocente(docente.id, periodoId, excluirId);
    const total = horasActuales + horasCarga;
    if (total > MAX_HORAS_DOCENTE && confirmarExceso !== true) {
      throw new ExcesoHorasError(nombreDocente(docente), horasActuales, horasCarga, MAX_HORAS_DOCENTE);
    }
    return { totalDocente: total, maximo: MAX_HORAS_DOCENTE, superaMaximo: total > MAX_HORAS_DOCENTE };
  }

  
  async create(data, { confirmarExceso = false } = {}) {
    const datos = normalizar(data);
    const { docente } = await this.verificarRelaciones(datos);
    const { docente_id, asignatura_id, curso_id, periodo_id, horas_semanales } = datos;

    
    const existente = await CargaHoraria.findOne({ where: { docente_id, asignatura_id, curso_id, periodo_id } });
    if (existente && existente.estado !== false) {
      throw new Error('Ya existe una carga horaria con este docente, asignatura y curso en el período. Edítala para cambiar sus horas.');
    }

    const limite = await this.verificarLimite(docente, periodo_id, horas_semanales, null, confirmarExceso);

    
    if (existente) {
      await existente.update({ horas_semanales, estado: true });
      return { carga: existente, reactivada: true, ...limite };
    }
    const carga = await CargaHoraria.create({ ...datos, estado: true });
    return { carga, reactivada: false, ...limite };
  }

  
  async update(id, data, { confirmarExceso = false } = {}) {
    const carga = await this.getById(id);
    const datos = normalizar({
      docente_id: data.docente_id ?? carga.docente_id,
      asignatura_id: data.asignatura_id ?? carga.asignatura_id,
      curso_id: data.curso_id ?? carga.curso_id,
      periodo_id: data.periodo_id ?? carga.periodo_id,
      horas_semanales: data.horas_semanales ?? carga.horas_semanales,
    });
    const { docente } = await this.verificarRelaciones(datos);
    const { docente_id, asignatura_id, curso_id, periodo_id, horas_semanales } = datos;

    const otra = await CargaHoraria.findOne({ where: { docente_id, asignatura_id, curso_id, periodo_id } });
    if (otra && Number(otra.id) !== Number(id) && otra.estado !== false) {
      throw new Error('Ya existe otra carga horaria con este docente, asignatura y curso en el período');
    }

    const limite = await this.verificarLimite(docente, periodo_id, horas_semanales, id, confirmarExceso);
    await carga.update(datos);
    return { carga, ...limite };
  }

  
  async delete(id) {
    const carga = await this.getById(id);
    await carga.update({ estado: false });
    return { message: 'Carga horaria desactivada correctamente' };
  }

  
  async getByDocente(docenteId) {
    return await CargaHoraria.findAll({
      where: { docente_id: docenteId, estado: true },
      include: [
        { model: Asignatura, as: 'asignatura' },
        { model: Curso, as: 'curso' },
      ],
    });
  }

  
  async getByCurso(cursoId) {
    return await CargaHoraria.findAll({
      where: { curso_id: cursoId, estado: true },
      include: [
        { model: Docente, as: 'docente' },
        { model: Asignatura, as: 'asignatura' },
      ],
    });
  }

  
  async resumen(periodoId = null) {
    
    if (!periodoId) {
      const actual = await PeriodoAcademico.findOne({ where: { estado: true }, order: [['id', 'DESC']] });
      if (!actual) throw new Error('No hay un período académico activo');
      periodoId = actual.id;
    }
    const [cargas, cursos, bloques] = await Promise.all([
      CargaHoraria.findAll({
        where: { periodo_id: periodoId, estado: true },
        include: [
          { model: Docente, as: 'docente', attributes: ['id', 'nombres', 'apellidos', 'estado'] },
          { model: Asignatura, as: 'asignatura', attributes: ['id', 'estado'] },
        ],
      }),
      Curso.findAll({ where: { estado: true } }),
      BloqueHorario.findAll({ where: { tipo: 'CLASE', estado: true }, attributes: ['tipo_educacion'] }),
    ]);

    
    const vigentes = cargas.filter((c) => c.asignatura?.estado !== false);

    
    const periodos = {};
    for (const b of bloques) periodos[b.tipo_educacion] = (periodos[b.tipo_educacion] || 0) + 1;

    const porDocente = new Map();
    for (const c of vigentes) {
      const d = porDocente.get(c.docente_id) || {
        id: c.docente_id, docente: nombreDocente(c.docente), activo: c.docente?.estado !== false, cargas: 0, horas: 0,
      };
      d.cargas += 1;
      d.horas += Number(c.horas_semanales || 0);
      porDocente.set(c.docente_id, d);
    }
    const docentes = [...porDocente.values()]
      .map((d) => ({ ...d, superaMaximo: d.horas > MAX_HORAS_DOCENTE }))
      .sort((a, b) => b.horas - a.horas || a.docente.localeCompare(b.docente, 'es'));

    const cursosResumen = cursos.map((curso) => {
      const horas = sumarHoras(vigentes.filter((c) => Number(c.curso_id) === Number(curso.id)));
      const esperadas = horasEsperadasCurso(periodos[curso.tipo_educacion]);
      return { id: curso.id, curso: nombreCurso(curso), seccion: curso.tipo_educacion, horas, esperadas, estado: estadoHorasCurso(horas, esperadas) };
    }).sort((a, b) => a.id - b.id);

    return {
      periodoId: Number(periodoId),
      maximo: MAX_HORAS_DOCENTE,
      docentes,
      cursos: cursosResumen,
      totales: {
        docentesSobreMaximo: docentes.filter((d) => d.superaMaximo).length,
        cursosIncompletos: cursosResumen.filter((c) => c.estado !== 'COMPLETO').length,
      },
    };
  }
}

export default CargaHorariaService;