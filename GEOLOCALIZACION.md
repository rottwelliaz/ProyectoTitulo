# Optimización puntual de geolocalización

Fecha: 15 de diciembre de 2026.

## Revisión previa

La aplicación ya solicitaba alta precisión, validaba coordenadas y precisión, disponía de selección manual en el mapa y permitía consultar el catálogo completo quitando el filtro geográfico. La ubicación del visitante se mantenía solo en memoria durante la visita.

La búsqueda automática usaba una única lectura con `getCurrentPosition`, permitía una posición en caché de hasta 60 segundos y tenía un tiempo de espera de 15 segundos. No había aviso específico de falta de cobertura.

No se encontraron servicios de localización por IP. El catálogo público solicita los profesionales sin filtrar por IP y aplica las distancias a partir del punto del navegador o del mapa. Las consultas del servidor a Nominatim envían coordenadas o una dirección explícita; no usan la IP del servidor para localizar al visitante. Los usos de `req.ip` encontrados corresponden a controles de frecuencia y seguridad.

## Cambios

- `watchPosition` con `enableHighAccuracy: true`, `maximumAge: 0` y un plazo total de 20 segundos, incluido el tiempo de espera del permiso. Se ignoran lecturas cuya fecha sea anterior a la solicitud y se elige la lectura válida con menor `accuracy` informado.
- Se mantiene el límite existente de 1.000 metros de incertidumbre. Una lectura inicial imprecisa puede mejorar durante la ventana; los errores temporales permiten seguir observando y la denegación de permiso termina inmediatamente.
- Se eliminan la observación, el temporizador y sus listeners al finalizar, cancelar o salir de la página. Cambiar al mapa, ajustar manualmente el punto o cancelar la edición impide que una respuesta pendiente reemplace la selección.
- Aviso discreto cuando todos los profesionales con coordenadas están a más de 20 km del punto seleccionado, tomando el radio máximo existente como referencia de cobertura. Se calcula sobre el catálogo completo, independientemente del texto buscado y del radio menor elegido. Si no hay coordenadas de profesionales, no se infiere una zona de cobertura.
- El aviso remite a los controles existentes: «Cerca de mí» para actualizar, «Elegir punto en mapa» y «Quitar filtro» para consultar todos los profesionales, incluidos quienes no tienen coordenadas.

No se agregaron servicios, dependencias ni tecnologías. Se conservan HTTPS, los estilos generales y la selección manual. El centro inicial de Concepción del mapa manual sigue siendo una referencia visual; nunca reemplaza las coordenadas del visitante.

## Archivos de esta intervención

Código de aplicación:

- `Frontend/src/lib/geolocation.ts`
- `Frontend/src/lib/locationPicker.ts`
- `Frontend/src/pages/barberos.astro`

Pruebas nuevas y actualizadas para observar posiciones, entregar lecturas nuevas y contemplar la ventana de 20 segundos:

- `backend/tests/browser-geolocation.test.cjs` (nuevo).
- `Frontend/tests/geolocation.spec.ts` (incluye cobertura exterior en móvil y escritorio, actualización, catálogo completo y cancelación en el establecimiento).
- `Frontend/tests/geolocation-layout.spec.ts`
- `Frontend/tests/professional-map.spec.ts`
- `Frontend/tests/catalog-groups.spec.ts`
- `Frontend/tests/catalog-polish.spec.ts`
- `Frontend/tests/audit-20261127-core.spec.ts`
- `Frontend/tests/audit-20261127-extra-appearance.spec.ts`
- `Frontend/tests/audit-20261127-recheck.spec.ts`
- `Frontend/tests/audit-20261127-validation.spec.ts`
- `Frontend/tests/visual-fixes.spec.ts`

Este informe: `GEOLOCALIZACION.md`. Se conservaron los cambios ajenos a esta intervención que ya estaban en el directorio de trabajo.

## Verificaciones

- Desde `backend`: `node --test tests/browser-geolocation.test.cjs tests/geolocation.test.cjs`: **27 aprobadas, 0 fallidas**. Incluyen elección de menor error, rechazo de caché, conservación de coordenadas fuera de Concepción, errores, cancelación, limpieza de recursos y consulta general de profesionales.
- Desde `Frontend`: `npm run check`: **0 errores, 0 advertencias y 4 sugerencias preexistentes de APIs obsoletas** en componentes ajenos a esta intervención.
- Desde `Frontend`: `npx playwright test tests/geolocation.spec.ts tests/geolocation-layout.spec.ts tests/professional-map.spec.ts tests/catalog-groups.spec.ts`: **243 aprobadas, 0 fallidas** (81 por navegador: Chromium, Firefox y WebKit; 8,7 minutos). Incluyen pantallas entre 320 y 1.920 píxeles, temas original/claro/oscuro, accesibilidad, filtros, selección manual y mapa de profesionales. La API nativa se ejercita con permiso explícito y coordenadas emuladas actualizadas después de iniciar la observación.
- La compilación de producción de Astro se ejecuta como parte del servidor de pruebas de Playwright.
- `git diff --check` sobre los archivos intervenidos: sin errores de formato.

## Alcance de la comprobación

Las pruebas de navegador usan dispositivos y posiciones emulados; no se tuvo acceso a celulares, notebooks ni al computador del profesor. La selección del menor margen de error depende de la estimación del navegador y no garantiza que una ciudad informada por el dispositivo sea correcta.

Para comprobar el caso real, abrir «Cerca de mí» en cada equipo, conceder el permiso y esperar hasta 20 segundos; repetir para solicitar una ubicación nueva. Si el proveedor del dispositivo sigue informando Chillán, se conservará esa lectura y aparecerá el aviso si no hay profesionales registrados a menos de 20 km. El mapa manual y «Quitar filtro» siguen disponibles.
