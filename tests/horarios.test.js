import { test, describe, mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.TOKEN_KEY = process.env.TOKEN_KEY || 'clave-solo-para-pruebas';

const { sequelize } = await import('../config/database.js');
const { default: Horario } = await import('../models/horario.model.js');
const { default: DetalleHorario } = await import('../models/detalleHorario.model.js');
const { default: CargaHoraria } = await import('../models/cargaHoraria.model.js');
const { default: Curso } = await import('../models/curso.model.js');
const { default: BloqueHorario } = await import('../models/bloqueHorario.model.js');
const { default: Aula } = await import('../models/aula.model.js');
const { default: Disponibilidad } = await import('../models/disponibilidad.model.js');
const { default: PeriodoAcademico } = await import('../models/periodoAcademico.model.js');
const { default: Usuario } = await import('../models/usuario.model.js');
const { default: HorarioService } = await import('../services/horario.service.js');
const { default: HistorialService } = await import('../services/historial.service.js');
const { guardar: guardarHttp } = await import('../controller/horario.controller.js');
const { validarClases } = await import('../algorithms/genetic/validador.js');
const { aplicarEscenario, elegirHorariosVigentes, MAX_HORAS_REEMPLAZO } = await import('../algorithms/genetic/data-loader.js');

const horarios = new HorarioService();
const DIAS = ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES'];
const respuesta = () => ({ statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } });

// Jornada de la escuela: 6 bloques de clase y el receso de 10:00 a 10:30
const BLOQUES = [['07:30', '08:10'], ['08:10', '08:50'], ['08:50', '09:30'], ['09:30', '10:00'], ['10:30', '11:15'], ['11:15', '12:00']]
  .map(([inicio, fin]) => ({ inicio, fin }));
const CURSO = { id: 2, grado: '3ro', paralelo: 'A', tipo_educacion: 'ESCUELA', aula_id: 5 };

// 6 cargas de 5 h: la carga i ocupa el bloque i todos los días (horario completo de 30 h, sin cruces)
const CARGAS = [0, 1, 2, 3, 4, 5].map((i) => ({
  id: i + 1, docente_id: 10 + i, asignatura_id: 20 + i, curso_id: CURSO.id, horas_semanales: 5, curso: CURSO,
  docente: { nombres: `Docente${i}`, apellidos: 'Prueba', estado: true }, asignatura: { nombre: `Asignatura${i}`, estado: true },
}));
const horarioBase = () => CARGAS.flatMap((c, i) => DIAS.map((dia) => ({
  cargaHorariaId: c.id, dia, horaInicio: BLOQUES[i].inicio, horaFin: BLOQUES[i].fin,
})));
const datos = (extra = {}) => ({ cargas: CARGAS, bloques: BLOQUES, seccion: 'ESCUELA', clasesOcupadas: [], maxHorasDia: {}, escenario: { nombre: 'General' }, ...extra });

// Datos que lee cargarDatos para el curso de la escuela (sin otros horarios guardados)
function simularCargaDeDatos({ horariosGuardados = [], detallesGuardados = [] } = {}) {
  mock.method(CargaHoraria, 'findAll', async () => CARGAS);
  mock.method(Curso, 'findByPk', async () => CURSO);
  mock.method(BloqueHorario, 'findAll', async () => BLOQUES.map((b) => ({ hora_inicio: `${b.inicio}:00`, hora_fin: `${b.fin}:00` })));
  mock.method(Aula, 'findAll', async () => []);
  mock.method(Disponibilidad, 'findAll', async () => []);
  mock.method(Horario, 'findAll', async () => horariosGuardados);
  mock.method(DetalleHorario, 'findAll', async () => detallesGuardados);
}
const transaccionSimulada = () => mock.method(sequelize, 'transaction', async () => ({ commit: async () => {}, rollback: async () => {} }));

afterEach(() => mock.restoreAll());

