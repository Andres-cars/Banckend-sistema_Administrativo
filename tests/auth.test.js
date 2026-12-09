// tests/auth.test.js — A3.1 Sprint 1: pruebas unitarias de acceso seguro
// Ejecutar con: npm test  (usa el ejecutor de pruebas de Node, sin librerías extra)
// No usa la base de datos: los modelos se reemplazan con datos simulados (mock).
import { test, describe, mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';

process.env.TOKEN_KEY = 'clave-solo-para-pruebas';
process.env.JWT_EXPIRES = '1h';

const jwt = (await import('jsonwebtoken')).default;
const { default: Usuario } = await import('../models/usuario.model.js');
const { default: Role } = await import('../models/role.model.js');
const { default: AuthService, MENSAJE_CREDENCIALES } = await import('../services/auth.service.js');
const { default: AdminService } = await import('../services/admin.service.js');
const { verifyToken } = await import('../middlewares/auth.middleware.js');
const { isAdmin, isDocente, hasRole } = await import('../middlewares/role.middleware.js');

const auth = new AuthService();
const admins = new AdminService();

// Respuesta simulada de Express
const respuesta = () => ({
  statusCode: 200, body: null,
  status(c) { this.statusCode = c; return this; },
  json(b) { this.body = b; return this; },
});
const usuarioSimulado = (datos = {}) => ({
  id: 1, usuario: 'admin1', rol_id: 1, estado: true, rol: { nombre: 'ADMINISTRADOR' },
  comparePassword: async (p) => p === 'Clave2026!', ...datos,
});

afterEach(() => mock.restoreAll());

describe('Inicio de sesión (HU-01)', () => {
  test('con credenciales correctas devuelve un token con el rol', async () => {
    mock.method(Usuario, 'findOne', async () => usuarioSimulado());
    const r = await auth.login('admin1', 'Clave2026!');
    const datos = jwt.verify(r.token, process.env.TOKEN_KEY);
    assert.equal(datos.rol, 'ADMINISTRADOR');
    assert.equal(r.usuario.usuario, 'admin1');
  });

  test('un usuario inexistente o desactivado recibe el mensaje genérico (SEG-06, SEG-08)', async () => {
    mock.method(Usuario, 'findOne', async () => null);
    await assert.rejects(auth.login('nadie', 'Clave2026!'), { message: MENSAJE_CREDENCIALES });
  });

  test('una contraseña incorrecta recibe el mismo mensaje genérico (SEG-06)', async () => {
    mock.method(Usuario, 'findOne', async () => usuarioSimulado());
    await assert.rejects(auth.login('admin1', 'otra-clave'), { message: MENSAJE_CREDENCIALES });
  });

  test('el servidor no arranca sin TOKEN_KEY (SEG-10)', () => {
    const config = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'config', 'config.js');
    const env = { ...process.env }; delete env.TOKEN_KEY;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(config).href)})`],
      { cwd: os.tmpdir(), env, encoding: 'utf8' });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /Falta TOKEN_KEY/);
  });
});

describe('Protección de rutas (SEG-01, SEG-08)', () => {
  const firmar = (datos, opciones = { expiresIn: '1h' }, clave = process.env.TOKEN_KEY) => jwt.sign(datos, clave, opciones);

  test('sin token responde 401', async () => {
    const res = respuesta(); let siguio = false;
    await verifyToken({ header: () => undefined }, res, () => { siguio = true; });
    assert.equal(res.statusCode, 401); assert.equal(siguio, false);
  });

  test('con token válido y usuario activo deja pasar', async () => {
    mock.method(Usuario, 'findByPk', async () => usuarioSimulado());
    const req = { header: () => `Bearer ${firmar({ id: 1, rol: 'ADMINISTRADOR' })}` };
    const res = respuesta(); let siguio = false;
    await verifyToken(req, res, () => { siguio = true; });
    assert.equal(siguio, true); assert.equal(req.user.rol, 'ADMINISTRADOR');
  });

  test('si la cuenta fue desactivada responde 401', async () => {
    mock.method(Usuario, 'findByPk', async () => usuarioSimulado({ estado: false }));
    const res = respuesta();
    await verifyToken({ header: () => `Bearer ${firmar({ id: 1, rol: 'ADMINISTRADOR' })}` }, res, () => {});
    assert.equal(res.statusCode, 401);
  });

  test('un token vencido responde 401', async () => {
    const vencido = firmar({ id: 1, rol: 'ADMINISTRADOR', exp: Math.floor(Date.now() / 1000) - 60 }, {});
    const res = respuesta();
    await verifyToken({ header: () => `Bearer ${vencido}` }, res, () => {});
    assert.equal(res.statusCode, 401);
  });

  test('un token firmado con otra clave responde 401', async () => {
    const falso = firmar({ id: 1, rol: 'ADMINISTRADOR' }, { expiresIn: '1h' }, 'otra-clave');
    const res = respuesta();
    await verifyToken({ header: () => `Bearer ${falso}` }, res, () => {});
    assert.equal(res.statusCode, 401);
  });
});

describe('Gestión de roles (SEG-02)', () => {
  const probar = (middleware, rol) => {
    const res = respuesta(); let siguio = false;
    middleware({ user: { rol } }, res, () => { siguio = true; });
    return { siguio, estado: res.statusCode };
  };

  test('isAdmin deja pasar al administrador y rechaza al docente con 403', () => {
    assert.equal(probar(isAdmin, 'ADMINISTRADOR').siguio, true);
    assert.equal(probar(isAdmin, 'DOCENTE').estado, 403);
  });

  test('isDocente deja pasar al docente y rechaza al administrador con 403', () => {
    assert.equal(probar(isDocente, 'DOCENTE').siguio, true);
    assert.equal(probar(isDocente, 'ADMINISTRADOR').estado, 403);
  });

  test('hasRole acepta solo los roles indicados', () => {
    const ambos = hasRole(['ADMINISTRADOR', 'DOCENTE']);
    assert.equal(probar(ambos, 'DOCENTE').siguio, true);
    assert.equal(probar(ambos, 'INVITADO').estado, 403);
  });
});

describe('Gestión de usuarios (HU-02, SEG-05)', () => {
  test('no crea un administrador con contraseña de menos de 8 caracteres', async () => {
    await assert.rejects(admins.create({ usuario: 'nuevo', password: '1234567' }), /al menos 8 caracteres/);
  });

  test('no crea un usuario con un nombre que ya existe', async () => {
    mock.method(Usuario, 'findOne', async () => usuarioSimulado());
    await assert.rejects(admins.create({ usuario: 'admin1', password: 'Clave2026!' }), /ya existe/);
  });

  test('no permite desactivar al último administrador activo', async () => {
    mock.method(Usuario, 'findByPk', async () => usuarioSimulado({ update: async () => {} }));
    mock.method(Role, 'findOne', async () => ({ id: 1 }));
    mock.method(Usuario, 'count', async () => 1);
    await assert.rejects(admins.delete(1), /último administrador/);
  });

  test('cambiar mi contraseña exige 8 caracteres y que sea distinta de la actual', async () => {
    await assert.rejects(auth.cambiarPassword(1, 'Clave2026!', 'corta'), /al menos 8 caracteres/);
    await assert.rejects(auth.cambiarPassword(1, 'Clave2026!', 'Clave2026!'), /diferente/);
  });
});