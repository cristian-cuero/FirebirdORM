# Migraciones de FirebirdORM

Una migración es un archivo versionado que describe un cambio en la estructura de la base de datos: crear una tabla, agregar una columna o crear un índice, por ejemplo.

Las migraciones son útiles cuando el equipo necesita que los cambios de esquema sean repetibles y estén guardados en el control de versiones.

> **Precaución:** no confundas definir un modelo con ejecutar una migración. `sequelize.define()` describe cómo el código representa una tabla; una migración modifica el esquema físico de Firebird.

## Antes de utilizar migraciones

- Haz una copia de seguridad de la base de datos.
- Prueba el cambio en una base separada.
- Revisa el DDL que se va a ejecutar.
- Comprueba compatibilidad con la versión concreta de Firebird.
- Define cómo revertir el cambio y qué datos podrían verse afectados.

## Estado de esta funcionalidad

El repositorio contiene componentes de migraciones y una guía inicial, pero no debes asumir que todas las operaciones DDL, la CLI o todos los escenarios de rollback están validados para cada versión de Firebird. Comprueba los exports, scripts y pruebas de la versión que estás utilizando antes de incorporar migraciones a un despliegue.

Esta guía no presenta un comando CLI como disponible si no está confirmado por el paquete instalado.

## Concepto de una migración

Una migración normalmente contiene dos operaciones:

- `up`: aplica el cambio.
- `down`: intenta revertirlo.

Ejemplo conceptual:

```javascript
export default {
  async up(queryInterface) {
    // Crear o modificar el esquema usando los métodos
    // que estén disponibles en la versión instalada.
  },

  async down(queryInterface) {
    // Revertir el cambio de forma segura.
  }
};
```

La forma exacta de exportar y registrar migraciones depende de la API de migraciones disponible en la versión del proyecto. Consulta la implementación y los tests antes de copiar este esquema como código ejecutable.

## QueryInterface

El repositorio contempla una interfaz para operaciones de definición de esquema. Entre las operaciones documentadas se encuentran:

- Crear y eliminar tablas.
- Agregar y eliminar columnas.
- Renombrar tablas o columnas.
- Crear y eliminar índices.
- Agregar y eliminar restricciones.

No todas estas operaciones tienen necesariamente el mismo soporte por versión de Firebird. Verifica la firma real de cada método y su prueba correspondiente.

## Recomendación para bases heredadas

Si estás conectando FirebirdORM a una base existente de VB6 u otro sistema:

1. No ejecutes migraciones para “crear” tablas que ya existen.
2. Primero define modelos que reflejen el DDL actual.
3. Compara consultas de lectura con el sistema legado.
4. Diseña migraciones solo cuando exista una necesidad concreta de cambiar el esquema.
5. Ejecuta cambios DDL en una copia y conserva respaldo antes de aplicarlos en producción.
