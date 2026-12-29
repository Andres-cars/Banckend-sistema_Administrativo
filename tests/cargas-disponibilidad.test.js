
import { test, describe, mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.TOKEN_KEY = process.env.TOKEN_KEY || 'clave-solo-para-pruebas';

const { default: CargaHoraria } = await import('../models/cargaHoraria.model.js');
const { default: Docente } = await import('../models/docente.model.js');
const { default: Asignatura } = await import('../models/asignatura.model.js');
const { default: Curso } = await import('../models/curso.model.js');
const { default: PeriodoAcademico } = await import('../models/periodoAcademico.model.js');
const { default: BloqueHorario } = await import('../models/bloqueHorario.model.js');
const { default: Aula } = await import('../models/aula.model.js');
const { default: Disponibilidad } = await import('../models/disponibilidad.model.js');
const { default: Horario } = await import('../models/horario.model.js');
const { default: CargaHorariaService, ExcesoHorasError } = await import('../services/cargaHoraria.service.js');
const { create: crearCargaHttp } = await import('../controller/cargaHoraria.controller.js');
const { MAX_HORAS_DOCENTE, DIAS_CLASE, validarHorasCarga, horasEsperadasCurso } = await import('../utils/cargas.js');
const { cargarDatos, obtenerDias } = await import('../algorithms/genetic/data-loader.js');
const { generarHorario } = await import('../algorithms/genetic/genetic-algorithm.js');

const cargas = new CargaHorariaService();


const registro = (datos) => {
  const r = { cambios: [], ...datos };
  r.update = async (c) => { r.cambios.push(c); Object.assign(r, c); return r; };
  r.toJSON = () => ({ ...r });
  return r;
};
const respuesta = () => ({ statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } });
const nueva = { docente_id: 7, asignatura_id: 3, curso_id: 1, periodo_id: 1, horas_semanales: 4 };


function simularRelaciones({ horasDocente = [], docente = {}, asignatura = {}, curso = {}, existente = null } = {}) {
  mock.method(Docente, 'findByPk', async () => ({ id: 7, nombres: 'Ana', apellidos: 'Pérez', estado: true, ...docente }));
  mock.method(Asignatura, 'findByPk', async () => ({ id: 3, nombre: 'Matemática', estado: true, ...asignatura }));
  mock.method(Curso, 'findByPk', async () => ({ id: 1, grado: '8vo', paralelo: 'A', tipo_educacion: 'BASICA', estado: true, ...curso }));
  mock.method(PeriodoAcademico, 'findByPk', async () => ({ id: 1, nombre: '2026-2027', estado: true }));
  mock.method(CargaHoraria, 'findOne', async () => existente);
  mock.method(CargaHoraria, 'findAll', async () => horasDocente.map((h, i) => ({ id: 100 + i, horas_semanales: h })));
  return mock.method(CargaHoraria, 'create', async (d) => registro({ id: 50, ...d }));
}


const COLEGIO = ['07:30', '08:15', '09:00', '09:45', '10:50', '11:35', '12:20'].map((h, i) => ({
  hora_inicio: `${h}:00`, hora_fin: `${['08:15', '09:00', '09:45', '10:30', '11:35', '12:20', '13:05'][i]}:00`, tipo_educacion: 'BASICA',
}));
const ESCUELA = [['07:30', '08:10'], ['08:10', '08:50'], ['08:50', '09:30'], ['09:30', '10:00'], ['10:30', '11:15'], ['11:15', '12:00']]
  .map(([a, b]) => ({ hora_inicio: `${a}:00`, hora_fin: `${b}:00`, tipo_educacion: 'ESCUELA' }));


const cargasDeCurso = (horas, curso = { id: 1, grado: '8vo', paralelo: 'A', tipo_educacion: 'BASICA', aula_id: 4 }) =>
  horas.map((h, i) => ({
    id: i + 1, docente_id: 10 + i, asignatura_id: 20 + i, curso_id: curso.id, horas_semanales: h,
    docente: { nombres: `Docente${i}`, apellidos: 'Prueba', estado: true },
    asignatura: { nombre: `Asignatura${i}`, estado: true },
    curso,
  }));

afterEach(() => mock.restoreAll());

