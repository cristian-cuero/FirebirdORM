import { Model } from './model.js';

/**
 * Define un nuevo modelo en el sistema.
 * @param {object} sequelize - Instancia de Sequelize
 * @param {string} name - Nombre del modelo
 * @param {object} attributes - Definición de atributos y DataTypes
 * @param {object} options - Opciones de configuración (tableName, timestamps, etc)
 * @returns {typeof Model} - Clase del modelo creado
 */
export function defineModel(sequelize, name, attributes, options = {}) {
  // Detectar la clave primaria
  const primaryKeyAttribute = Object.keys(attributes).find(key => attributes[key].primaryKey) || 'id';

  class ModelInstance extends Model {
    static get tableName() {
      return options.tableName || name.toLowerCase() + 's';
    }

    static get attributes() {
      return attributes;
    }

    static get hooks() {
      return options.hooks || {};
    }

    static get primaryKeyAttribute() {
      return primaryKeyAttribute;
    }

    // Inyectamos la instancia de sequelize al modelo
    static get sequelize() {
      return sequelize;
    }

    // Heredar los métodos de asociación de Model para registrar relaciones
    // y crear sus accessors dinámicos (getX/addX/setX, etc.).
  }

  // Inicializamos almacenamiento de asociaciones como Map
  ModelInstance.associations = new Map();

  // Asignamos el nombre de la clase dinámicamente
  Object.defineProperty(ModelInstance, 'name', { value: name });

  return ModelInstance;
}