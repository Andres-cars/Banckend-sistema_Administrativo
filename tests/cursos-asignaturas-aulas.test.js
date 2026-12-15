// tests/cursos-asignaturas-aulas.test.js — A3.3: pruebas unitarias de cursos (HU-05), asignaturas (HU-06) y aulas (HU-07)
// Ejecutar con: npm test  (usa el ejecutor de pruebas de Node, sin librerías extra)
// No usa la base de datos: los modelos se reemplazan con datos simulados (mock).
import { test, describe, mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.TOKEN_KEY = process.env.TOKEN_KEY || 'clave-solo-para-pruebas';

const { default: Curso } = await import('../models/curso.model.js');
const { default: Aula } = await import('../models/aula.model.js');
const { default: Asignatura } = await import('../models/asignatura.model.js');
const { default: CargaHoraria } = await import('../models/cargaHoraria.model.js');
const { default: CursoService, AulaOcupadaError } = await import('../services/curso.service.js');
const { default: AsignaturaService } = await import('../services/asignatura.service.js');
const { default: AulaService } = await import('../services/aula.service.js');
const { create: crearCursoHttp } = await import('../controller/curso.controller.js');
const { nombreCurso, datosCurso } = await import('../utils/curso.js');
const { cargarDatos } = await import('../algorithms/genetic/data-loader.js');
const { calcularFitness } = await import('../algorithms/genetic/fitness.js');
const { Chromosome, ClaseAsignada } = await import('../algorithms/genetic/chromosome.js');

const cursos = new CursoService();
const asignaturas = new AsignaturaService();
const aulas = new AulaService();

// Registro simulado que guarda los cambios que recibe
const registro = (datos) => {
  const r = { cambios: [], ...datos };
  r.update = async (c) => { r.cambios.push(c); Object.assign(r, c); return r; };
  r.toJSON = () => ({ ...datos, estado: r.estado });
  return r;
};
const curso8A = (datos = {}) => registro({ id: 1, nivel: 'Educación General Básica', grado: '8vo', paralelo: 'A', tipo_educacion: 'BASICA', aula_id: 4, estado: true, ...datos });
const respuesta = () => ({ statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } });

afterEach(() => mock.restoreAll());

describe('Gestión de cursos (HU-05, RN-02)', () => {
  test('criterio 1: el nombre se forma automáticamente con grado, paralelo y sección', () => {
    assert.equal(nombreCurso({ grado: '8vo', paralelo: 'A' }), '8.° A EGB');
    assert.equal(nombreCurso({ grado: '10mo', paralelo: 'c' }), '10.° C EGB');
    assert.equal(nombreCurso({ grado: '1ro BGU', paralelo: 'B' }), '1.° B BGU');
    assert.equal(nombreCurso({ grado: '3ro', paralelo: 'A' }), '3.° A EGB');
    assert.equal(nombreCurso({ grado: 'Inicial', paralelo: 'A' }), 'Inicial A');
  });

  test('el nivel y la sección se deducen del grado y se rechazan datos inválidos', () => {
    assert.deepEqual(datosCurso({ grado: '1ro BGU', paralelo: 'b' }),
      { nivel: 'Bachillerato General Unificado', grado: '1ro BGU', paralelo: 'B', tipo_educacion: 'BACHILLERATO' });
    assert.equal(datosCurso({ grado: '9no', paralelo: 'A' }).tipo_educacion, 'BASICA');
    assert.equal(datosCurso({ grado: 'Inicial', paralelo: 'A' }).tipo_educacion, 'ESCUELA');
    assert.throws(() => datosCurso({ grado: '12vo', paralelo: 'A' }), /grado no es válido/);
    assert.throws(() => datosCurso({ grado: '8vo', paralelo: 'Z' }), /paralelo/);
  });

  test('rechaza un curso repetido, también si está desactivado', async () => {
    mock.method(Curso, 'findOne', async () => curso8A());
    await assert.rejects(cursos.create({ grado: '8vo', paralelo: 'A' }), /Ya existe el curso 8.° A EGB/);
    mock.restoreAll();
    mock.method(Curso, 'findOne', async () => curso8A({ estado: false }));
    await assert.rejects(cursos.create({ grado: '8vo', paralelo: 'A' }), /Reactívalo/);
  });

  test('criterio 2: desactiva sin alterar el paralelo y avisa de sus cargas', async () => {
    const curso = curso8A();
    mock.method(Curso, 'findByPk', async () => curso);
    mock.method(CargaHoraria, 'count', async () => 12);
    const r = await cursos.delete(1);
    assert.equal(curso.estado, false);
    assert.equal(curso.paralelo, 'A');
    assert.match(r.advertencia, /8.° A EGB tiene 12 carga/);
  });

  test('reactiva un curso desactivado', async () => {
    const curso = curso8A({ estado: false });
    mock.method(Curso, 'findByPk', async () => curso);
    mock.method(Curso, 'findOne', async () => curso);
    await cursos.cambiarEstado(1, true);
    assert.equal(curso.estado, true);
  });
});

