# Geolocalización en Conce Barber Club

## Buscar una dirección escrita (dirección → mapa)

En **Mi negocio**, el campo Dirección dispone de **Buscar dirección en el mapa**.
Enter o terminar la edición con Tab/desenfoque también permite iniciar la búsqueda;
no se consulta por cada tecla ni se implementa autocompletado. Una coincidencia
actualiza el marcador y centra Leaflet con zoom mínimo 15; varias coincidencias
requieren elegir un botón de resultado. El texto escrito se conserva y el mensaje
identifica la coincidencia elegida. Sin coincidencias o ante errores, el punto anterior
se conserva. Se puede seleccionar otro punto en el mapa o pulsar **Confirmar punto
para esta dirección**. Al editar una dirección asociada a coordenadas, el guardado
se detiene hasta resolver o confirmar esa correspondencia.

`POST /api/lugartrabajo/buscar-direccion` recibe `{ "direccion": "Los Copihues, Concepción, Chile" }`
y devuelve `{ "resultados": [{ "direccion": "…", "latitud": -36.84, "longitud": -73.01 }] }`.
Reutiliza autenticación y roles de las rutas de lugares de trabajo; no escribe en la base.
Se mantienen el modelo LugarTrabajo y sus rutas POST/PUT, sin migraciones nuevas.
La selección del resultado utiliza el setter silencioso del mapa para evitar ciclos;
los cambios manuales siguen consultando la dirección aproximada y las respuestas
tardías se descartan cuando el usuario edita, cambia de punto o cancela.

Se reutiliza Nominatim `/search` con `GEOCODING_SEARCH_URL` configurable y
`GEOCODING_USER_AGENT` identificando Conce Barber Club. La preferencia mediante
`viewbox` favorece Concepción sin `bounded=1` ni restricciones de país; una dirección
explícita de otra zona sigue siendo válida. Hay hasta cinco coincidencias, caché en
memoria por 24 horas (también resultados vacíos, máximo 1000 consultas), timeout y
respeto de Retry-After. Búsquedas y consultas inversas comparten un limitador:
una sola consulta externa en curso y separación mínima de 1100 ms. Esto es por
proceso; varias réplicas requieren un limitador/caché común o un proveedor propio.

**Política del proveedor:** https://operations.osmfoundation.org/policies/nominatim/
Solo uso moderado iniciado por personas, máximo agregado de una petición por segundo,
sin autocompletado, con identificación y atribución OpenStreetMap. En producción,
configura un contacto público en User-Agent. Solo consulta direcciones públicas
del establecimiento: la búsqueda escrita transmite ese texto al proveedor; no envía
tokens, nombres de usuarios ni otros datos de la sesión.

### Comprobación en localhost

1. Iniciar el backend y frontend con la configuración habitual, sin ejecutar migraciones.
2. Iniciar sesión como barbero y abrir **Mi negocio → Editar lugar** (o crear un lugar).
3. Escribir una dirección y pulsar **Buscar dirección en el mapa** o Enter.
4. Elegir una coincidencia si hay varias, revisar el marcador y ajustarlo si hace falta.
5. Guardar y recargar para revisar dirección y coordenadas. Si no se encuentra la
   dirección, elegir/confirmar un punto manualmente antes de guardar.

Si la búsqueda recibe HTML en vez de JSON (por ejemplo, una ruta que el servidor
todavía no ha cargado), se muestra un aviso comprensible y se conservan dirección
y coordenadas. Puede confirmarse el punto manualmente si corresponde al lugar real.
Esto no equivale a una búsqueda sin coincidencias. El mismo manejo se aplica a la
consulta de dirección desde el punto; no se muestran errores internos de JSON.

Tras añadir rutas hay que reiniciar un backend ejecutado con `npm start`/`ts-node`,
pues ese comando no recarga el código. En la terminal del backend, detener con
Ctrl+C y ejecutar `npm.cmd run start:local` (usa `backend/.env`), luego recargar el
frontend. No ejecutar migraciones ni borrar datos para resolver este error.

