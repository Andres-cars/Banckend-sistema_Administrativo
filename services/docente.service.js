// services/docente.service.js
import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import Docente from '../models/docente.model.js';
import Usuario from '../models/usuario.model.js';
import Role from '../models/role.model.js';
import CargaHoraria from '../models/cargaHoraria.model.js';
import { validarIdentificacion } from '../utils/identificacion.js';

const INCLUIR_USUARIO = [{ model: Usuario, as: 'usuario', attributes: ['id', 'usuario', 'estado'] }];

class DocenteService {

  // ✅ A3.2: con incluirInactivos = true también devuelve los desactivados (para reactivarlos)
  async getAll(incluirInactivos = false) {
    return await Docente.findAll({
      where: incluirInactivos ? {} : { estado: true },
      include: INCLUIR_USUARIO,
      order: [['apellidos', 'ASC'], ['nombres', 'ASC']],
    });
  }

  async getById(id) {
    const docente = await Docente.findByPk(id, { include: INCLUIR_USUARIO });
    if (!docente) throw new Error('Docente no encontrado');
    return docente;
  }

  // ✅ A3.2 (RN-01): la identificación no se repite, ni siquiera con un docente desactivado
  async verificarIdentificacionLibre(identificacion, exceptoId = null) {
    const existente = await Docente.findOne({ where: { identificacion } });
    if (!existente || existente.id === exceptoId) return;
    if (!existente.estado) {
      throw new Error('Ya existe un docente desactivado con esta identificación. Reactívalo en lugar de registrarlo de nuevo.');
    }
    throw new Error('Ya existe un docente con esta identificación.');
  }

  async create(data) {
    const { nombres, apellidos, especialidad, usuario, password } = data;
    const identificacion = validarIdentificacion(data.identificacion);
    await this.verificarIdentificacionLibre(identificacion);

    // ✅ A3.2: se comprueba el usuario ANTES de crear nada, para no dejar un docente a medias
    const nombreUsuario = (usuario || '').trim();
    let rolDocente = null;
    if (nombreUsuario) {
      const existeUsuario = await Usuario.findOne({ where: { usuario: nombreUsuario } });
      if (existeUsuario) throw new Error('El nombre de usuario ya existe');
      rolDocente = await Role.findOne({ where: { nombre: 'DOCENTE' } });
      if (!rolDocente) throw new Error('No se encontró el rol DOCENTE');
    }

    // ✅ A3.2: docente y usuario se crean juntos o no se crea ninguno (transacción)
    return await sequelize.transaction(async (t) => {
      const docente = await Docente.create(
        { nombres: nombres.trim(), apellidos: apellidos.trim(), identificacion, especialidad, estado: true },
        { transaction: t },
      );
      if (nombreUsuario) {
        // La contraseña se cifra en el hook beforeCreate del modelo Usuario
        await Usuario.create(
          { usuario: nombreUsuario, password, rol_id: rolDocente.id, docente_id: docente.id, estado: true },
          { transaction: t },
        );
      }
      return docente;
    });
  }

  async update(id, data) {
    const docente = await this.getById(id);
    const cambios = {};
    if (data.nombres !== undefined) cambios.nombres = String(data.nombres).trim();
    if (data.apellidos !== undefined) cambios.apellidos = String(data.apellidos).trim();
    if (data.especialidad !== undefined) cambios.especialidad = data.especialidad;

    // ✅ A3.2: si se envía la identificación, se valida y se comprueba que no se repita.
    // Un docente registrado antes sin identificación puede seguir editándose sin ella,
    // pero un docente que ya la tiene no puede quedarse sin ella.
    if (data.identificacion !== undefined) {
      const vacia = String(data.identificacion ?? '').trim() === '';
      if (vacia) {
        if (docente.identificacion) throw new Error('La identificación es obligatoria.');
      } else {
        const identificacion = validarIdentificacion(data.identificacion);
        if (identificacion !== docente.identificacion) {
          await this.verificarIdentificacionLibre(identificacion, docente.id);
        }
        cambios.identificacion = identificacion;
      }
    }

    await docente.update(cambios);
    return docente;
  }

  // 🗑️ Desactivar (HU-03, criterio 3: un docente no se elimina, se desactiva)
  // ✅ A3.2: ya no se altera la identificación ni el nombre de usuario, para poder reactivarlo
  async delete(id) {
    const docente = await this.getById(id);
    if (!docente.estado) throw new Error('El docente ya está desactivado');

    const cargasActivas = await CargaHoraria.count({ where: { docente_id: docente.id, estado: true } });

    await sequelize.transaction(async (t) => {
      if (docente.usuario) await docente.usuario.update({ estado: false }, { transaction: t });
      await docente.update({ estado: false }, { transaction: t });
    });

    return {
      message: 'Docente desactivado correctamente',
      cargasActivas,
      advertencia: cargasActivas > 0
        ? `El docente tiene ${cargasActivas} carga(s) horaria(s) activa(s). Asígnalas a otro docente antes de generar los horarios.`
        : null,
    };
  }

  // ✅ A3.2: alta de un docente desactivado (recupera también su usuario)
  async reactivar(id) {
    const docente = await this.getById(id);
    if (docente.estado) throw new Error('El docente ya está activo');
    if (docente.identificacion) await this.verificarIdentificacionLibre(docente.identificacion, docente.id);

    await sequelize.transaction(async (t) => {
      await docente.update({ estado: true }, { transaction: t });
      if (docente.usuario) await docente.usuario.update({ estado: true }, { transaction: t });
    });
    return docente;
  }

  // 🔑 Restablecer (o asignar) la contraseña de un docente — solo ADMIN
  async resetPassword(id, { password, usuario }) {
    if (!password || password.length < 8) {
      throw new Error('La contraseña debe tener al menos 8 caracteres');
    }

    const docente = await this.getById(id);
    if (!docente.estado) throw new Error('El docente está desactivado. Reactívalo antes de darle acceso.');

    // a) Ya tiene usuario: solo se cambia la contraseña
    if (docente.usuario) {
      const user = await Usuario.findByPk(docente.usuario.id);
      await user.update({ password }); // el hook del modelo la cifra
      return { usuario: user.usuario, creado: false };
    }

    // b) No tiene usuario: se le crea su acceso
    const nombreUsuario = (usuario || '').trim();
    if (!nombreUsuario) {
      throw new Error('Este docente no tiene usuario. Escribe un nombre de usuario para crearle el acceso.');
    }

    const existe = await Usuario.findOne({ where: { usuario: nombreUsuario } });
    if (existe) throw new Error('El nombre de usuario ya existe');

    const rolDocente = await Role.findOne({ where: { nombre: 'DOCENTE' } });
    if (!rolDocente) throw new Error('No se encontró el rol DOCENTE');

    await Usuario.create({
      usuario: nombreUsuario,
      password,
      rol_id: rolDocente.id,
      docente_id: docente.id,
      estado: true,
    });

    return { usuario: nombreUsuario, creado: true };
  }

  // 🔍 Buscar por nombre, apellido o identificación (HU-03, criterio 2)
  async search(termino) {
    const texto = String(termino).trim();
    return await Docente.findAll({
      where: {
        estado: true,
        [Op.or]: [
          { nombres: { [Op.like]: `%${texto}%` } },
          { apellidos: { [Op.like]: `%${texto}%` } },
          { identificacion: { [Op.like]: `%${texto}%` } },
        ],
      },
      include: INCLUIR_USUARIO,
      order: [['apellidos', 'ASC'], ['nombres', 'ASC']],
    });
  }
}

export default DocenteService;