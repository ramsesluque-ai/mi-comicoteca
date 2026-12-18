# Enriquecimiento por colección

Se necesita Python 3.10 o posterior, lxml, Pillow, curl y Node.js 18 o posterior. Ejecutar desde la raíz del proyecto. Mantener la caché, las entradas de cuenta y las propuestas fuera del repositorio y del sitio público.

## Identificación

El diccionario RULES contiene las cabeceras contrastadas. Normaliza Fórum y Planeta DeAgostini para la búsqueda, los acentos, la puntuación y los volúmenes romanos. No cambia la cabecera personal. Para ampliar el diccionario hay que contrastar editorial, cabecera, volumen y año con la fuente. No se admiten etapas desconocidas, especiales por coincidencia parcial ni variantes alfanuméricas.

Cuando faltan el volumen y el año, se exigen tres números consecutivos verificados de la misma serie. Cada número tiene que existir en su propia página. La secuencia no permite deducir portadas ni créditos. Los números 1 a 98 de Conan sin edición explícita quedan apartados. La nueva edición se reconoce por su cabecera o por el año 1998.

Universo Marvel aporta datos de la edición española. Marvex completa los créditos de historieta solo con número, mes, serie, volumen y año de inicio coincidentes. Tebeosfera distingue las funciones de cada autor. Se comprueban dominio, nombre de imagen, decodificación, dimensiones y duplicados. Una excepción visual queda vinculada al hash del fichero. Las imágenes se enlazan, la caché de comprobación no se publica.

## Colección privada

La entrada JSON contiene pares de grupo y números. El grupo incluye editorial, cabecera, volumen, etapa y año de inicio. Los números se separan con la barra vertical. Un ejemplo de entrada sería el siguiente.

```json
[[["Fórum","La Patrulla X","","",""],"11|12|13"]]
```

```sh
python scripts/series/catalog.py private "$GRUPOS" --cache "$CACHE" --fetch > "$PROPUESTAS"
python scripts/series/test_catalog.py
```

Sin --fetch se reutilizan exclusivamente los datos locales. Cada fila de salida contiene grupo, número, campos, créditos, enlace de portada y fuente. Las páginas ausentes o que no coinciden no producen propuesta.

El módulo private-pass.cjs devuelve SQL para un ejecutor administrativo de confianza. Recibe el UUID del titular autenticado y hasta 100 propuestas producidas por el proceso local. No exponerlo al navegador ni aceptar propuestas enviadas por clientes. El tercer parámetro es false de forma predeterminada y devuelve un recuento sin cambios. Revisar el resultado antes de aplicar el mismo lote con true. Este pase se limita a ejemplares propios sin portada y sin identificación previa por ISBN o GCD. No toca la lista de deseos, rechaza cambios concurrentes y comprueba que la función de contribución automática no genere una ficha del Maestro. Revisar los recuentos, la ausencia de cambios inesperados y repetir la simulación. Para un origen externo nuevo hay que validar también el dominio en el módulo.

## Preparación del Maestro

Usar una exportación independiente del catálogo público con las fichas bibliográficas y su id. No utilizar registros privados. El modo siguiente solo genera propuestas y no contiene conexión de escritura al Maestro.

```sh
python scripts/series/catalog.py master-preview "$CATALOGO" --cache "$CACHE" --fetch > "$REVISION"
```

Cada propuesta conserva la edición y la procedencia. Revisar los valores ausentes y las discrepancias antes de implementar una escritura pública. Los créditos de la propuesta se combinan por función. Un resultado sin imagen puede aportar datos y uno sin créditos puede aportar imagen. El catálogo de reglas es parcial. Los números fuera de estas series requieren otra equivalencia contrastada.

## Botón Buscar portada y datos

El motor de la ficha, Colecciones y Portadas llama a series-sources.js. El lector compara la edición y solo envía al servidor el identificador público de la regla y el número. La función series-lookup exige una sesión válida. Su caché es independiente de las fichas del Maestro. Las reglas de Marvex incluyen series que se consultan directamente desde el botón. Un número sin regla conserva la búsqueda general del catálogo.

Después de cambiar las reglas, ejecutar python scripts/series/export_rules.py desde la raíz y publicar los dos archivos de reglas con el lector y la aplicación. La función de Supabase requiere verificación JWT. Las pruebas se ejecutan con node --test tests/*.test.cjs y python scripts/series/test_catalog.py.