describe('Gestión de aulas (HU-07, RN-08)', () => {
  test('criterio 2: advierte si el aula ya está asignada a otro curso y permite confirmar', async () => {
    mock.method(Curso, 'findOne', async ({ where }) => (where.aula_id ? curso8A({ id: 2, paralelo: 'B' }) : null));
    mock.method(Aula, 'findByPk', async () => ({ id: 4, nombre: 'Aula 4', estado: true }));
    const crear = mock.method(Curso, 'create', async (d) => d);

    await assert.rejects(cursos.create({ grado: '8vo', paralelo: 'A', aula_id: 4 }),
      (e) => e instanceof AulaOcupadaError && e.requiereConfirmacion && /Aula 4 ya está asignada a 8.° B EGB/.test(e.message));
    assert.equal(crear.mock.callCount(), 0);

    const creado = await cursos.create({ grado: '8vo', paralelo: 'A', aula_id: 4, confirmarAula: true });
    assert.equal(creado.aula_id, 4);
    assert.equal(creado.tipo_educacion, 'BASICA');
  });

  test('la API responde 409 para que la pantalla pida confirmación', async () => {
    mock.method(Curso, 'findOne', async ({ where }) => (where.aula_id ? curso8A({ id: 2, paralelo: 'B' }) : null));
    mock.method(Aula, 'findByPk', async () => ({ id: 4, nombre: 'Aula 4', estado: true }));
    const res = respuesta();
    await crearCursoHttp({ body: { grado: '8vo', paralelo: 'A', aula_id: 4 } }, res);
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.requiereConfirmacion, true);
  });

  test('no asigna un aula desactivada', async () => {
    mock.method(Curso, 'findOne', async () => null);
    mock.method(Aula, 'findByPk', async () => ({ id: 9, nombre: 'Aula 9', estado: false }));
    await assert.rejects(cursos.create({ grado: '8vo', paralelo: 'A', aula_id: 9 }), /desactivada/);
  });

  test('no desactiva un aula que usa un curso activo', async () => {
    const aula = registro({ id: 4, nombre: 'Aula 4', estado: true });
    mock.method(Aula, 'findByPk', async () => aula);
    mock.method(Curso, 'findAll', async () => [curso8A()]);
    await assert.rejects(aulas.delete(4), /asignada a 8.° A EGB/);
    assert.equal(aula.estado, true);
  });

  test('desactiva sin alterar el nombre y la reactiva', async () => {
    const aula = registro({ id: 5, nombre: 'Laboratorio', estado: true });
    mock.method(Aula, 'findByPk', async () => aula);
    mock.method(Curso, 'findAll', async () => []);
    mock.method(Aula, 'findOne', async () => aula);
    await aulas.delete(5);
    assert.equal(aula.estado, false);
    assert.equal(aula.nombre, 'Laboratorio');
    await aulas.cambiarEstado(5, true);
    assert.equal(aula.estado, true);
  });

  test('la lista indica qué curso usa cada aula', async () => {
    mock.method(Aula, 'findAll', async () => [registro({ id: 4, nombre: 'Aula 4', estado: true }), registro({ id: 5, nombre: 'Aula 5', estado: true })]);
    mock.method(Curso, 'findAll', async () => [curso8A()]);
    const lista = await aulas.getAll();
    assert.deepEqual(lista.map((a) => a.cursos), [['8.° A EGB'], []]);
  });

  test('criterio 3: el aula no es restricción al generar (dos cursos en la misma aula y hora no suman conflictos)', () => {
    const clases = [
      new ClaseAsignada(1, 10, 1, 100, 4, 'LUNES', '07:30', '08:15'),
      new ClaseAsignada(2, 11, 2, 101, 4, 'LUNES', '07:30', '08:15'),
    ];
    const cromosoma = new Chromosome(clases);
    const aptitud = calcularFitness(cromosoma);
    assert.equal(cromosoma.conflictos, 0);
    assert.equal(aptitud, 100);
    // Control: el mismo caso con el mismo docente sí es un cruce
    const conCruce = new Chromosome([clases[0], new ClaseAsignada(2, 10, 2, 101, 5, 'LUNES', '07:30', '08:15')]);
    calcularFitness(conCruce);
    assert.equal(conCruce.conflictos, 1);
  });
});

