// models/horario.model.js
import { Model, DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import PeriodoAcademico from './periodoAcademico.model.js';
import Jornada from './jornada.model.js';
import Usuario from './usuario.model.js'; 

class Horario extends Model {}

Horario.init(
  {
    id: {
      type: DataTypes.INTEGER.UNSIGNED,
      autoIncrement: true,
      primaryKey: true,
    },
    periodo_id: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
    },
    jornada_id: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
    },
    nombre: {
      type: DataTypes.STRING(150),
      allowNull: false,
    },
   
    escenario: {
      type: DataTypes.STRING(50),
      allowNull: false,
      defaultValue: 'General',
    },
    version: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 1,
    },
    usuario_id: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
    },
    generado_automaticamente: {
      type: DataTypes.BOOLEAN,
      defaultValue: false,
    },
    estado: {
      type: DataTypes.BOOLEAN,
      defaultValue: true,
    },
    
    publicado: {
      type: DataTypes.BOOLEAN,
      defaultValue: false,
    },
    fecha_publicacion: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    sequelize,
    tableName: 'horarios',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
  }
);

// Relaciones
Horario.belongsTo(PeriodoAcademico, { foreignKey: 'periodo_id', as: 'periodo' });
Horario.belongsTo(Jornada, { foreignKey: 'jornada_id', as: 'jornada' });
Horario.belongsTo(Usuario, { foreignKey: 'usuario_id', as: 'autor' }); // ✅ A3.5 (HU-14)

export default Horario;