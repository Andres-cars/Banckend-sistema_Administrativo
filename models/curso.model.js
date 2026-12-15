// models/curso.model.js
import { Model, DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import Aula from './aula.model.js';
import { nombreCurso } from '../utils/curso.js';

class Curso extends Model {
  // ✅ A3.3 (RN-02): nombre único, por ejemplo «8.° A EGB»
  get nombreCompleto() {
    return nombreCurso(this);
  }
}

Curso.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    nivel: { type: DataTypes.STRING(100), allowNull: false },
    grado: { type: DataTypes.STRING(50), allowNull: false },
    paralelo: { type: DataTypes.STRING(10), allowNull: false },
    tipo_educacion: { 
      type: DataTypes.ENUM('BASICA', 'BACHILLERATO', 'ESCUELA'), // ESCUELA: Inicial a 7mo 
      defaultValue: 'BASICA' 
    },
    aula_id: { // ✅ NUEVO CAMPO
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
    },
    estado: { type: DataTypes.BOOLEAN, defaultValue: true },
  },
  {
    sequelize,
    tableName: 'cursos',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
  }
);
Curso.belongsTo(Aula, { foreignKey: 'aula_id', as: 'aula' });
export default Curso;