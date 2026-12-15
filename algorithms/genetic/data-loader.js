// algorithms/genetic/data-loader.js
import CargaHoraria from '../../models/cargaHoraria.model.js';
import Aula from '../../models/aula.model.js';
import Disponibilidad from '../../models/disponibilidad.model.js';
import BloqueHorario from '../../models/bloqueHorario.model.js';
import Curso from '../../models/curso.model.js';
import Horario from '../../models/horario.model.js';
import DetalleHorario from '../../models/detalleHorario.model.js';

//  la escuela (Inicial a 7mo) y el colegio (8vo a 3ro BGU) son secciones distintas
export function seccionDe(tipoEducacion) {
  return tipoEducacion === 'ESCUELA' ? 'ESCUELA' : 'COLEGIO';
}

//  de cada curso solo cuenta UN horario vigente (el publicado o, si no hay, el más reciente).
// Así las versiones viejas o de prueba no bloquean dos veces a los mismos docentes.
export function elegirHorariosVigentes(horarios, detalles, escenario = 'General') {
  const horarioPorId = new Map(horarios.map(h => [h.id, h]));
  const horariosPorCurso = new Map(); // cursoId -> Set(horarioId)

  for (const d of detalles) {
    const cursoId = d.carga_horaria?.curso_id;
    if (!cursoId || !horarioPorId.has(d.horario_id)) continue;
    if (!horariosPorCurso.has(cursoId)) horariosPorCurso.set(cursoId, new Set());
    horariosPorCurso.get(cursoId).add(d.horario_id);
  }

  const vigentePorCurso = new Map(); // cursoId -> horarioId
  for (const [cursoId, ids] of horariosPorCurso) {
    const candidatos = [...ids].map(id => horarioPorId.get(id));
    const mismo = (h) => Number((h.escenario || 'General') === escenario);
    candidatos.sort((a, b) => (mismo(b) - mismo(a))
      || (Number(!!b.publicado) - Number(!!a.publicado)) || (b.id - a.id));
    vigentePorCurso.set(cursoId, candidatos[0].id);
  }
  return vigentePorCurso;
}

// escenario "Sin <materia>". Quita una materia del curso y suma sus horas a la materia
//    de reemplazo (solo en memoria: las cargas horarias de la base NO se modifican).
//    La materia de reemplazo puede tener hasta 3 horas el mismo día (RB-02 ampliada).
export const MAX_HORAS_REEMPLAZO = 3;

export function aplicarEscenario(cargas, opciones = null) {
  if (!opciones?.quitarAsignaturaId) {
    return { cargas, escenario: { nombre: 'General' }, maxHorasDia: {} };
  }
  const quitarId = Number(opciones.quitarAsignaturaId);
  const reemplazoId = Number(opciones.reemplazoAsignaturaId);
  if (!reemplazoId) throw new Error('Elige la materia de reemplazo');
  if (quitarId === reemplazoId) throw new Error('La materia de reemplazo debe ser distinta de la que se quita');

  const quitada = cargas.filter((c) => Number(c.asignatura_id) === quitarId);
  const reemplazo = cargas.find((c) => Number(c.asignatura_id) === reemplazoId);
  if (quitada.length === 0) throw new Error('Este curso no tiene la materia que se quiere quitar');
  if (!reemplazo) throw new Error('Este curso no tiene la materia de reemplazo');

  const horasQuitadas = quitada.reduce((s, c) => s + Number(c.horas_semanales || 0), 0);
  const horasAntes = Number(reemplazo.horas_semanales || 0);
  const horasDespues = horasAntes + horasQuitadas;
  if (typeof reemplazo.setDataValue === 'function') reemplazo.setDataValue('horas_semanales', horasDespues);
  else reemplazo.horas_semanales = horasDespues;

  const nombreQuitada = quitada[0].asignatura?.nombre || 'materia';
  return {
    cargas: cargas.filter((c) => Number(c.asignatura_id) !== quitarId),
    escenario: {
      nombre: `Sin ${nombreQuitada}`.slice(0, 50),
      quitar: { id: quitarId, nombre: nombreQuitada, horas: horasQuitadas },
      reemplazo: { id: reemplazoId, nombre: reemplazo.asignatura?.nombre || '', horasAntes, horasDespues,
        docente: reemplazo.docente ? `${reemplazo.docente.nombres} ${reemplazo.docente.apellidos}` : '' },
    },
    maxHorasDia: { [reemplazoId]: MAX_HORAS_REEMPLAZO },
  };
}

