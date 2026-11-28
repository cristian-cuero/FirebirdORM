/**
 * Debug parametrización node-firebird
 */
import { pool } from 'node-firebird';

const config = {
  host: '8.242.186.161',
  port: 3051,
  database: 'C:\\Users\\pisco\\Documents\\BDSERVCOORSERPARKII.FDB',
  user: 'SYSDBA',
  password: 'masterkey',
};

const p = pool(5, config);

async function testParams() {
  p.get((err, db) => {
    if (err) {
      console.error('Error getting conn:', err);
      return;
    }

    console.log('Conectado, probando queries...');

    // Test 1: Sin parámetros
    db.query('SELECT 1 AS test FROM RDB$DATABASE', [], (err, result) => {
      console.log('Test 1 (sin params):', err ? 'ERROR: ' + err.message : 'OK -> ' + JSON.stringify(result));

      // Test 2: Con parámetro ? en SELECT simple
      db.query('SELECT ? AS test_id FROM RDB$DATABASE', [42], (err, result) => {
        console.log('Test 2 (param ?):', err ? 'ERROR: ' + err.message : 'OK -> ' + JSON.stringify(result));

        // Test 3: Con CAST explícito
        db.query('SELECT CAST(? AS INTEGER) AS test_id FROM RDB$DATABASE', [42], (err, result) => {
          console.log('Test 3 (CAST):', err ? 'ERROR: ' + err.message : 'OK -> ' + JSON.stringify(result));

          // Test 4: Prepared statement style
          db.prepare('SELECT ? AS test_id FROM RDB$DATABASE', (err, stmt) => {
            if (err) {
              console.log('Test 4 (prepare) ERROR:', err.message);
            } else {
              stmt.execute([42], (err, result) => {
                console.log('Test 4 (prepare+execute):', err ? 'ERROR: ' + err.message : 'OK -> ' + JSON.stringify(result));
                stmt.free();

                // Test 5: Insert con params
                db.query('CREATE TABLE TMP_TEST_PARAMS (ID INTEGER, VAL VARCHAR(50))', [], (err) => {
                  if (err) console.log('Create table:', err.message);

                  db.query('INSERT INTO TMP_TEST_PARAMS (ID, VAL) VALUES (?, ?)', [1, 'hola'], (err, result) => {
                    console.log('Test 5 (INSERT params):', err ? 'ERROR: ' + err.message : 'OK');

                    db.query('SELECT * FROM TMP_TEST_PARAMS', [], (err, result) => {
                      console.log('Test 5b (SELECT):', err ? 'ERROR: ' + err.message : 'OK -> ' + JSON.stringify(result));

                      db.query('DROP TABLE TMP_TEST_PARAMS', [], () => {
                        db.detach();
                        p.destroy();
                        console.log('\nTests completados');
                      });
                    });
                  });
                });
              });
            }
          });
        });
      });
    });
  });
}

testParams();