describe('Ajuste manual con alertas de cruces (HU-12)', () => {
  test('un horario completo sin cruces es válido', () => {
    const r = validarClases(horarioBase(), datos());
    assert.equal(r.valido, true);
    assert.equal(r.conflictos, 0);
    assert.equal(r.clases.length, 30);
  });

  test('criterio 1: marca el cruce de un docente con otro curso de la sección e indica con cuál choca', () => {
    const ocupada = { docenteId: 10, dia: 'LUNES', horaInicio: '07:30', horaFin: '08:10', curso: '4.° A EGB', horario: 'Horario 4.° A EGB', cruceBlando: false };
    const r = validarClases(horarioBase(), datos({ clasesOcupadas: [ocupada] }));
    assert.equal(r.valido, false);
    const cruce = r.cruces.find((c) => c.tipo === 'RH-01');
    assert.equal(cruce.otroCurso, '4.° A EGB');
    assert.match(cruce.mensaje, /Docente0 Prueba ya tiene clase a esa hora en 4.° A EGB/);
  });

  test('criterio 2: la superposición con la otra sección se permite con un aviso', () => {
    const ocupada = { docenteId: 10, dia: 'LUNES', horaInicio: '07:30', horaFin: '08:15', curso: '8.° A EGB', horario: 'Horario 8.° A EGB', cruceBlando: true };
    const r = validarClases(horarioBase(), datos({ clasesOcupadas: [ocupada] }));
    assert.equal(r.valido, true);
    assert.ok(r.avisos.rb03.length >= 1);
  });

  test('criterio 3: no admite clases en el receso ni fuera de lunes a viernes', () => {
    const enReceso = horarioBase(); enReceso[0] = { ...enReceso[0], horaInicio: '10:00', horaFin: '10:30' };
    assert.match(validarClases(enReceso, datos()).errores.join(' '), /fuera de los bloques de la jornada/);
    const sabado = horarioBase(); sabado[0] = { ...sabado[0], dia: 'SABADO' };
    assert.equal(validarClases(sabado, datos()).valido, false);
  });

  test('criterio 3: un intercambio de dos clases conserva las horas del curso', () => {
    const clases = horarioBase();
    const a = clases.findIndex((c) => c.cargaHorariaId === 1 && c.dia === 'LUNES');
    const b = clases.findIndex((c) => c.cargaHorariaId === 2 && c.dia === 'LUNES');
    [clases[a].horaInicio, clases[b].horaInicio] = [clases[b].horaInicio, clases[a].horaInicio];
    [clases[a].horaFin, clases[b].horaFin] = [clases[b].horaFin, clases[a].horaFin];
    const r = validarClases(clases, datos());
    assert.equal(r.valido, true);
    assert.equal(r.clases.filter((c) => c.cargaHorariaId === 1).length, 5);
  });

  test('criterio 3: rechaza dos clases del curso en el mismo período y una asignatura con horas de menos', () => {
    const clases = horarioBase();
    const i = clases.findIndex((c) => c.cargaHorariaId === 2 && c.dia === 'MARTES');
    clases[i] = { ...clases[i], horaInicio: BLOQUES[0].inicio, horaFin: BLOQUES[0].fin }; // queda sobre la carga 1
    const r = validarClases(clases, datos());
    assert.ok(r.cruces.some((c) => c.tipo === 'RH-02'));
    const incompleto = validarClases(horarioBase().slice(1), datos());
    assert.match(incompleto.errores.join(' '), /Asignatura0 debe tener 5 horas y tiene 4/);
  });

  test('no acepta clases de otro curso enviadas desde el navegador', () => {
    const r = validarClases([...horarioBase(), { cargaHorariaId: 99, dia: 'LUNES', horaInicio: '07:30', horaFin: '08:10' }], datos());
    assert.match(r.errores.join(' '), /no pertenece a las cargas de este curso/);
  });

  test('criterio 1: el servidor no guarda un horario con cruces (409), aunque se llame a la API directamente', async () => {
    simularCargaDeDatos();
    const crear = mock.method(Horario, 'create', async () => ({ id: 1 }));
    const clases = horarioBase().slice(1); // falta una hora
    await assert.rejects(horarios.guardar(1, 1, 'Horario 3.° A EGB', clases, 2, null, 7), (e) => e.status === 409 && /No se puede guardar/.test(e.message));
    assert.equal(crear.mock.callCount(), 0);
  });

  test('criterio 4: al guardar registra quién lo guardó y cuántos ajustes manuales tuvo', async () => {
    mock.method(HorarioService.prototype, 'guardar', async () => ({ id: 60, nombre: 'Horario 3.° A EGB', totalClases: 30, escenario: 'General', version: 2 }));
    const registrar = mock.method(HistorialService.prototype, 'registrar', async () => {});
    const res = respuesta();
    await guardarHttp({ body: { periodoId: 1, jornadaId: 1, nombre: 'Horario 3.° A EGB', clases: horarioBase(), cursoId: 2, ajustesManuales: 3 }, user: { id: 7 } }, res);
    assert.equal(res.statusCode, 201);
    const registro = registrar.mock.calls[0].arguments[0];
    assert.equal(registro.usuarioId, 7);
    assert.match(registro.descripcion, /Guardó el Horario 3.° A EGB \(v2\) como borrador \(30 clases, 3 ajustes manuales\)/);
  });

  test('criterio 4: el siguiente curso se genera tomando en cuenta el horario guardado', async () => {
    const guardado = { id: 60, nombre: 'Horario 4.° A EGB', escenario: 'General', publicado: false };
    const otroCurso = { id: 3, grado: '4to', paralelo: 'A', tipo_educacion: 'ESCUELA' };
    simularCargaDeDatos({
      horariosGuardados: [guardado],
      detallesGuardados: [{ horario_id: 60, dia_semana: 'LUNES', hora_inicio: '07:30:00', hora_fin: '08:10:00', carga_horaria: { curso_id: 3, docente_id: 10, curso: otroCurso } }],
    });
    const { cargarDatos } = await import('../algorithms/genetic/data-loader.js');
    const r = await cargarDatos(1, 1, 2);
    assert.deepEqual(r.clasesOcupadas.map((o) => [o.docenteId, o.dia, o.horaInicio, o.curso]), [[10, 'LUNES', '07:30', '4.° A EGB']]);
  });
});