export async function cargarDatos(periodoId = 1, jornadaId = 1, cursoId = null, opcionesEscenario = null) {
  
  // 1. Cargar cargas horarias (Si hay cursoId, filtramos solo ese curso)
  const whereCarga = { periodo_id: periodoId, estado: true };
  if (cursoId) {
    whereCarga.curso_id = cursoId;
  }

  const cargasBase = await CargaHoraria.findAll({
    where: whereCarga,
    include: [
      { association: 'docente' },
      ({ association: 'asignatura', where: { estado: true } }),
      { association: 'curso' },
    ],
  });

  if (cargasBase.length === 0) {
    throw new Error('No hay cargas horarias registradas para este curso o período');
  }

  //  un docente desactivado no recibe clases; sus cargas deben pasar a otro docente
  const conDocenteInactivo = cargasBase.filter((c) => c.docente && c.docente.estado === false);
  if (conDocenteInactivo.length > 0) {
    const detalle = [...new Set(conDocenteInactivo.map(
      (c) => `${c.asignatura?.nombre || 'asignatura'} (${c.docente.nombres} ${c.docente.apellidos})`))].join(', ');
    throw new Error(`Hay cargas horarias asignadas a docentes desactivados: ${detalle}. Asígnalas a otro docente antes de generar.`);
  }

  //  aplicar el escenario (General o "Sin <materia>")
  const { cargas, escenario: datosEscenario, maxHorasDia } = aplicarEscenario(cargasBase, opcionesEscenario);
  const escenario = datosEscenario.nombre;

  // 2. Determinar el tipo de educación del curso
  let tipoEducacion = 'BASICA';
  if (cursoId) {
    const curso = await Curso.findByPk(cursoId);
    tipoEducacion = curso?.tipo_educacion || 'BASICA';
  } else {
    tipoEducacion = cargas[0].curso?.tipo_educacion || 'BASICA';
  }

  // 3. Cargar los bloques horarios reales de la base de datos
  const bloquesDB = await BloqueHorario.findAll({
    where: { 
      tipo_educacion: tipoEducacion,
      tipo: 'CLASE',
      estado: true,
    },
    order: [['orden', 'ASC']],
  });

  const bloques = bloquesDB.map(b => ({
    inicio: b.hora_inicio.substring(0, 5),
    fin: b.hora_fin.substring(0, 5),
  }));

  // 4. Cargar aulas
  const aulas = await Aula.findAll({ where: { estado: true } });

  // 5. Cargar disponibilidades docentes
  const disponibilidadesRaw = await Disponibilidad.findAll({
    where: { disponible: true },
  });

  const disponibilidades = disponibilidadesRaw.map(d => ({
    docenteId: d.docente_id,
    dia: d.dia_semana,
    horaInicio: d.hora_inicio,
    horaFin: d.hora_fin,
  }));

  // =========================================================
  // 6. Cargar horarios ocupados de OTROS cursos
  //     mismo período y una sola versión por curso
  //     de cada curso se toma primero su versión del MISMO escenario;
  //       si no tiene, la que corresponda de otro escenario (así no se cruzan al publicar)
  // =========================================================
  const horariosGuardados = await Horario.findAll({
    where: { periodo_id: periodoId, estado: true }
  });

  const horarioIds = horariosGuardados.map(h => h.id);

  const clasesOcupadas = [];
  if (horarioIds.length > 0) {
    const detallesGuardados = await DetalleHorario.findAll({
      where: { horario_id: horarioIds },
      include: [{ association: 'carga_horaria', include: [{ association: 'curso' }] }] // ✅ curso para saber su sección
    });

    const nombreHorario = new Map(horariosGuardados.map(h => [h.id, h.nombre]));
    const vigentePorCurso = elegirHorariosVigentes(horariosGuardados, detallesGuardados, escenario);

    for (const d of detallesGuardados) {
      // solo el horario vigente de cada curso ocupa a sus docentes
      if (vigentePorCurso.get(d.carga_horaria.curso_id) !== d.horario_id) continue;
      // El horario anterior del mismo curso no ocupa a sus docentes: se va a reemplazar
      if (cursoId && d.carga_horaria.curso_id === Number(cursoId)) continue;
      const cursoOcupado = d.carga_horaria.curso;
      const seccionOcupada = seccionDe(cursoOcupado?.tipo_educacion);

      clasesOcupadas.push({
        docenteId: d.carga_horaria.docente_id,
        dia: d.dia_semana,
        horaInicio: d.hora_inicio.substring(0, 5),
        horaFin: d.hora_fin.substring(0, 5),
        // datos para el aviso y la prioridad
        seccion: seccionOcupada,
        curso: cursoOcupado ? `${cursoOcupado.grado} "${cursoOcupado.paralelo}"` : '',
        horario: nombreHorario.get(d.horario_id) || '',
        // Si se genera un curso del COLEGIO y esta clase es de la ESCUELA,
        // el colegio tiene prioridad: el cruce no bloquea, solo se avisa.
        cruceBlando: seccionDe(tipoEducacion) === 'COLEGIO' && seccionOcupada === 'ESCUELA',
      });
    }
  }

  console.log(`📚 Cargas: ${cargas.length} | Bloques: ${bloques.length} | Tipo: ${tipoEducacion}`);
  console.log(`🔒 Clases ya ocupadas en otros cursos: ${clasesOcupadas.length} (escenario ${escenario}, una versión por curso)`);

  return {
    cargas,
    aulas,
    disponibilidades,
    bloques,
    tipoEducacion,
    seccion: seccionDe(tipoEducacion), // 
    clasesOcupadas,
    escenario: datosEscenario, // 
    maxHorasDia,               // 
  };
}

export function obtenerDias() {
  return ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES'];
}