describe('Cargas horarias (HU-08, RN-05)', () => {
  test('criterio 2: si el docente supera las 30 h, no guarda y pide confirmación', async () => {
    const crear = simularRelaciones({ horasDocente: [10, 10, 8] }); // 28 h
    await assert.rejects(cargas.create(nueva), (e) =>
      e instanceof ExcesoHorasError && e.requiereConfirmacion && e.detalle.total === 32 && /Ana Pérez quedaría con 32 h/.test(e.message));
    assert.equal(crear.mock.callCount(), 0);
  });

  test('criterio 2: con la confirmación del administrador guarda e informa el exceso', async () => {
    const crear = simularRelaciones({ horasDocente: [10, 10, 8] });
    const r = await cargas.create(nueva, { confirmarExceso: true });
    assert.equal(crear.mock.callCount(), 1);
    assert.equal(r.superaMaximo, true);
    assert.equal(r.totalDocente, 32);
  });

  test('hasta 30 h exactas guarda sin pedir confirmación', async () => {
    simularRelaciones({ horasDocente: [10, 10, 6] }); // 26 + 4 = 30
    const r = await cargas.create(nueva);
    assert.equal(r.totalDocente, MAX_HORAS_DOCENTE);
    assert.equal(r.superaMaximo, false);
  });

  test('la API responde 409 con el detalle para que la pantalla pida confirmación', async () => {
    simularRelaciones({ horasDocente: [30] });
    const res = respuesta();
    await crearCargaHttp({ body: { ...nueva }, user: { id: 1 } }, res);
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.requiereConfirmacion, true);
    assert.equal(res.body.detalle.total, 34);
  });

  test('al editar no cuenta dos veces la misma carga', async () => {
    simularRelaciones();
    const carga = registro({ id: 9, docente_id: 7, asignatura_id: 3, curso_id: 1, periodo_id: 1, horas_semanales: 6, estado: true });
    mock.method(CargaHoraria, 'findByPk', async () => carga);
    mock.method(CargaHoraria, 'findAll', async () => [{ id: 9, horas_semanales: 6 }, { id: 11, horas_semanales: 12 }, { id: 12, horas_semanales: 12 }]);
    const r = await cargas.update(9, { horas_semanales: 6 });
    assert.equal(r.totalDocente, 30);
    assert.equal(carga.horas_semanales, 6);
  });

  test('rechaza docentes, asignaturas o cursos desactivados', async () => {
    simularRelaciones({ docente: { estado: false } });
    await assert.rejects(cargas.create(nueva), /Ana Pérez está desactivado/);
    mock.restoreAll();
    simularRelaciones({ asignatura: { estado: false } });
    await assert.rejects(cargas.create(nueva), /asignatura Matemática está desactivada/);
    mock.restoreAll();
    simularRelaciones({ curso: { estado: false } });
    await assert.rejects(cargas.create(nueva), /curso 8.° A EGB está desactivado/);
  });

  test('rechaza una carga repetida y reactiva una que fue eliminada', async () => {
    simularRelaciones({ existente: registro({ id: 5, estado: true }) });
    await assert.rejects(cargas.create(nueva), /Ya existe una carga horaria/);
    mock.restoreAll();
    const eliminada = registro({ id: 5, estado: false, horas_semanales: 2 });
    const crear = simularRelaciones({ existente: eliminada });
    const r = await cargas.create(nueva);
    assert.equal(r.reactivada, true);
    assert.equal(eliminada.estado, true);
    assert.equal(eliminada.horas_semanales, 4);
    assert.equal(crear.mock.callCount(), 0);
  });

  test('valida que estén todos los campos y que las horas sean enteras entre 1 y 20', async () => {
    await assert.rejects(cargas.create({ ...nueva, curso_id: '' }), /Todos los campos son obligatorios/);
    assert.equal(validarHorasCarga('5'), 5);
    assert.throws(() => validarHorasCarga(0), /entre 1 y 20/);
    assert.throws(() => validarHorasCarga(21), /entre 1 y 20/);
    assert.throws(() => validarHorasCarga(2.5), /entero/);
  });

  test('criterio 1: calcula los totales por docente y por curso sin intervención manual', async () => {
    const docA = { id: 7, nombres: 'Ana', apellidos: 'Pérez', estado: true };
    const docB = { id: 8, nombres: 'Luis', apellidos: 'Mora', estado: true };
    const act = { estado: true };
    mock.method(CargaHoraria, 'findAll', async () => [
      { docente_id: 7, curso_id: 1, horas_semanales: 20, docente: docA, asignatura: act },
      { docente_id: 7, curso_id: 2, horas_semanales: 12, docente: docA, asignatura: act },
      { docente_id: 8, curso_id: 1, horas_semanales: 15, docente: docB, asignatura: act },
      { docente_id: 8, curso_id: 2, horas_semanales: 5, docente: docB, asignatura: { estado: false } }, // asignatura desactivada: no cuenta
    ]);
    mock.method(Curso, 'findAll', async () => [
      { id: 1, grado: '8vo', paralelo: 'A', tipo_educacion: 'BASICA', estado: true },
      { id: 2, grado: '3ro', paralelo: 'A', tipo_educacion: 'ESCUELA', estado: true },
    ]);
    mock.method(BloqueHorario, 'findAll', async () => [...COLEGIO, ...ESCUELA]);
    const r = await cargas.resumen(1);
    assert.deepEqual(r.docentes.map((d) => [d.docente, d.horas, d.superaMaximo]), [['Ana Pérez', 32, true], ['Luis Mora', 15, false]]);
    assert.deepEqual(r.cursos.map((c) => [c.curso, c.horas, c.esperadas, c.estado]),
      [['8.° A EGB', 35, 35, 'COMPLETO'], ['3.° A EGB', 12, 30, 'FALTAN']]);
    assert.deepEqual(r.totales, { docentesSobreMaximo: 1, cursosIncompletos: 1 });
  });
});