describe('Gestión de asignaturas (HU-06, RN-09)', () => {
  test('criterio 1: rechaza un nombre que ya existe, también si está desactivada', async () => {
    mock.method(Asignatura, 'findOne', async () => ({ id: 3, nombre: 'Inglés', estado: true }));
    await assert.rejects(asignaturas.create({ nombre: 'Inglés', horas_semanales: 3 }), /Ya existe una asignatura con este nombre/);
    mock.restoreAll();
    mock.method(Asignatura, 'findOne', async () => ({ id: 3, nombre: 'Chino Mandarín', estado: false }));
    await assert.rejects(asignaturas.create({ nombre: 'Chino Mandarín', horas_semanales: 2 }), /desactivada/);
  });

  test('criterio 2: al desactivar advierte cuántas horas quedan sin asignar, sin alterar el nombre', async () => {
    const asignatura = registro({ id: 3, nombre: 'Chino Mandarín', codigo: 'CHI', estado: true });
    mock.method(Asignatura, 'findByPk', async () => asignatura);
    mock.method(CargaHoraria, 'findAll', async () => [
      { id: 1, curso_id: 1, horas_semanales: 2 }, { id: 2, curso_id: 2, horas_semanales: 2 }, { id: 3, curso_id: 2, horas_semanales: 1 },
    ]);
    const previo = await asignaturas.impacto(3);
    assert.equal(previo.horas, 5);
    assert.equal(previo.cursos, 2);
    assert.match(previo.mensaje, /quedan 5 hora\(s\) semanales sin asignar en 2 curso\(s\)/);

    const r = await asignaturas.cambiarEstado(3, false);
    assert.equal(asignatura.estado, false);
    assert.equal(asignatura.nombre, 'Chino Mandarín');
    assert.equal(asignatura.codigo, 'CHI');
    assert.equal(r.impacto.horas, 5);
  });

  test('criterio 3: el generador solo toma las asignaturas activas', async () => {
    const buscar = mock.method(CargaHoraria, 'findAll', async () => []);
    await assert.rejects(cargarDatos(1, 1, 5), /No hay cargas horarias/);
    const include = buscar.mock.calls[0].arguments[0].include;
    const asignatura = include.find((i) => i.association === 'asignatura');
    assert.deepEqual(asignatura.where, { estado: true });
  });
});