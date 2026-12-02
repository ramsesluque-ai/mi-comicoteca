# Centralización Maestro — preparación no publicada (02/12/2026)

Fuente exacta: `20ce4fb0a0ae7ea71eacea787dd4fea8ab00d907`. Índice: 160.472 ejemplares, 337 editoriales, 5.459 series. El manifiesto de Git consta de 359 archivos (355 fragmentos editoriales, índice, incorporaciones manuales, archivo de novedades y overrides), 93.268.784 bytes.

La migración `20261202184801_mc_master_private_verified_source_staging.sql` está aplicada en Supabase MI COMICTECA. Esquema privado `mc_master_stage`: sin permisos para anon/authenticated/service_role, RLS en las tres tablas. Se conserva texto original, SHA Git y tamaño de bytes, sin fusionar variantes ni cambiar IDs. Las primeras 17 fuentes están cargadas: 46 fichas editoriales, 90 incorporaciones manuales, 73 novedades archivadas, 20 overrides y el índice.

## Importación reproducible
Desde el repositorio oficial, comprobar el inventario exacto:
```sh
python3 scripts/stage_master_snapshot.py --commit 20ce4fb0a0ae7ea71eacea787dd4fea8ab00d907
```
Si los recuentos concilian, usar una conexión PostgreSQL autorizada, configurada fuera del código, con `psql -X -v ON_ERROR_STOP=1`. El comando `--emit-sql` emite SQL exclusivamente para staging; se puede limitar por `--path` y reejecutar idempotentemente. No registrar contraseñas ni claves ni volcar colecciones personales.

La carga por conectores puede avanzar por tandas con `expected_files LEFT JOIN loaded_files`. No declarar completa hasta 359/359, validar recuentos reales por editorial, IDs repetidos/variantes y preparar lectura central preservando todas las fichas y contribuciones. Mantener `CENTRAL_MASTER_APPROVED=false` hasta conciliación y validación funcional en micomicteca.es. Las tablas de producción y las 16.523 fichas históricas NO son destino de la carga. No migrar privadas ni modificar pagos.

## Copias de seguridad
La sincronización y los tombstones no son una copia independiente. Pendiente configurar un destino cifrado fuera del proyecto, exportar base y objetos privados reales y ensayar restauración aislada. No subir datos de clientes o credenciales a GitHub.