Las pruebas automáticas de esta ampliación simulan Nominatim, las teselas y las API
de guardado: no envían direcciones reales, correos ni escrituras a PostgreSQL.
No se ha verificado una coincidencia real del proveedor para el ejemplo indicado.
Comandos: `node --test tests/forward-geocoding.test.cjs tests/reverse-geocoding.test.cjs`
desde backend; `playwright.address-search.config.mjs` desde Frontend, con servidor
de prueba en 127.0.0.1:4322 y TEST_EXTERNAL_SERVER=1. Resultados en output/address-search.

Resultado final de esta ampliación: **13/13 pruebas backend y 29/29 pruebas Chromium
aprobadas**, incluidos los tres temas a 390, 768 y 1366 px. TypeScript del backend y
de los módulos frontend afectados, y compilación Astro, aprobados. La primera corrida
de navegador tuvo 7 fallos: se adaptaron las pruebas a la confirmación manual ahora
obligatoria al cambiar una dirección y se corrigieron las esperas de carga del mapa
y el disparo por Tab. Esos resultados no se declaran aprobados; la corrida final
completa está en `output/address-search/results-verified.json`.

Verificación posterior del manejo de respuestas HTML: **31/31 pruebas Chromium
aprobadas**, incluidas dos regresiones que simulan HTML 404 en búsqueda y consulta
inversa. Conservan texto y punto, bloquean guardar una dirección cambiada hasta
confirmar y comprueban guardado/recarga con API simulada. Compilación Astro y tipos
de los módulos frontend aprobados. Evidencia: `output/address-search/results-html.json`.
Fue necesario detener el proceso del servidor de pruebas al finalizar porque su
apagado automático quedó esperando; no se detuvieron los servidores del usuario.
Estas pruebas no confirman la disponibilidad real de Nominatim ni actualizan un
backend ya iniciado con código anterior.

Los profesionales pueden guardar la ubicación de su establecimiento desde **Mi negocio**. El catálogo `/barberos` permite buscar desde la ubicación del navegador o desde un punto elegido manualmente, con radios de 1, 3, 5, 10 y 20 km. Se conservan el buscador, los órdenes existentes, las tarjetas, la lista y la paginación.

Al seleccionar o mover el punto del establecimiento, el formulario también propone una dirección mediante geocodificación inversa. La dirección sigue siendo editable y solo se guarda al confirmar el formulario. Esta ampliación no agrega dependencias ni necesita una migración adicional: basta reiniciar el backend y recargar el frontend.

## Dirección desde el mapa

Pulsa **Editar lugar** y elige un punto o arrastra el marcador. Tras una pausa breve, el campo **Dirección** se completa con la calle, número, sector y comuna que estén disponibles. Comprueba el resultado y corrígelo antes de guardar. Si ya tienes un punto registrado, **Buscar dirección del punto** permite consultar su dirección sin moverlo.

Cuando OpenStreetMap no informa un número, se muestra un aviso para que lo agregues; no se inventan numeraciones. Si no hay una calle identificable o falla la consulta, se conserva el texto anterior y puedes escribir la dirección manualmente. Mientras se consulta se deshabilita guardar; escribir manualmente cancela la consulta pendiente y permite guardar tu corrección. Cancelar la edición restaura los datos guardados. Las respuestas antiguas no reemplazan un punto más reciente ni tus cambios manuales.