describe('Publicación del horario (HU-13)', () => {
  test('criterio 1: al publicar queda «Publicado» y se retira la versión publicada anterior del mismo curso', async () => {
    const horario = { id: 61, nombre: 'Horario 3.° A EGB', estado: true, update: async function (c) { Object.assign(this, c); } };
    mock.method(Horario, 'findByPk', async () => horario);
    transaccionSimulada();
    let llamada = 0;
    mock.method(DetalleHorario, 'findAll', async () => (++llamada === 1
      ? [{ carga_horaria: { curso_id: 2 } }]
      : [{ horario_id: 61, horario: { nombre: 'Horario 3.° A EGB' } }, { horario_id: 58, horario: { nombre: 'Horario 3.° A EGB (anterior)' } }]));
    const retirar = mock.method(Horario, 'update', async () => [1]);
    const r = await horarios.cambiarPublicacion(61, true);
    assert.equal(horario.publicado, true);
    assert.ok(horario.fecha_publicacion instanceof Date);
    assert.deepEqual(retirar.mock.calls[0].arguments[1].where, { id: [58] });
    assert.deepEqual(r.retirados, ['Horario 3.° A EGB (anterior)']);
  });

  test('criterio 2: al retirarlo vuelve a borrador', async () => {
    const horario = { id: 61, nombre: 'Horario 3.° A EGB', estado: true, publicado: true, update: async function (c) { Object.assign(this, c); } };
    mock.method(Horario, 'findByPk', async () => horario);
    transaccionSimulada();
    await horarios.cambiarPublicacion(61, false);
    assert.equal(horario.publicado, false);
  });

  test('no publica un horario eliminado', async () => {
    mock.method(Horario, 'findByPk', async () => ({ id: 61, estado: false }));
    await assert.rejects(horarios.cambiarPublicacion(61, true), /Horario no encontrado/);
  });
});

