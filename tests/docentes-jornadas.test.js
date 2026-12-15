// tests/docentes-jornadas.test.js — A3.2: pruebas unitarias de docentes (HU-03) y jornadas (HU-04)
// Ejecutar con: npm test  (usa el ejecutor de pruebas de Node, sin librerías extra)
// No usa la base de datos: los modelos se reemplazan con datos simulados (mock).
// Las cédulas son números de prueba que solo cumplen el dígito verificador.
import { test, describe, mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.TOKEN_KEY = process.env.TOKEN_KEY || 'clave-solo-para-pruebas';

const { sequelize } = await import('../config/database.js');
const { default: Docente } = await import('../models/docente.model.js');
const { default: Usuario } = await import('../models/usuario.model.js');
const { default: CargaHoraria } = await import('../models/cargaHoraria.model.js');
const { default: BloqueHorario } = await import('../models/bloqueHorario.model.js');
const { default: Jornada } = await import('../models/jornada.model.js');
const { default: Curso } = await import('../models/curso.model.js');
const { default: Horario } = await import('../models/horario.model.js');
const { default: DetalleHorario } = await import('../models/detalleHorario.model.js');
const { default: DocenteService } = await import('../services/docente.service.js');
const { default: JornadaService, validarBloques, resumir } = await import('../services/jornada.service.js');
const { validarIdentificacion, MENSAJE_CEDULA, MENSAJE_FORMATO } = await import('../utils/identificacion.js');
const { cargarDatos } = await import('../algorithms/genetic/data-loader.js');

const docentes = new DocenteService();
const jornadas = new JornadaService();

const CEDULA_A = '1712345675';
const CEDULA_B = '1312345679';

// Docente simulado que registra los cambios que recibe
const docenteSimulado = (datos = {}) => {
  const d = { id: 7, nombres: 'Ana', apellidos: 'Pérez', identificacion: CEDULA_A, estado: true, usuario: null, cambios: [], ...datos };
  d.update = async (c) => { d.cambios.push(c); Object.assign(d, c); return d; };
  return d;
};
const usuarioSimulado = (datos = {}) => {
  const u = { id: 3, usuario: 'aperez', estado: true, cambios: [], ...datos };
  u.update = async (c) => { u.cambios.push(c); Object.assign(u, c); return u; };
  return u;
};

// Jornadas reales registradas en la base (script gestion_academica_v1.1.sql)
const COLEGIO = [
  ['07:30', '08:15', 'CLASE'], ['08:15', '09:00', 'CLASE'], ['09:00', '09:45', 'CLASE'], ['09:45', '10:30', 'CLASE'],
  ['10:30', '10:50', 'RECREO'], ['10:50', '11:35', 'CLASE'], ['11:35', '12:20', 'CLASE'], ['12:20', '13:05', 'CLASE'],
].map(([inicio, fin, tipo]) => ({ inicio, fin, tipo }));
const ESCUELA = [
  ['07:30', '08:10', 'CLASE'], ['08:10', '08:50', 'CLASE'], ['08:50', '09:30', 'CLASE'], ['09:30', '10:00', 'CLASE'],
  ['10:00', '10:30', 'RECREO'], ['10:30', '11:15', 'CLASE'], ['11:15', '12:00', 'CLASE'],
].map(([inicio, fin, tipo]) => ({ inicio, fin, tipo }));
const GENERAL = { inicio: '07:30', fin: '13:05' };

afterEach(() => mock.restoreAll());

describe('Identificación del docente (HU-03, RN-01)', () => {
  test('acepta una cédula válida y quita espacios y guiones', () => {
    assert.equal(validarIdentificacion('171234567-5'), CEDULA_A);
  });

  test('rechaza una cédula con el dígito verificador incorrecto', () => {
    assert.throws(() => validarIdentificacion('1712345670'), { message: MENSAJE_CEDULA });
  });

  test('acepta un pasaporte y rechaza un formato inválido o vacío', () => {
    assert.equal(validarIdentificacion('pa123456'), 'PA123456');
    assert.throws(() => validarIdentificacion('AB1'), { message: MENSAJE_FORMATO });
    assert.throws(() => validarIdentificacion(''), /obligatoria/);
  });
});

describe('Gestión de docentes (HU-03)', () => {
  test('criterio 1: rechaza una identificación que ya existe', async () => {
    mock.method(Docente, 'findOne', async () => docenteSimulado());
    const crear = mock.method(Docente, 'create', async () => docenteSimulado());
    await assert.rejects(docentes.create({ nombres: 'Luis', apellidos: 'Mora', identificacion: CEDULA_A }), /Ya existe un docente con esta identificación/);
    assert.equal(crear.mock.callCount(), 0);
  });

  test('criterio 1: tampoco acepta la identificación de un docente desactivado y sugiere reactivarlo', async () => {
    mock.method(Docente, 'findOne', async () => docenteSimulado({ estado: false }));
    await assert.rejects(docentes.create({ nombres: 'Ana', apellidos: 'Pérez', identificacion: CEDULA_A }), /Reactívalo/);
  });

  test('si el nombre de usuario ya existe no crea el docente (sin registros a medias)', async () => {
    mock.method(Docente, 'findOne', async () => null);
    mock.method(Usuario, 'findOne', async () => usuarioSimulado());
    const crear = mock.method(Docente, 'create', async () => docenteSimulado());
    await assert.rejects(docentes.create({ nombres: 'Luis', apellidos: 'Mora', identificacion: CEDULA_B, usuario: 'aperez', password: 'Clave2026!' }),
      /El nombre de usuario ya existe/);
    assert.equal(crear.mock.callCount(), 0);
  });

  test('crea un docente válido con la identificación normalizada', async () => {
    mock.method(Docente, 'findOne', async () => null);
    const crear = mock.method(Docente, 'create', async (datos) => docenteSimulado(datos));
    const d = await docentes.create({ nombres: ' Luis ', apellidos: 'Mora', identificacion: '1312345679 ' });
    assert.equal(crear.mock.calls[0].arguments[0].identificacion, CEDULA_B);
    assert.equal(d.nombres, 'Luis');
  });

  test('criterio 2: busca por nombre, apellido o identificación entre los activos', async () => {
    const buscar = mock.method(Docente, 'findAll', async () => []);
    await docentes.search(' Pér ');
    const where = buscar.mock.calls[0].arguments[0].where;
    assert.equal(where.estado, true);
    const condiciones = Object.getOwnPropertySymbols(where).map((s) => where[s])[0];
    assert.deepEqual(condiciones.map((c) => Object.keys(c)[0]), ['nombres', 'apellidos', 'identificacion']);
  });

  test('criterio 3: desactiva sin alterar la identificación ni el usuario y avisa de sus cargas', async () => {
    const usuario = usuarioSimulado();
    const docente = docenteSimulado({ usuario });
    mock.method(Docente, 'findByPk', async () => docente);
    mock.method(CargaHoraria, 'count', async () => 3);
    const r = await docentes.delete(7);
    assert.equal(docente.estado, false);
    assert.equal(docente.identificacion, CEDULA_A);
    assert.equal(usuario.estado, false);
    assert.equal(usuario.usuario, 'aperez');
    assert.equal(r.cargasActivas, 3);
    assert.match(r.advertencia, /3 carga/);
  });

  test('reactiva al docente y a su usuario', async () => {
    const usuario = usuarioSimulado({ estado: false });
    const docente = docenteSimulado({ estado: false, usuario });
    mock.method(Docente, 'findByPk', async () => docente);
    mock.method(Docente, 'findOne', async () => docente);
    await docentes.reactivar(7);
    assert.equal(docente.estado, true);
    assert.equal(usuario.estado, true);
  });

  test('no permite dejar sin identificación a un docente que ya la tiene', async () => {
    mock.method(Docente, 'findByPk', async () => docenteSimulado());
    await assert.rejects(docentes.update(7, { identificacion: '' }), /obligatoria/);
  });

  test('el generador no usa cargas de docentes desactivados', async () => {
    mock.method(CargaHoraria, 'findAll', async () => [
      { asignatura: { nombre: 'Inglés' }, docente: { nombres: 'Ana', apellidos: 'Pérez', estado: false }, curso: { tipo_educacion: 'BASICA' } },
    ]);
    await assert.rejects(cargarDatos(1, 1, 5), /docentes desactivados: Inglés \(Ana Pérez\)/);
  });
});

describe('Jornadas por sección (HU-04)', () => {
  test('acepta la jornada real del colegio: 7 períodos y receso de 10:30 a 10:50', () => {
    const r = resumir(validarBloques(COLEGIO, GENERAL));
    assert.equal(r.periodosPorDia, 7);
    assert.equal(r.horasSemanales, 35);
    assert.deepEqual(r.recesos, ['10:30–10:50']);
    assert.equal(r.fin, '13:05');
  });

  test('acepta la jornada real de la escuela e Inicial: 6 períodos y receso de 10:00 a 10:30', () => {
    const r = resumir(validarBloques(ESCUELA, GENERAL));
    assert.equal(r.periodosPorDia, 6);
    assert.equal(r.horasSemanales, 30);
    assert.deepEqual(r.recesos, ['10:00–10:30']);
    assert.equal(r.fin, '12:00');
  });

  test('rechaza períodos que se superponen', () => {
    const bloques = [...COLEGIO];
    bloques[1] = { inicio: '08:10', fin: '09:00', tipo: 'CLASE' };
    assert.throws(() => validarBloques(bloques, GENERAL), /07:30–08:15 y 08:10–09:00 se superponen/);
  });

  test('rechaza un bloque cuya hora de inicio no es anterior a la de fin', () => {
    assert.throws(() => validarBloques([{ inicio: '09:00', fin: '08:15' }, ...ESCUELA.slice(4)]), /debe ser anterior/);
  });

  test('exige el receso y al menos un período de clase', () => {
    assert.throws(() => validarBloques(COLEGIO.filter((b) => b.tipo === 'CLASE')), /receso/);
    assert.throws(() => validarBloques([{ inicio: '10:30', fin: '10:50', tipo: 'RECREO' }]), /período de clase/);
  });

  test('rechaza bloques fuera de la jornada de la institución', () => {
    assert.throws(() => validarBloques([...COLEGIO, { inicio: '13:05', fin: '13:50', tipo: 'CLASE' }], GENERAL), /dentro de la jornada/);
  });

  test('ordena los bloques por hora y los numera', () => {
    const r = validarBloques([...ESCUELA].reverse(), GENERAL);
    assert.deepEqual(r.map((b) => b.orden), [1, 2, 3, 4, 5, 6, 7]);
    assert.equal(r[0].inicio, '07:30');
  });

  test('guarda la jornada de una sección reemplazando sus bloques en una transacción', async () => {
    mock.method(Jornada, 'findOne', async () => ({ nombre: 'MATUTINA', hora_inicio: '07:30:00', hora_fin: '13:05:00' }));
    const transaccion = mock.method(sequelize, 'transaction', async (fn) => fn({}));
    const borrar = mock.method(BloqueHorario, 'destroy', async () => 8);
    const insertar = mock.method(BloqueHorario, 'bulkCreate', async (filas) => filas);
    mock.method(BloqueHorario, 'findAll', async () => COLEGIO.map((b, i) => ({
      tipo_educacion: 'BASICA', orden: i + 1, hora_inicio: `${b.inicio}:00`, hora_fin: `${b.fin}:00`, tipo: b.tipo })));
    mock.method(Curso, 'findAll', async () => [{ tipo_educacion: 'BASICA' }]);
    mock.method(Horario, 'findAll', async () => []);

    const r = await jornadas.actualizar('basica', COLEGIO);
    assert.equal(transaccion.mock.callCount(), 1);
    assert.deepEqual(borrar.mock.calls[0].arguments[0].where, { tipo_educacion: 'BASICA' });
    assert.equal(insertar.mock.calls[0].arguments[0].length, 8);
    assert.equal(insertar.mock.calls[0].arguments[0][0].hora_inicio, '07:30:00');
    assert.equal(r.resumen.periodosPorDia, 7);
  });

  test('no guarda nada si los bloques no son válidos o la sección no existe', async () => {
    mock.method(Jornada, 'findOne', async () => ({ nombre: 'MATUTINA', hora_inicio: '07:30:00', hora_fin: '13:05:00' }));
    const borrar = mock.method(BloqueHorario, 'destroy', async () => 0);
    await assert.rejects(jornadas.actualizar('BASICA', [{ inicio: '07:30', fin: '08:15' }]), /receso/);
    await assert.rejects(jornadas.actualizar('INICIAL', COLEGIO), /Sección no válida/);
    assert.equal(borrar.mock.callCount(), 0);
  });

  test('lista las tres jornadas y cuenta los horarios guardados de cada sección', async () => {
    mock.method(BloqueHorario, 'findAll', async () => ESCUELA.map((b, i) => ({
      tipo_educacion: 'ESCUELA', orden: i + 1, hora_inicio: `${b.inicio}:00`, hora_fin: `${b.fin}:00`, tipo: b.tipo })));
    mock.method(Jornada, 'findOne', async () => ({ nombre: 'MATUTINA', hora_inicio: '07:30:00', hora_fin: '13:05:00' }));
    mock.method(Curso, 'findAll', async () => [{ tipo_educacion: 'ESCUELA' }, { tipo_educacion: 'BASICA' }]);
    mock.method(Horario, 'findAll', async () => [{ id: 1 }, { id: 2 }]);
    mock.method(DetalleHorario, 'findAll', async () => [
      { horario_id: 1, carga_horaria: { curso: { tipo_educacion: 'ESCUELA' } } },
      { horario_id: 1, carga_horaria: { curso: { tipo_educacion: 'ESCUELA' } } },
      { horario_id: 2, carga_horaria: { curso: { tipo_educacion: 'BASICA' } } },
    ]);
    const r = await jornadas.listar();
    assert.deepEqual(r.secciones.map((s) => s.codigo), ['BASICA', 'BACHILLERATO', 'ESCUELA']);
    const escuela = r.secciones.find((s) => s.codigo === 'ESCUELA');
    assert.equal(escuela.resumen.periodosPorDia, 6);
    assert.equal(escuela.horariosGuardados, 1);
    assert.equal(escuela.cursosActivos, 1);
    assert.deepEqual(escuela.dias, ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES']);
  });
});