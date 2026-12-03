# Transacciones en FirebirdORM

Una transacción agrupa varias operaciones para que se confirmen juntas o se reviertan juntas.

Ejemplo: registrar un pago y actualizar el saldo asociado. Si falla una de las operaciones, normalmente no quieres guardar solo una parte del proceso.

## 1. Iniciar una transacción

```javascript
import { Transaction } from '@cristian_cuero/firebird-orm';

const tx = await Transaction.start(sequelize);
```

La instancia `sequelize` debe estar inicializada antes de iniciar la transacción.

## 2. Ejecutar operaciones dentro de ella

Pasa el objeto `transaction` en las opciones de cada operación:

```javascript
await Abono.create({
  contrato: 'PA000123',
  valor: 50000
}, {
  transaction: tx
});

await Contrato.update(
  { saldo: 150000 },
  {
    where: { idContrato: 'PA000123' },
    transaction: tx
  }
);

await sequelize.queryRaw(
  'INSERT INTO TBLLOG (ACCION) VALUES (?)',
  {
    replacements: ['REGISTRO DE ABONO'],
    transaction: tx
  }
);
```

**Importante:** todas las operaciones que deban pertenecer a la transacción deben recibir la misma instancia `tx`. No basta con haber creado una transacción si luego ejecutas consultas sin pasarla.

## 3. Confirmar con commit

Cuando todas las operaciones terminan correctamente:

```javascript
await tx.commit();
```

El servidor confirma los cambios realizados dentro de esa transacción.

## 4. Revertir con rollback

Si ocurre un error antes de confirmar:

```javascript
await tx.rollback();
```

El servidor revierte los cambios de esa transacción que todavía no se hayan confirmado.

## 5. Patrón recomendado

```javascript
const tx = await Transaction.start(sequelize);

try {
  await Abono.create(datosAbono, { transaction: tx });

  await Contrato.update(
    datosSaldo,
    { where: { idContrato }, transaction: tx }
  );

  await tx.commit();
} catch (error) {
  try {
    await tx.rollback();
  } catch (rollbackError) {
    // Registra también el error del rollback.
    console.error('Error durante rollback:', rollbackError);
  }

  throw error;
}
```

No intentes continuar utilizando una transacción después de ejecutar `commit()` o `rollback()`.

## 6. SQL nativo dentro de una transacción

Las consultas SQL nativas también deben recibir la transacción:

```javascript
await sequelize.queryRaw(
  'UPDATE TBLCAJA SET SALDO = SALDO - ? WHERE IDCAJA = ?',
  {
    replacements: [1000, 1],
    transaction: tx
  }
);
```

Los valores deben seguir enviándose mediante parámetros.

## 7. Errores y concurrencia

Firebird puede rechazar una operación por conflictos de concurrencia, deadlocks, restricciones o errores de datos. Cuando esto ocurra:

- Registra el error original.
- Revierte la transacción si sigue activa.
- No reintentes automáticamente cualquier error.
- Si implementas reintentos para errores transitorios, repite la unidad completa de trabajo desde una transacción nueva.
- Asegúrate de que la operación sea segura frente a reintentos para no duplicar pagos u otros efectos.

## 8. Pruebas recomendadas

Antes de usar transacciones en producción, prueba en una base separada:

1. Dos INSERT dentro de una transacción y luego COMMIT.
2. INSERT y UPDATE seguidos de ROLLBACK.
3. Error en la segunda operación y verificación de que la primera no quedó confirmada.
4. SQL nativo y operaciones de modelo compartiendo la misma transacción.
5. Uso concurrente de varias transacciones.

El comportamiento de aislamiento y las opciones disponibles pueden variar con la versión de Firebird y la configuración. No asumas un nivel de aislamiento concreto sin verificar la implementación actual.