Se usa **Nominatim**, sin clave ni pago para las pruebas locales. Es obligatorio respetar su [política de uso](https://operations.osmfoundation.org/policies/nominatim/): uso moderado, máximo global de una petición por segundo por aplicación, identificación, atribución y caché; no permite autocompletado ni consultas sistemáticas. La implementación está limitada al establecimiento de profesionales autenticados. No consulta direcciones del punto de búsqueda personal de los clientes.

El backend existente tiene un único proceso. Comparte un límite de una consulta externa cada 1100 ms entre todos los usuarios, impide solicitudes simultáneas y mantiene una caché en memoria de hasta 1000 resultados por 24 horas. También guarda resultados sin cobertura. Un exceso devuelve HTTP 429 sin reintentos automáticos; las respuestas 429/503 del proveedor activan una pausa de al menos un minuto y se respeta `Retry-After`. Hay un máximo de 30 solicitudes por minuto por cuenta y un tiempo de espera externo de 8 segundos. El navegador agrupa los movimientos rápidos para consultar únicamente el punto final.

**Antes de ejecutar varios procesos o réplicas**, debes compartir el límite y la caché mediante una pasarela o usar un proveedor propio. Los límites en memoria no se comparten entre procesos ni sobreviven a un reinicio. El servicio público comunitario tiene capacidad limitada y no garantiza disponibilidad. Consulta la [explicación oficial de la geocodificación inversa](https://nominatim.org/release-docs/latest/api/Reverse/): se devuelve información de un objeto cercano y puede corresponder a otra calle.

Variables opcionales en `backend/.env`:

```dotenv
GEOCODING_REVERSE_URL=https://nominatim.openstreetmap.org/reverse
GEOCODING_USER_AGENT=ConceBarberClub/1.0 (workplace address selection)
```

Los valores predeterminados permiten pruebas locales. En producción agrega una URL o correo de contacto público al identificador. La URL del servicio se puede cambiar al reiniciar sin modificar código. La consulta inversa envía solo las coordenadas del establecimiento y el idioma. La búsqueda nueva envía la dirección pública escrita del establecimiento. Ninguna de ellas envía tokens, nombres de usuarios ni correos de la sesión.

`POST /api/lugartrabajo/direccion` requiere sesión de barbero o administrador y un cuerpo JSON con `latitud` y `longitud` numéricas válidas. Devuelve `{ "direccion": "Calle 123, Concepción", "tieneNumero": true }` o una dirección nula cuando no hay cobertura. No escribe en PostgreSQL. La persistencia sigue usando las rutas de creación y edición existentes.

Pruebas de esta ampliación, sin tráfico real al proveedor: aprobaron 20 pruebas de backend (geolocalización y dirección), 19 de navegador (incluidas 2 existentes del panel), la compilación Astro y TypeScript del backend y de los módulos afectados. No se verificó una respuesta real del proveedor: la revisión automática de permisos bloqueó el envío de las coordenadas del establecimiento durante la consulta externa de prueba. Se verificaron respuestas correctas, falta de cobertura y errores mediante simulación.

```powershell
# Desde backend
node --test tests/reverse-geocoding.test.cjs tests/geolocation.test.cjs
# Desde Frontend
npx.cmd playwright test tests/geolocation.spec.ts tests/professional-panel.spec.ts --grep 'geolocation|mi-negocio|perfil, fotografía' --reporter=line
```

## Instalación y migración

Desde la raíz del proyecto, en PowerShell:

```powershell
cd Frontend
npm.cmd install
cd ../backend
npm.cmd install
npx.cmd prisma migrate status
npm.cmd run db:migrate
npm.cmd run prisma:generate
```

La migración nueva es `20261127220000_workplace_geolocation`. Agrega `latitud Float?` y `longitud Float?` a `LugarTrabajo`, con una restricción SQL para guardar un par completo y válido o dos valores nulos. No borra datos ni modifica relaciones. Los establecimientos históricos mantienen sus coordenadas nulas.

**Estado actual:** al incorporar la dirección desde el mapa, `prisma migrate status` confirmó que la base local está al día, incluida `20261127220000_workplace_geolocation`. No se ejecutaron migraciones en esta ampliación. La migración geográfica original también se verificó con una prueba PostgreSQL dentro de una transacción con reversión y un esquema temporal. `db:migrate` ejecuta `prisma migrate deploy` y aplica todas las migraciones pendientes; revisa el estado antes de ejecutarlo en otra instalación. No uses `prisma migrate reset`.

Reinicia el backend después de migrar y generar Prisma Client. En Windows, detén primero el proceso del backend si Prisma informa que `query_engine-windows.dll.node` está en uso. Las dependencias añadidas al frontend son `leaflet` 1.9.4 y `@types/leaflet` 1.9.0 para desarrollo; no se agregaron dependencias al backend.

## Ejecutar en localhost

Con PostgreSQL disponible y `backend/.env` configurado para tu instalación, usa dos terminales:

```powershell
# Terminal 1, desde la raíz
cd backend
npm.cmd run start:local
```

```powershell
# Terminal 2, desde la raíz
cd Frontend
npm.cmd run dev
```

Abre `http://localhost:3000`. La URL de API predeterminada es `http://localhost:3001/api`; puedes ajustarla con `PUBLIC_API_URL` en el frontend. El origen del frontend debe estar permitido por la configuración CORS existente del backend.

La Geolocation API requiere un contexto seguro: `localhost` permite pruebas locales con HTTP; en producción se necesita **HTTPS**. En un teléfono, `http://192.168.x.x:3000` no recibe la excepción de localhost: usa una dirección HTTPS con certificado válido y confiable para el dispositivo. La selección manual en el mapa sigue disponible cuando la API no puede usarse. No se añadió geolocalización por IP.

## Prueba manual

1. Como profesional aprobado, abre `/perfil-profesional#mi-negocio`. Mantén el nombre y la dirección, selecciona un punto en el mapa de Concepción y arrastra el marcador para ajustarlo. Guarda el formulario.
2. Recarga: el marcador debe aparecer en el punto guardado. Pulsa **Editar lugar**, cambia el punto y guarda. **Cancelar cambios** restaura la ubicación registrada. **Quitar punto** permite volver a guardar ambas coordenadas nulas.
3. Usa **Usar mi ubicación actual** solo si estás en el establecimiento: el punto guardado representa el lugar donde atiendes, no tu ubicación personal habitual.
4. Abre `/barberos`: no se pide ubicación al cargar. Pulsa **Cerca de mí**, acepta el permiso y verifica el estado **Ubicación detectada**.
5. Prueba los cinco radios y **Cercanía: más cercano primero**. Combina nombre y orden por precio; cambia entre tarjetas y lista. Las distancias se expresan en kilómetros, con formato como “Aproximadamente a 2,4 km”.
6. Elige **Todos los profesionales** para incluir también a quienes no tienen coordenadas. En un radio concreto estos registros quedan excluidos. **Continuar sin filtro geográfico** restaura el listado general y elimina el punto de búsqueda de la memoria de la página.
7. Deniega el permiso desde los controles de ubicación del navegador y vuelve a probar. Se muestra un mensaje y se abre la opción manual. Selecciona un punto; las distancias se calculan desde allí. El listado general permanece disponible mientras no elijas un punto.
8. Prueba un radio sin resultados y amplíalo. Revisa también la interfaz en móvil y escritorio.

Las distancias usan Haversine con radio terrestre medio de 6371,0088 km: representan una aproximación en línea recta, no una ruta ni un tiempo de viaje. La API solicita alta precisión, con espera máxima de 15 segundos y reutilización de posiciones de hasta un minuto. Una precisión informada mayor a 1000 m se considera insuficiente y ofrece el mapa manual. El dispositivo y el navegador determinan las fuentes de ubicación disponibles.

## Datos y API

`POST /api/lugartrabajo` y `PUT /api/lugartrabajo/:id` aceptan coordenadas numéricas opcionales:

```json
{
  "nombre_barberia": "Conce Club",
  "direccion": "Centro 123, Concepción",
  "latitud": -36.827,
  "longitud": -73.0498
}
```

La latitud admite valores de -90 a 90 y la longitud de -180 a 180. Un par incompleto, cadenas o valores fuera de rango reciben HTTP 400. En edición, omitir ambos campos conserva las coordenadas; enviar ambos con `null` las elimina. Se mantienen los controles existentes de propiedad del lugar y los roles autorizados.

El listado público incluye las coordenadas del establecimiento. La interfaz calcula y filtra sobre el catálogo completo que ya cargaba, antes de paginar. No transmite las coordenadas personales del cliente al backend ni las guarda en `localStorage`, `sessionStorage` o PostgreSQL.

Para otros consumidores, el endpoint existente también permite filtros validados:

```text
GET /api/usuarios?rol=barbero&latitud=-36.827&longitud=-73.0498&radioKm=5&ordenar=cercania
```

`radioKm` admite `1`, `3`, `5`, `10`, `20` o `todos`; omitirlo equivale a no limitar el radio. Las coordenadas de origen deben enviarse juntas; `ordenar`, si se envía, debe ser `cercania`. Los parámetros incompletos, repetidos o inválidos reciben HTTP 400. La respuesta geográfica agrega `distanciaKm`, nula para ubicaciones desconocidas cuando se elige `todos`. La consulta sin parámetros geográficos mantiene la respuesta general. Los filtros de profesional aprobado, activo y de servicios publicados siguen vigentes.

## Mapas y OpenStreetMap

Leaflet se importa dinámicamente desde scripts del navegador. El mapa se inicializa cuando entra en pantalla; los paneles ocultos no descargan teselas al cargar la página. Se adapta al tamaño del contenedor al abrir **Mi negocio** o el mapa manual. El marcador también puede colocarse moviendo el mapa con el teclado y pulsando Enter.

Se usa `https://tile.openstreetmap.org/{z}/{x}/{y}.png`, con atribución visible, HTTPS, Referer de origen y caché HTTP normal del navegador. No hay descargas masivas, precarga de ciudades ni modo offline. La variable opcional `PUBLIC_MAP_TILE_URL` permite cambiar el origen de las teselas; al cambiar de proveedor hay que respetar sus condiciones y añadir su atribución si corresponde.

El servicio comunitario de teselas no garantiza disponibilidad ni capacidad ilimitada. Consulta la [política oficial de teselas](https://operations.osmfoundation.org/policies/tiles/) para el despliegue y la [documentación oficial de Leaflet](https://leafletjs.com/reference.html) para el mapa. La geocodificación inversa consulta una dirección; no registra el establecimiento en un servicio externo.

## Pruebas automatizadas

Desde `backend`:

```powershell
node --test tests/geolocation.test.cjs
npx.cmd tsc --noEmit
npx.cmd prisma validate
# Usa DATABASE_URL de backend/.env, solo si apunta a PostgreSQL local.
# La prueba crea un esquema dentro de una transacción y lo revierte completo.
node --env-file=.env -e "process.env.GEOLOCATION_TEST_DATABASE_URL=process.env.DATABASE_URL; require('./tests/geolocation-postgres.test.cjs');"
```

Desde `Frontend`:

```powershell
npm.cmd run build
npx.cmd playwright test tests/geolocation.spec.ts tests/catalog.spec.ts --reporter=line
npx.cmd playwright test tests/professional-panel.spec.ts --grep 'mi-negocio|perfil, fotografía' --reporter=line
```

Playwright usa Chrome según la configuración existente. Las pruebas de mapas sustituyen las teselas por una imagen local para evitar tráfico automatizado a los servidores comunitarios. Verifican la interacción y la atribución; la cartografía real necesita conexión a Internet. Se probó la API nativa con permiso y coordenadas controladas, además de simular denegación, indisponibilidad, espera agotada y precisión insuficiente. Los tamaños comprobados son 390 y 1366 px; no se usó un teléfono físico.

Resultados verificados: 13 pruebas de backend, 1 integración PostgreSQL, 11 pruebas nuevas de navegador, 18 pruebas existentes del catálogo y 2 pruebas existentes del panel profesional aprobadas; compilación Astro, tipos del backend y de los módulos de mapas, y esquema Prisma válidos. No se ejecutó la suite completa de funcionalidades ajenas a este cambio.

## Archivos del cambio

Archivos creados:

- `Frontend/src/components/LocationPicker.astro`
- `Frontend/src/lib/geolocation.ts`
- `Frontend/src/lib/locationPicker.ts`
- `Frontend/src/lib/workplaceAddress.ts`
- `Frontend/src/styles/geolocation.css`
- `Frontend/tests/geolocation.spec.ts`
- `Frontend/tests/map-fixture.ts`
- `backend/src/services/geolocation.ts`
- `backend/src/services/reverseGeocoding.ts`
- `backend/prisma/migrations/20261127220000_workplace_geolocation/migration.sql`
- `backend/tests/geolocation.test.cjs`
- `backend/tests/geolocation-postgres.test.cjs`
- `backend/tests/reverse-geocoding.test.cjs`
- `backend/GEOLOCATION.md`

Archivos modificados:

- `Frontend/.env.example`
- `Frontend/package.json`
- `Frontend/package-lock.json`
- `Frontend/src/components/perfil-profesional.astro`
- `Frontend/src/pages/barberos.astro`
- `Frontend/src/styles/barberos.css`
- `Frontend/tests/professional-panel.spec.ts`
- `backend/prisma/schema.prisma`
- `backend/src/controllers/lugartrabajo.ts`
- `backend/src/routes/lugartrabajo.ts`
- `backend/.env.example`
- `backend/src/controllers/usuarios.ts`
- `backend/src/services/publicProfile.ts`

Los cambios de otras funcionalidades que ya existían en el directorio de trabajo se conservaron.
