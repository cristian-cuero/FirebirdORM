import { Sequelize } from '../../../src/index.js';
import { DataTypes } from '../../../src/core/data-types.js';
import { DatabaseError, ValidationError } from '../../../src/core/errors.js';

describe('Model read queries', () => {
  let sequelize;
  let User;

  beforeEach(() => {
    sequelize = new Sequelize({});
    User = sequelize.define('User', {
      id: { type: DataTypes.INTEGER, primaryKey: true },
      name: DataTypes.STRING(40),
      legacyCode: { type: DataTypes.STRING(12), field: 'LEGACY_CODE' },
    }, { tableName: 'users' });
    sequelize.query = jest.fn();
  });

  test('findAll hidrata instancias y conserva valores con alias tabla.campo', async () => {
    sequelize.query.mockResolvedValue([
      { 'users.id': 7, 'users.name': 'Ana', 'users.LEGACY_CODE': 'VB6-A' },
    ]);

    const rows = await User.findAll();

    expect(sequelize.query).toHaveBeenCalledWith(
      expect.stringContaining('FROM users'),
      [],
      {}
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toBeInstanceOf(User);
    expect(rows[0].id).toBe(7);
    expect(rows[0].name).toBe('Ana');
    expect(rows[0].legacyCode).toBe('VB6-A');
  });

  test('findAll propaga opciones y devuelve una lista vacía sin filas', async () => {
    const transaction = { id: 'tx-test' };
    const options = { transaction, where: { id: 7 } };
    sequelize.query.mockResolvedValue([]);

    await expect(User.findAll(options)).resolves.toEqual([]);
    expect(sequelize.query).toHaveBeenCalledWith(
      expect.any(String),
      [7],
      options
    );
  });

  test('findAll envuelve errores del driver como DatabaseError', async () => {
    sequelize.query.mockRejectedValue(new Error('connection lost'));

    await expect(User.findAll()).rejects.toBeInstanceOf(DatabaseError);
    await expect(User.findAll()).rejects.toThrow('Error al consultar users: connection lost');
  });

  test('findOne aplica limit 1 y devuelve la primera instancia', async () => {
    sequelize.query.mockResolvedValue([
      { 'users.id': 7, 'users.name': 'Ana', 'users.LEGACY_CODE': 'VB6-A' },
      { 'users.id': 8, 'users.name': 'Eva', 'users.LEGACY_CODE': 'VB6-B' },
    ]);

    const user = await User.findOne({ where: { name: 'Ana' } });

    expect(sequelize.query).toHaveBeenCalledWith(
      expect.any(String),
      [1, 'Ana'],
      { where: { name: 'Ana' }, limit: 1 }
    );
    expect(user).toBeInstanceOf(User);
    expect(user.name).toBe('Ana');
  });

  test('findOne devuelve null cuando no hay resultados', async () => {
    sequelize.query.mockResolvedValue([]);

    await expect(User.findOne({ where: { id: 999 } })).resolves.toBeNull();
  });

  test('findByPk usa el nombre físico de la columna primary key', async () => {
    const LegacyUser = sequelize.define('LegacyUser', {
      key: { type: DataTypes.INTEGER, primaryKey: true, field: 'USER_KEY' },
      name: DataTypes.STRING(40),
    }, { tableName: 'legacy_users' });
    sequelize.query.mockResolvedValue([
      { 'legacy_users.USER_KEY': 23, 'legacy_users.name': 'Rosa' },
    ]);

    const user = await LegacyUser.findByPk(23, { transaction: { id: 'tx' } });

    expect(sequelize.query).toHaveBeenCalledWith(
      expect.any(String),
      [1, 23],
      { transaction: { id: 'tx' }, where: { USER_KEY: 23 }, limit: 1 }
    );
    expect(user.key).toBe(23);
    expect(user.name).toBe('Rosa');
  });

  test('findByPk devuelve null si no encuentra la clave primaria', async () => {
    sequelize.query.mockResolvedValue([]);

    await expect(User.findByPk(999)).resolves.toBeNull();
  });

  describe('create', () => {
    test('ejecuta hooks en orden y pasa la transacción a la consulta', async () => {
      const events = [];
      const transaction = { id: 'tx-create' };
      const CreateUser = sequelize.define('CreateUser', {
        name: DataTypes.STRING(40),
      }, {
        tableName: 'create_users',
        hooks: {
          beforeCreate: jest.fn(async (values, options) => {
            events.push('before');
            expect(options.transaction).toBe(transaction);
            values.name = 'Modified';
          }),
          afterCreate: jest.fn(async (instance, options) => {
            events.push('after');
            expect(instance.name).toBe('Modified');
            expect(options.transaction).toBe(transaction);
          }),
        },
      });
      sequelize.query.mockResolvedValue([]);
      const values = { name: 'Original' };
      const options = { transaction };

      const instance = await CreateUser.create(values, options);

      expect(events).toEqual(['before', 'after']);
      expect(sequelize.query).toHaveBeenCalledWith(
        'INSERT INTO create_users (name) VALUES (?) RETURNING id',
        ['Modified'],
        { transaction }
      );
      expect(instance).toBeInstanceOf(CreateUser);
      expect(instance.name).toBe('Modified');
    });

    test('lanza ValidationError y no consulta si falta atributo obligatorio', async () => {
      const beforeCreate = jest.fn();
      const RequiredUser = sequelize.define('RequiredUser', {
        name: { type: DataTypes.STRING(40), allowNull: false },
      }, { tableName: 'required_users', hooks: { beforeCreate } });

      await expect(RequiredUser.create({})).rejects.toBeInstanceOf(ValidationError);
      expect(beforeCreate).toHaveBeenCalledWith({}, {});
      expect(sequelize.query).not.toHaveBeenCalled();
    });

    test('convierte errores de la consulta en DatabaseError', async () => {
      const CreateUser = sequelize.define('CreateUser', {
        name: DataTypes.STRING(40),
      }, { tableName: 'create_users' });
      sequelize.query.mockRejectedValue(new Error('insert failed'));

      await expect(CreateUser.create({ name: 'Ana' })).rejects.toBeInstanceOf(DatabaseError);
      await expect(CreateUser.create({ name: 'Ana' })).rejects.toThrow(
        'Error al insertar en create_users: insert failed'
      );
    });

    test('propaga el error de beforeCreate como DatabaseError y no inserta', async () => {
      const CreateUser = sequelize.define('CreateUser', {
        name: DataTypes.STRING(40),
      }, {
        tableName: 'create_users',
        hooks: { beforeCreate: jest.fn().mockRejectedValue(new Error('hook failed')) },
      });

      await expect(CreateUser.create({ name: 'Ana' })).rejects.toThrow(
        'Error al insertar en create_users: hook failed'
      );
      expect(sequelize.query).not.toHaveBeenCalled();
    });
  });

  describe('save', () => {
    test('inserta instancias sin PK, ejecuta hooks y propaga opciones de transacción', async () => {
      const events = [];
      const transaction = { id: 'tx-save-insert' };
      const SaveUser = sequelize.define('SaveUser', {
        id: { type: DataTypes.INTEGER, primaryKey: true },
        name: DataTypes.STRING(40),
      }, {
        tableName: 'save_users',
        hooks: {
          beforeSave: jest.fn(async (instance, options) => {
            events.push('before');
            expect(options.transaction).toBe(transaction);
            instance.name = 'From hook';
          }),
          afterSave: jest.fn(async (instance, options) => {
            events.push('after');
            expect(options.transaction).toBe(transaction);
          }),
        },
      });
      sequelize.query.mockResolvedValue([]);
      const instance = new SaveUser({ name: 'Original' });

      await expect(instance.save({ transaction })).resolves.toBe(instance);

      expect(events).toEqual(['before', 'after']);
      expect(sequelize.query).toHaveBeenCalledWith(
        'INSERT INTO save_users (name) VALUES (?) RETURNING id',
        ['From hook'],
        { transaction }
      );
    });

    test('actualiza instancias con PK y propaga opciones a query', async () => {
      const transaction = { id: 'tx-save-update' };
      const SaveUser = sequelize.define('SaveUser', {
        id: { type: DataTypes.INTEGER, primaryKey: true },
        name: DataTypes.STRING(40),
      }, { tableName: 'save_users' });
      sequelize.query.mockResolvedValue([]);
      const instance = new SaveUser({ id: 7, name: 'Updated' });
      const options = { transaction };

      await expect(instance.save(options)).resolves.toBe(instance);

      expect(sequelize.query).toHaveBeenCalledWith(
        'UPDATE save_users SET id = ?, name = ? WHERE id = ?',
        [7, 'Updated', 7],
        options
      );
    });

    test('envuelve errores de validación y driver en DatabaseError', async () => {
      const RequiredUser = sequelize.define('RequiredUser', {
        id: { type: DataTypes.INTEGER, primaryKey: true },
        name: { type: DataTypes.STRING(40), allowNull: false },
      }, { tableName: 'required_users' });

      await expect(new RequiredUser({}).save()).rejects.toThrow('Error al guardar: name no puede ser nulo');
      expect(sequelize.query).not.toHaveBeenCalled();

      const SaveUser = sequelize.define('SaveUser', {
        name: DataTypes.STRING(40),
      }, { tableName: 'save_users' });
      sequelize.query.mockRejectedValue(new Error('save failed'));
      await expect(new SaveUser({ name: 'Ana' }).save())
        .rejects.toThrow('Error al guardar: save failed');
    });
  });

  describe('update and destroy', () => {
    test('update runs hooks in order, passes options and returns query result', async () => {
      const events = [];
      const transaction = { id: 'tx-update' };
      const updateResult = { rowsAffected: 1 };
      const MutableUser = sequelize.define('MutableUser', {
        name: DataTypes.STRING(40),
      }, {
        tableName: 'mutable_users',
        hooks: {
          beforeUpdate: jest.fn(async (values, options) => {
            events.push('before');
            expect(options.transaction).toBe(transaction);
          }),
          afterUpdate: jest.fn(async (values, options) => {
            events.push('after');
            expect(options.transaction).toBe(transaction);
          }),
        },
      });
      sequelize.query.mockResolvedValue(updateResult);
      const values = { name: 'Updated' };
      const options = { where: { id: 5 }, transaction };

      await expect(MutableUser.update(values, options)).resolves.toBe(updateResult);

      expect(events).toEqual(['before', 'after']);
      expect(sequelize.query).toHaveBeenCalledWith(
        'UPDATE mutable_users SET name = ? WHERE id = ?',
        ['Updated', 5],
        options
      );
    });

    test('update converts query and hook errors to DatabaseError', async () => {
      const MutableUser = sequelize.define('MutableUser', {
        name: DataTypes.STRING(40),
      }, { tableName: 'mutable_users' });
      sequelize.query.mockRejectedValue(new Error('update failed'));

      await expect(MutableUser.update({ name: 'Updated' }, { where: { id: 5 } }))
        .rejects.toThrow('Error al actualizar en mutable_users: update failed');

      const HookErrorUser = sequelize.define('HookErrorUser', {
        name: DataTypes.STRING(40),
      }, {
        tableName: 'hook_error_users',
        hooks: { beforeUpdate: jest.fn().mockRejectedValue(new Error('hook failed')) },
      });
      await expect(HookErrorUser.update({ name: 'Updated' }, { where: { id: 5 } }))
        .rejects.toThrow('Error al actualizar en hook_error_users: hook failed');
    });

    test('destroy runs hooks in order, passes options and returns query result', async () => {
      const events = [];
      const transaction = { id: 'tx-destroy' };
      const deleteResult = { rowsAffected: 1 };
      const RemovableUser = sequelize.define('RemovableUser', {
        name: DataTypes.STRING(40),
      }, {
        tableName: 'removable_users',
        hooks: {
          beforeDestroy: jest.fn(async (options) => {
            events.push('before');
            expect(options.transaction).toBe(transaction);
          }),
          afterDestroy: jest.fn(async (options) => {
            events.push('after');
            expect(options.transaction).toBe(transaction);
          }),
        },
      });
      sequelize.query.mockResolvedValue(deleteResult);
      const options = { where: { id: 9 }, transaction };

      await expect(RemovableUser.destroy(options)).resolves.toBe(deleteResult);

      expect(events).toEqual(['before', 'after']);
      expect(sequelize.query).toHaveBeenCalledWith(
        'DELETE FROM removable_users WHERE id = ?',
        [9],
        options
      );
    });

    test('destroy convierte errores de query y hooks a DatabaseError', async () => {
      const RemovableUser = sequelize.define('RemovableUser', {
        name: DataTypes.STRING(40),
      }, { tableName: 'removable_users' });
      sequelize.query.mockRejectedValue(new Error('delete failed'));

      await expect(RemovableUser.destroy({ where: { id: 9 } }))
        .rejects.toThrow('Error al eliminar en removable_users: delete failed');

      const HookErrorUser = sequelize.define('HookErrorUser', {
        name: DataTypes.STRING(40),
      }, {
        tableName: 'hook_error_users',
        hooks: { beforeDestroy: jest.fn().mockRejectedValue(new Error('hook failed')) },
      });
      await expect(HookErrorUser.destroy({ where: { id: 9 } }))
        .rejects.toThrow('Error al eliminar en hook_error_users: hook failed');
    });
  });
});