describe('Versiones y escenarios del horario (HU-14)', () => {
  test('criterio 1: muestra cómo quedan las horas: las 2 h de Chino pasan a Inglés (3 h → 5 h)', () => {
    const lista = [
      { asignatura_id: 7, horas_semanales: 2, asignatura: { nombre: 'Chino' } },
      { asignatura_id: 8, horas_semanales: 3, asignatura: { nombre: 'Inglés' }, docente: { nombres: 'Ana', apellidos: 'Pérez' } },
    ];
    const r = aplicarEscenario(lista, { quitarAsignaturaId: 7, reemplazoAsignaturaId: 8 });
    assert.equal(r.escenario.nombre, 'Sin Chino');
    assert.deepEqual([r.escenario.reemplazo.horasAntes, r.escenario.reemplazo.horasDespues], [3, 5]);
    assert.equal(r.cargas.length, 1);
    assert.deepEqual(r.maxHorasDia, { 8: MAX_HORAS_REEMPLAZO });
  });

  test('criterio 1: no genera sin reemplazo, con la misma asignatura o con una que no es del curso', () => {
    const lista = [{ asignatura_id: 7, horas_semanales: 2, asignatura: { nombre: 'Chino' } }, { asignatura_id: 8, horas_semanales: 3 }];
    assert.throws(() => aplicarEscenario(lista, { quitarAsignaturaId: 7 }), /Elige la materia de reemplazo/);
    assert.throws(() => aplicarEscenario(lista, { quitarAsignaturaId: 7, reemplazoAsignaturaId: 7 }), /debe ser distinta/);
    assert.throws(() => aplicarEscenario(lista, { quitarAsignaturaId: 7, reemplazoAsignaturaId: 9 }), /no tiene la materia de reemplazo/);
  });

  test('criterio 2: cada escenario numera sus versiones por curso y guarda el autor', async () => {
    simularCargaDeDatos();
    transaccionSimulada();
    // versiones anteriores del mismo curso y escenario: horarios 40 y 52 → la nueva es la v3
    mock.method(DetalleHorario, 'findAll', async () => [{ horario_id: 40 }, { horario_id: 40 }, { horario_id: 52 }]);
    const crear = mock.method(Horario, 'create', async (d) => ({ id: 62, ...d }));
    mock.method(DetalleHorario, 'bulkCreate', async () => []);
    const r = await horarios.guardar(1, 1, 'Horario 3.° A EGB', horarioBase(), 2, null, 7);
    assert.equal(r.version, 3);
    const datosHorario = crear.mock.calls[0].arguments[0];
    assert.equal(datosHorario.escenario, 'General');
    assert.equal(datosHorario.usuario_id, 7);
  });

  test('criterio 2: la lista de horarios incluye fecha, autor, escenario, versión y estado', async () => {
    const buscar = mock.method(Horario, 'findAll', async () => []);
    await horarios.getAll();
    const include = buscar.mock.calls[0].arguments[0].include;
    assert.ok(include.some((i) => i.as === 'autor' && i.model === Usuario));
    assert.ok(Horario.getAttributes().created_at || Horario.options.timestamps);
    assert.ok(['escenario', 'version', 'publicado'].every((c) => Horario.getAttributes()[c]));
  });

  test('criterio 3: de cada curso cuenta solo una versión: primero la del mismo escenario y la publicada', () => {
    const lista = [
      { id: 1, escenario: 'General', publicado: true },
      { id: 2, escenario: 'General', publicado: false },
      { id: 3, escenario: 'Sin Chino', publicado: false },
    ];
    const detalles = lista.map((h) => ({ horario_id: h.id, carga_horaria: { curso_id: 2 } }));
    assert.equal(elegirHorariosVigentes(lista, detalles, 'General').get(2), 1);
    assert.equal(elegirHorariosVigentes(lista, detalles, 'Sin Chino').get(2), 3);
  });
});

describe('Visualización del horario y «Mi horario» (HU-11, HU-15)', () => {
  test('HU-11 criterio 2: un docente de dos secciones ve juntas sus clases, ordenadas y con sus horas reales', async () => {
    mock.method(PeriodoAcademico, 'findOne', async () => ({ id: 1, nombre: '2026-2027' }));
    mock.method(CargaHoraria, 'findAll', async () => [
      { id: 1, curso_id: 9, horas_semanales: 4, asignatura: { nombre: 'Inglés' }, curso: { grado: '8vo', paralelo: 'A' } },
      { id: 2, curso_id: 2, horas_semanales: 3, asignatura: { nombre: 'Inglés' }, curso: { grado: '3ro', paralelo: 'A' } },
    ]);
    const detalles = mock.method(DetalleHorario, 'findAll', async () => [
      { id: 1, carga_horaria_id: 1, horario_id: 70, dia_semana: 'MARTES', hora_inicio: '12:20:00', hora_fin: '13:05:00', aula: { nombre: '8vo A' }, horario: { nombre: 'Horario 8.° A EGB' } },
      { id: 2, carga_horaria_id: 2, horario_id: 61, dia_semana: 'LUNES', hora_inicio: '08:10:00', hora_fin: '08:50:00', aula: { nombre: '3ro A' }, horario: { nombre: 'Horario 3.° A EGB' } },
    ]);
    const r = await horarios.getClasesDocente({ id: 10, nombres: 'Ana', apellidos: 'Pérez' });
    assert.deepEqual(r.clases.map((c) => [c.dia, c.hora_inicio, c.hora_fin, c.curso]),
      [['LUNES', '08:10', '08:50', '3.° A EGB'], ['MARTES', '12:20', '13:05', '8.° A EGB']]);
    assert.equal(r.totalHoras, 7);
    // HU-13 / RN-10: solo cuentan los horarios publicados
    const horarioIncluido = detalles.mock.calls[0].arguments[0].include.find((i) => i.as === 'horario');
    assert.equal(horarioIncluido.where.publicado, true);
  });

  test('HU-15: «Mi horario» exige que el usuario esté vinculado a un docente', async () => {
    mock.method(Usuario, 'findByPk', async () => ({ id: 3, docente: null }));
    await assert.rejects(horarios.getMisClases(3), /no está vinculado a ningún docente/);
  });
});