describe('Horas completas por curso al generar (HU-08 criterio 3, RN-06)', () => {
  const simularCurso = (horas, bloques = COLEGIO, curso) => {
    const lista = cargasDeCurso(horas, curso);
    mock.method(CargaHoraria, 'findAll', async () => lista);
    mock.method(Curso, 'findByPk', async () => lista[0].curso);
    mock.method(BloqueHorario, 'findAll', async () => bloques);
    mock.method(Aula, 'findAll', async () => []);
    mock.method(Disponibilidad, 'findAll', async () => []);
    mock.method(Horario, 'findAll', async () => []);
  };

  test('indica cuántas horas faltan si el curso no llena los 35 períodos del colegio', async () => {
    simularCurso([10, 10, 13]); // 33 h
    await assert.rejects(cargarDatos(1, 1, 1), /8.° A EGB tiene 33 h .* 35 períodos semanales \(7 por día\): faltan 2 h/);
  });

  test('indica cuántas horas sobran', async () => {
    simularCurso([20, 17]); // 37 h
    await assert.rejects(cargarDatos(1, 1, 1), /sobran 2 h/);
  });

  test('con las horas exactas de la jornada continúa con la generación', async () => {
    simularCurso([20, 15]); // 35 h
    const datos = await cargarDatos(1, 1, 1);
    assert.equal(datos.bloques.length, 7);
    assert.equal(horasEsperadasCurso(datos.bloques.length), 35);
  });
});

describe('Disponibilidad general de los docentes (HU-09, RH-05)', () => {
  test('los días de clase son solo de lunes a viernes', () => {
    assert.deepEqual(obtenerDias(), DIAS_CLASE);
    assert.deepEqual(DIAS_CLASE, ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES']);
  });

  test('el generador usa solo los bloques de clase de la sección del curso', async () => {
    const lista = cargasDeCurso([15, 15], { id: 2, grado: '3ro', paralelo: 'A', tipo_educacion: 'ESCUELA', aula_id: 5 });
    mock.method(CargaHoraria, 'findAll', async () => lista);
    mock.method(Curso, 'findByPk', async () => lista[0].curso);
    const bloques = mock.method(BloqueHorario, 'findAll', async () => ESCUELA);
    mock.method(Aula, 'findAll', async () => []);
    mock.method(Disponibilidad, 'findAll', async () => []);
    mock.method(Horario, 'findAll', async () => []);
    await cargarDatos(1, 1, 2);
    assert.deepEqual(bloques.mock.calls[0].arguments[0].where, { tipo_educacion: 'ESCUELA', tipo: 'CLASE', estado: true });
  });

  test('criterio 1: un horario generado solo asigna clases de lunes a viernes dentro de la jornada de la sección', async () => {
    const lista = cargasDeCurso([6, 6, 6, 6, 6], { id: 2, grado: '3ro', paralelo: 'A', tipo_educacion: 'ESCUELA', aula_id: 5 });
    mock.method(CargaHoraria, 'findAll', async () => lista);
    mock.method(Curso, 'findByPk', async () => lista[0].curso);
    mock.method(BloqueHorario, 'findAll', async () => ESCUELA);
    mock.method(Aula, 'findAll', async () => [{ id: 5 }]);
    mock.method(Disponibilidad, 'findAll', async () => []);
    mock.method(Horario, 'findAll', async () => []);
    mock.method(console, 'log', () => {});
    const r = await generarHorario({ periodoId: 1, cursoId: 2, tamañoPoblacion: 40, generaciones: 150 });
    const inicios = new Set(ESCUELA.map((b) => b.hora_inicio.slice(0, 5)));
    assert.equal(r.clases.length, 30);
    for (const c of r.clases) {
      assert.ok(DIAS_CLASE.includes(c.dia), `día fuera de lunes a viernes: ${c.dia}`);
      assert.ok(inicios.has(c.horaInicio), `bloque fuera de la jornada de la escuela: ${c.horaInicio}`);
      assert.ok(c.horaFin <= '12:00', `termina después de la jornada: ${c.horaFin}`);
    }
  });
});