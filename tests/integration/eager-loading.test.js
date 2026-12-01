import { Sequelize } from '../../src/index.js';
import { DataTypes } from '../../src/core/data-types.js';

describe('Integration - Eager Loading (JOINs)', () => {
  const versions = [
    { name: 'Firebird 2.5', port: 3053, db: '/firebird/data/employee.fdb' },
    { name: 'Firebird 3.0', port: 3050, db: '/var/lib/firebird/data/employee.fdb' },
  ];

  for (const version of versions) {
    const testTimeout = version.name === 'Firebird 2.5' ? 30000 : 10000;

    describe(`Backend: ${version.name}`, () => {
      let sequelize;

      beforeAll(async () => {
        sequelize = new Sequelize({
          host: 'localhost',
          port: version.port,
          database: version.db,
          user: 'SYSDBA',
          password: 'masterkey',
        });
        await sequelize.init();
      });

      afterAll(async () => {
        await sequelize.close();
      });

      test('HasMany - Debe realizar JOIN automático al usar include', async () => {
        jest.setTimeout(testTimeout);
        const suffix = Date.now();
        const usersTable = `users_${suffix}`;
        const postsTable = `posts_${suffix}`;

        await sequelize.query(`CREATE TABLE ${usersTable} (id INTEGER PRIMARY KEY, name VARCHAR(50))`);
        await sequelize.query(`CREATE TABLE ${postsTable} (id INTEGER PRIMARY KEY, user_id INTEGER, title VARCHAR(100))`);

        const User = sequelize.define('User', { id: DataTypes.INTEGER, name: DataTypes.STRING() }, { tableName: usersTable });
        const Post = sequelize.define('Post', { id: DataTypes.INTEGER, user_id: DataTypes.INTEGER, title: DataTypes.STRING() }, { tableName: postsTable });

        User.hasMany(Post, { foreignKey: 'user_id', as: 'posts' });

        await sequelize.query(`INSERT INTO ${usersTable} (id, name) VALUES (1, 'Pisco')`);
        await sequelize.query(`INSERT INTO ${postsTable} (id, user_id, title) VALUES (101, 1, 'Hola Mundo')`);

        const users = await User.findAll({
          include: [Post]
        });

        expect(users.length).toBe(1);
        expect(users[0].NAME).toBe('Pisco');
        expect(users[0].posts).toBeDefined();
        expect(users[0].posts[0].title).toBe('Hola Mundo');

        await sequelize.query(`DROP TABLE ${postsTable}`);
        await sequelize.query(`DROP TABLE ${usersTable}`);
      });

      test('BelongsTo - Debe realizar JOIN inverso (FK en origen)', async () => {
        jest.setTimeout(testTimeout);
        const suffix = Date.now();
        const authorsTable = `authors_${suffix}`;
        const booksTable = `books_${suffix}`;

        await sequelize.query(`CREATE TABLE ${authorsTable} (id INTEGER PRIMARY KEY, name VARCHAR(50))`);
        await sequelize.query(`CREATE TABLE ${booksTable} (id INTEGER PRIMARY KEY, author_id INTEGER, title VARCHAR(100))`);

        const Author = sequelize.define('Author', { id: DataTypes.INTEGER, name: DataTypes.STRING() }, { tableName: authorsTable });
        const Book = sequelize.define('Book', { id: DataTypes.INTEGER, author_id: DataTypes.INTEGER, title: DataTypes.STRING() }, { tableName: booksTable });

        // FK en la tabla Book (origen) -> BelongsTo
        Book.belongsTo(Author, { foreignKey: 'author_id', as: 'author' });

        await sequelize.query(`INSERT INTO ${authorsTable} (id, name) VALUES (1, 'Gabriel')`);
        await sequelize.query(`INSERT INTO ${booksTable} (id, author_id, title) VALUES (101, 1, 'Cien Años')`);

        const books = await Book.findAll({
          include: [Author]
        });

        expect(books.length).toBe(1);
        expect(books[0].TITLE).toBe('Cien Años');
        expect(books[0].author).toBeDefined();
        expect(books[0].author.NAME).toBe('Gabriel');

        await sequelize.query(`DROP TABLE ${booksTable}`);
        await sequelize.query(`DROP TABLE ${authorsTable}`);
      });

      test('HasOne - Debe realizar JOIN 1:1', async () => {
        jest.setTimeout(testTimeout);
        const suffix = Date.now();
        const profilesTable = `profiles_${suffix}`;
        const accountsTable = `accounts_${suffix}`;

        // HasOne: FK en target (Profile). Profile necesita account_id
        await sequelize.query(`CREATE TABLE ${profilesTable} (id INTEGER PRIMARY KEY, account_id INTEGER, bio VARCHAR(200))`);
        await sequelize.query(`CREATE TABLE ${accountsTable} (id INTEGER PRIMARY KEY, username VARCHAR(50))`);

        const Profile = sequelize.define('Profile', { id: DataTypes.INTEGER, account_id: DataTypes.INTEGER, bio: DataTypes.STRING() }, { tableName: profilesTable });
        const Account = sequelize.define('Account', { id: DataTypes.INTEGER, username: DataTypes.STRING() }, { tableName: accountsTable });

        // Account.hasOne(Profile) -> FK 'account_id' vive en Profile (target)
        Account.hasOne(Profile, { foreignKey: 'account_id', as: 'profile' });

        await sequelize.query(`INSERT INTO ${accountsTable} (id, username) VALUES (1, 'pisco_user')`);
        await sequelize.query(`INSERT INTO ${profilesTable} (id, account_id, bio) VALUES (1, 1, 'Bio de prueba')`);

        const accounts = await Account.findAll({
          include: [Profile]
        });

        expect(accounts.length).toBe(1);
        expect(accounts[0].USERNAME).toBe('pisco_user');
        expect(accounts[0].profile).toBeDefined();
        expect(accounts[0].profile.BIO).toBe('Bio de prueba');

        await sequelize.query(`DROP TABLE ${profilesTable}`);
        await sequelize.query(`DROP TABLE ${accountsTable}`);
      });

      test('BelongsToMany - Debe realizar JOIN a través de tabla intermedia', async () => {
        jest.setTimeout(testTimeout);
        const suffix = Date.now();
        const studentsTable = `students_${suffix}`;
        const coursesTable = `courses_${suffix}`;
        const enrollmentsTable = `enrollments_${suffix}`;

        await sequelize.query(`CREATE TABLE ${studentsTable} (id INTEGER PRIMARY KEY, name VARCHAR(50))`);
        await sequelize.query(`CREATE TABLE ${coursesTable} (id INTEGER PRIMARY KEY, title VARCHAR(100))`);
        // Tabla intermedia con FKs correctas
        await sequelize.query(`CREATE TABLE ${enrollmentsTable} (student_id INTEGER, course_id INTEGER, PRIMARY KEY (student_id, course_id))`);

        const Student = sequelize.define('Student', { id: DataTypes.INTEGER, name: DataTypes.STRING() }, { tableName: studentsTable });
        const Course = sequelize.define('Course', { id: DataTypes.INTEGER, title: DataTypes.STRING() }, { tableName: coursesTable });

        Student.belongsToMany(Course, { through: enrollmentsTable, foreignKey: 'student_id', otherKey: 'course_id', as: 'courses' });
        Course.belongsToMany(Student, { through: enrollmentsTable, foreignKey: 'course_id', otherKey: 'student_id', as: 'students' });

        await sequelize.query(`INSERT INTO ${studentsTable} (id, name) VALUES (1, 'Ana')`);
        // Firebird 2.5/3.0 no admiten INSERT ... VALUES con varios grupos.
        await sequelize.query(`INSERT INTO ${coursesTable} (id, title) VALUES (101, 'Matemáticas')`);
        await sequelize.query(`INSERT INTO ${coursesTable} (id, title) VALUES (102, 'Historia')`);
        await sequelize.query(`INSERT INTO ${enrollmentsTable} (student_id, course_id) VALUES (1, 101)`);
        await sequelize.query(`INSERT INTO ${enrollmentsTable} (student_id, course_id) VALUES (1, 102)`);

        const students = await Student.findAll({
          include: [Course]
        });

        expect(students.length).toBe(1);
        expect(students[0].NAME).toBe('Ana');
        expect(students[0].courses).toBeDefined();
        expect(students[0].courses.length).toBe(2);
        const titles = students[0].courses.map(c => c.TITLE).sort();
        expect(titles).toEqual(['Historia', 'Matemáticas']);

        const coursesFromAccessor = await students[0].getCourses();
        expect(coursesFromAccessor).toHaveLength(2);
        expect(coursesFromAccessor.map(course => course.title).sort()).toEqual(['Historia', 'Matemáticas']);
        expect(await students[0].hasCourses(coursesFromAccessor[0])).toBe(true);
        expect(await students[0].countCourses()).toBe(2);

        await students[0].setCourses([coursesFromAccessor[0]]);
        expect(await students[0].countCourses()).toBe(1);
        expect(await students[0].hasCourses(coursesFromAccessor[0])).toBe(true);
        expect(await students[0].hasCourses(coursesFromAccessor[1])).toBe(false);

        await sequelize.query(`DROP TABLE ${enrollmentsTable}`);
        await sequelize.query(`DROP TABLE ${coursesTable}`);
        await sequelize.query(`DROP TABLE ${studentsTable}`);
      });

      test('Include sin alias explícito - Debe resolver por targetModel', async () => {
        jest.setTimeout(testTimeout);
        const suffix = Date.now();
        const teamsTable = `teams_${suffix}`;
        const playersTable = `players_${suffix}`;

        await sequelize.query(`CREATE TABLE ${teamsTable} (id INTEGER PRIMARY KEY, name VARCHAR(50))`);
        await sequelize.query(`CREATE TABLE ${playersTable} (id INTEGER PRIMARY KEY, team_id INTEGER, name VARCHAR(50))`);

        const Team = sequelize.define('Team', { id: DataTypes.INTEGER, name: DataTypes.STRING() }, { tableName: teamsTable });
        const Player = sequelize.define('Player', { id: DataTypes.INTEGER, team_id: DataTypes.INTEGER, name: DataTypes.STRING() }, { tableName: playersTable });

        Team.hasMany(Player, { foreignKey: 'team_id' }); // sin 'as' -> alias por defecto 'players'

        await sequelize.query(`INSERT INTO ${teamsTable} (id, name) VALUES (1, 'Equipo A')`);
        await sequelize.query(`INSERT INTO ${playersTable} (id, team_id, name) VALUES (1, 1, 'Jugador 1')`);
        await sequelize.query(`INSERT INTO ${playersTable} (id, team_id, name) VALUES (2, 1, 'Jugador 2')`);

        const teams = await Team.findAll({
          include: [Player] // pasar el modelo, no { model: Player, as: 'players' }
        });

        expect(teams.length).toBe(1);
        expect(teams[0].NAME).toBe('Equipo A');
        expect(teams[0].players).toBeDefined();
        expect(teams[0].players.length).toBe(2);

        await sequelize.query(`DROP TABLE ${playersTable}`);
        await sequelize.query(`DROP TABLE ${teamsTable}`);
      });
    });
  }
});