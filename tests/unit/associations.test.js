import { Sequelize } from '../../src/index.js';
import { DataTypes } from '../../src/core/data-types.js';
import { HasMany } from '../../src/core/associations/has-many.js';
import { BelongsToMany } from '../../src/core/associations/belongs-to-many.js';
import { HasOne } from '../../src/core/associations/has-one.js';

describe('Verification Phase 4 - Associations', () => {
  const sequelize = new Sequelize({});

  beforeEach(() => {
    sequelize.query = jest.fn().mockResolvedValue([]);
  });

  test('Debe registrar correctamente una relación HasMany', () => {
    // 1. Definir dos modelos
    const User = sequelize.define('User', { name: DataTypes.STRING() });
    const Post = sequelize.define('Post', { title: DataTypes.STRING() });

    // 2. Definir la relación
    User.hasMany(Post, { foreignKey: 'userId' });

    // 3. Verificar que la asociación quedó registrada (usando alias 'posts' por defecto)
    const assoc = User.associations.get('posts');
    expect(assoc).toBeDefined();
    expect(assoc).toBeInstanceOf(HasMany);
    expect(assoc.foreignKey).toBe('userId');
  });

  test('HasOne marca FK en target y usa alias singular predeterminado', () => {
    const Account = sequelize.define('Account', { id: DataTypes.INTEGER });
    const Profile = sequelize.define('Profile', { id: DataTypes.INTEGER, accountId: DataTypes.INTEGER });

    Account.hasOne(Profile, { foreignKey: 'accountId' });

    const association = Account.associations.get('profile');
    expect(association).toBeInstanceOf(HasOne);
    expect(association.isForeignKeyOnTarget()).toBe(true);
    expect(association.getDefaultAlias()).toBe('profile');
  });

  test('BelongsToMany debe ser una asociación de colección', () => {
    const Student = sequelize.define('Student', { name: DataTypes.STRING() });
    const Course = sequelize.define('Course', { title: DataTypes.STRING() });

    Student.belongsToMany(Course, {
      through: 'enrollments',
      as: 'courses',
    });

    const association = Student.associations.get('courses');
    expect(association).toBeInstanceOf(BelongsToMany);
    expect(association.isCollection()).toBe(true);
  });

  test('HasMany get y add usan el alias explícito y la clave fuente', async () => {
    const User = sequelize.define('User', { id: DataTypes.INTEGER, name: DataTypes.STRING() });
    const Post = sequelize.define('Post', { id: DataTypes.INTEGER, user_id: DataTypes.INTEGER, title: DataTypes.STRING() });
    const user = new User({ id: 42, name: 'Ana' });
    const findAll = jest.spyOn(Post, 'findAll').mockResolvedValue([]);
    const createdPost = new Post({ id: 9 });
    createdPost.save = jest.fn().mockResolvedValue(createdPost);
    const create = jest.spyOn(Post, 'create').mockResolvedValue(createdPost);

    User.hasMany(Post, { foreignKey: 'user_id', as: 'posts' });

    expect(typeof user.getPosts).toBe('function');
    expect(typeof user.addPosts).toBe('function');

    const options = { transaction: { id: 'tx-assoc' } };
    await user.getPosts(options);
    expect(findAll).toHaveBeenCalledWith({ where: { user_id: 42 }, ...options });

    const postValues = { title: 'Firebird' };
    await user.addPosts(postValues, options);
    expect(create).toHaveBeenCalledWith({ title: 'Firebird' }, options);
    expect(createdPost.user_id).toBe(42);
    expect(createdPost.save).toHaveBeenCalledWith(options);
  });

  test('HasMany add actualiza y guarda instancias destino existentes', async () => {
    const User = sequelize.define('User', { id: DataTypes.INTEGER });
    const Post = sequelize.define('Post', { id: DataTypes.INTEGER, user_id: DataTypes.INTEGER });
    const user = new User({ id: 17 });
    const post = new Post({ id: 5, user_id: 2 });
    post.save = jest.fn().mockResolvedValue(post);

    User.hasMany(Post, { foreignKey: 'user_id', as: 'posts' });

    await user.addPosts(post);

    expect(post.user_id).toBe(17);
    expect(post.save).toHaveBeenCalledWith({});
  });

  test('BelongsToMany get consulta la tabla intermedia y devuelve instancias destino', async () => {
    const Student = sequelize.define('Student', { id: DataTypes.INTEGER });
    const Course = sequelize.define('Course', { id: DataTypes.INTEGER, title: DataTypes.STRING() });
    const student = new Student({ id: 17 });
    const transaction = { id: 'tx-btm-get' };
    sequelize.query = jest.fn().mockResolvedValue([
      { id: 4, title: 'Bases de datos' },
    ]);
    Student.belongsToMany(Course, {
      through: 'student_courses',
      foreignKey: 'student_id',
      otherKey: 'course_id',
      as: 'courses',
    });

    const courses = await student.getCourses({ transaction });

    expect(sequelize.query).toHaveBeenCalledWith(
      'SELECT courses.* FROM courses INNER JOIN student_courses ON courses.id = student_courses.course_id WHERE student_courses.student_id = ?',
      [17],
      { transaction }
    );
    expect(courses).toHaveLength(1);
    expect(courses[0]).toBeInstanceOf(Course);
    expect(courses[0].title).toBe('Bases de datos');
  });

  test('BelongsToMany add inserta relación en la tabla intermedia', async () => {
    const Student = sequelize.define('Student', { id: DataTypes.INTEGER });
    const Course = sequelize.define('Course', { id: DataTypes.INTEGER, title: DataTypes.STRING() });
    const student = new Student({ id: 17 });
    const course = new Course({ id: 4, title: 'Bases de datos' });
    sequelize.query = jest.fn().mockResolvedValue([]);
    Student.belongsToMany(Course, {
      through: 'student_courses',
      foreignKey: 'student_id',
      otherKey: 'course_id',
      as: 'courses',
    });

    await student.addCourses(course, { transaction: { id: 'tx-add' } });

    expect(sequelize.query).toHaveBeenCalledWith(
      'INSERT INTO student_courses (student_id, course_id) VALUES (?, ?)',
      [17, 4],
      { transaction: { id: 'tx-add' } }
    );
  });

  test('BelongsToMany add crea destino si recibe datos y luego inserta relación', async () => {
    const Student = sequelize.define('Student', { id: DataTypes.INTEGER });
    const Course = sequelize.define('Course', { id: DataTypes.INTEGER, title: DataTypes.STRING() });
    const student = new Student({ id: 17 });
    const create = jest.spyOn(Course, 'create').mockResolvedValue(new Course({ id: 8, title: 'SQL' }));
    sequelize.query = jest.fn().mockResolvedValue([]);
    Student.belongsToMany(Course, {
      through: 'student_courses',
      foreignKey: 'student_id',
      otherKey: 'course_id',
      as: 'courses',
    });
    const options = { transaction: { id: 'tx-add-new' } };

    await student.addCourses({ title: 'SQL' }, options);

    expect(create).toHaveBeenCalledWith({ title: 'SQL' }, options);
    expect(sequelize.query).toHaveBeenCalledWith(
      'INSERT INTO student_courses (student_id, course_id) VALUES (?, ?)',
      [17, 8],
      options
    );
  });

  test('BelongsToMany add usa tabla through definida como modelo', async () => {
    const Student = sequelize.define('Student', { id: DataTypes.INTEGER });
    const Course = sequelize.define('Course', { id: DataTypes.INTEGER });
    const Enrollment = sequelize.define('Enrollment', { student_id: DataTypes.INTEGER, course_id: DataTypes.INTEGER }, { tableName: 'enrollments' });
    const student = new Student({ id: 3 });
    const course = new Course({ id: 6 });
    sequelize.query = jest.fn().mockResolvedValue([]);
    Student.belongsToMany(Course, {
      through: Enrollment,
      foreignKey: 'student_id',
      otherKey: 'course_id',
      as: 'courses',
    });

    await student.addCourses(course);

    expect(sequelize.query).toHaveBeenCalledWith(
      'INSERT INTO enrollments (student_id, course_id) VALUES (?, ?)',
      [3, 6],
      {}
    );
  });

  test('BelongsToMany has comprueba la relación en la tabla intermedia', async () => {
    const Student = sequelize.define('Student', { id: DataTypes.INTEGER });
    const Course = sequelize.define('Course', { id: DataTypes.INTEGER });
    const student = new Student({ id: 12 });
    const course = new Course({ id: 5 });
    sequelize.query = jest.fn().mockResolvedValue([{ '1': 1 }]);
    Student.belongsToMany(Course, {
      through: 'student_courses', foreignKey: 'student_id', otherKey: 'course_id', as: 'courses',
    });

    await expect(student.hasCourses(course, { transaction: { id: 'tx-has' } })).resolves.toBe(true);
    expect(sequelize.query).toHaveBeenCalledWith(
      'SELECT 1 FROM student_courses WHERE student_id = ? AND course_id = ?',
      [12, 5],
      { transaction: { id: 'tx-has' } }
    );
  });

  test('BelongsToMany count consulta el número de filas de la tabla intermedia', async () => {
    const Student = sequelize.define('Student', { id: DataTypes.INTEGER });
    const Course = sequelize.define('Course', { id: DataTypes.INTEGER });
    const student = new Student({ id: 12 });
    sequelize.query = jest.fn().mockResolvedValue([{ COUNT: '3' }]);
    Student.belongsToMany(Course, {
      through: 'student_courses', foreignKey: 'student_id', otherKey: 'course_id', as: 'courses',
    });

    await expect(student.countCourses({ transaction: { id: 'tx-count' } })).resolves.toBe(3);
    expect(sequelize.query).toHaveBeenCalledWith(
      'SELECT COUNT(*) AS CNT FROM student_courses WHERE student_id = ?',
      [12],
      { transaction: { id: 'tx-count' } }
    );
  });

  test('BelongsToMany set reemplaza las relaciones por filas en la tabla intermedia', async () => {
    const Student = sequelize.define('Student', { id: DataTypes.INTEGER });
    const Course = sequelize.define('Course', { id: DataTypes.INTEGER, title: DataTypes.STRING() });
    const student = new Student({ id: 12 });
    const existing = new Course({ id: 8, title: 'Existente' });
    const next = new Course({ id: 9, title: 'Nuevo' });
    const transaction = { id: 'tx-set' };
    sequelize.query = jest.fn().mockResolvedValue([]);
    Student.belongsToMany(Course, {
      through: 'student_courses', foreignKey: 'student_id', otherKey: 'course_id', as: 'courses',
    });
    const add = jest.spyOn(student, 'addCourses').mockResolvedValue(undefined);

    await student.setCourses([next], { transaction });

    expect(sequelize.query).toHaveBeenCalledWith(
      'DELETE FROM student_courses WHERE student_id = ?',
      [12],
      { transaction }
    );
    expect(add).toHaveBeenCalledWith([next], { transaction });
  });

  test('BelongsToMany get acepta un modelo through', async () => {
    const Student = sequelize.define('Student', { id: DataTypes.INTEGER });
    const Course = sequelize.define('Course', { id: DataTypes.INTEGER });
    const Enrollment = sequelize.define('Enrollment', { student_id: DataTypes.INTEGER, course_id: DataTypes.INTEGER }, { tableName: 'enrollments' });
    const student = new Student({ id: 7 });
    sequelize.query = jest.fn().mockResolvedValue([]);
    Student.belongsToMany(Course, {
      through: Enrollment,
      foreignKey: 'student_id',
      otherKey: 'course_id',
      as: 'courses',
    });

    await student.getCourses();

    expect(sequelize.query).toHaveBeenCalledWith(
      'SELECT courses.* FROM courses INNER JOIN enrollments ON courses.id = enrollments.course_id WHERE enrollments.student_id = ?',
      [7],
      {}
    );
  });

  test('alias explícito admite nombres irregulares, por ejemplo aviones', () => {
    const User = sequelize.define('User', { id: DataTypes.INTEGER });
    const Avion = sequelize.define('Avion', { id: DataTypes.INTEGER, user_id: DataTypes.INTEGER });
    const user = new User({ id: 3 });

    User.hasMany(Avion, { foreignKey: 'user_id', as: 'aviones' });

    expect(typeof user.getAviones).toBe('function');
    expect(typeof user.addAviones).toBe('function');
  });

  test('Debe usar una clave foránea por defecto si no se especifica', () => {
    const Author = sequelize.define('Author', { name: DataTypes.STRING() });
    const Book = sequelize.define('Book', { title: DataTypes.STRING() });

    Author.hasMany(Book); // FK por defecto debería ser 'authorId'

    const assoc = Author.associations.get('books');
    expect(assoc.foreignKey).toBe('authorId');
  });
});
