from pathlib import Path
import json, hashlib, shutil, subprocess, re

ROOT = Path.cwd()
OUT = ROOT / 'Actualizacion_Estadisticas_CBC'
LAT = OUT / 'Actualizacion_LaTeX'
EVI = OUT / 'Evidencias'
for folder in [OUT, LAT, LAT/'figuras', EVI]: folder.mkdir(parents=True, exist_ok=True)

def put(name, value):
    (OUT/name).write_text(value.strip()+'\n', encoding='utf-8')

notice = 'Los ingresos mostrados son referenciales y corresponden al valor de los servicios realizados. No representan pagos efectivamente verificados por la plataforma'
rf = ('El barbero debe poder consultar exclusivamente sus estadísticas profesionales por período, incluyendo el total de citas y su distribución por estado, las atenciones realizadas por tipo de servicio, los ingresos referenciales, el servicio más solicitado y el ingreso promedio por atención. La información debe presentarse mediante indicadores, un gráfico circular de atenciones por servicio y un gráfico de líneas de ingresos referenciales, con actualización automática al cambiar el período y una indicación cuando no existan registros.')
de = ('Período seleccionado: Hoy, Esta semana, Este mes, Este año o Período personalizado; fecha inicial y fecha final. El frontend transforma la selección en desde y hasta, con formato YYYY-MM-DD, para una consulta de entre 1 y 366 días inclusivos en America/Santiago. El período es un control de interfaz y no un parámetro adicional de la API.')
is09 = ('Total de citas y distribución por estado; total de atenciones realizadas y desglose por servicio con cantidades y porcentajes; ingresos referenciales del período y su evolución temporal; servicio más solicitado e ingreso promedio por atención. Indicadores, gráfico circular, gráfico de líneas y consultas textuales de los valores, con avisos de ausencia de atenciones o de precios históricos.')
trace = 'Consultar por período las citas por estado, las atenciones por servicio, los indicadores profesionales y los ingresos referenciales mediante resúmenes y gráficos.'
ui = ('La interfaz de estadísticas profesionales se encuentra disponible desde la opción Estadísticas del menú lateral del barbero, en una página independiente de Mis citas. Permite seleccionar períodos de consulta y visualizar cuatro indicadores: total de atenciones realizadas, ingresos referenciales, servicio más solicitado e ingreso promedio por atención. El gráfico circular muestra la distribución de atenciones por servicio, mientras que el gráfico de líneas presenta la evolución de sus ingresos referenciales. La información se actualiza automáticamente al cambiar el período. Los valores monetarios corresponden al precio histórico de los servicios realizados y tienen carácter referencial.')
iteration = ('Como ampliación de la cuarta iteración, el 9 de diciembre de 2026 se incorporaron filtros temporales, indicadores y visualizaciones al módulo de estadísticas profesionales. Se integró Recharts 3.11.3 en los componentes React y TypeScript para presentar un gráfico circular de atenciones por servicio y un gráfico de líneas de ingresos referenciales. La consulta se organizó en una página independiente, accesible desde la opción Estadísticas del menú lateral del barbero. El backend amplió el endpoint existente mediante un servicio que calcula los resultados a partir de las citas y sus datos históricos, sin incorporar nuevas tablas. Los cambios se encuentran en la copia de trabajo revisada; no se identificó un commit específico del 9 de diciembre que permita atribuirles un identificador de Git.')
tech = ('Para las estadísticas profesionales se incorporó Recharts 3.11.3, biblioteca de visualización basada en componentes React y utilizada mediante TypeScript. Permite generar gráficos interactivos y adaptables al tamaño de su contenedor mediante ResponsiveContainer. En Conce Barber Club se emplea para representar la distribución de atenciones por servicio y la evolución de ingresos referenciales. Se distribuye bajo licencia MIT y se integra en el frontend, sin requerir una API REST externa para generar los gráficos.')
cu = [
 ('Identificador', 'CU_13'),
 ('Nombre', 'Consultar estadísticas profesionales.'),
 ('Actor principal', 'Barbero.'),
 ('Objetivo', 'Permitir que el profesional consulte su actividad por período mediante indicadores, distribución de atenciones por servicio e ingresos referenciales.'),
 ('Precondiciones', 'El usuario debe disponer de una sesión válida, una cuenta de barbero activa y aprobada y un perfil profesional asociado. El backend y la base de datos deben estar disponibles para completar la consulta.'),
 ('Flujo de eventos básicos', [
  'El barbero accede a la opción Estadísticas de su menú lateral.',
  'El sistema abre la página Estadísticas profesionales y verifica la sesión y los permisos.',
  'La página utiliza inicialmente el mes actual de Santiago y permite seleccionar Hoy, Esta semana, Este mes, Este año o Período personalizado.',
  'El profesional selecciona el período; si es personalizado, ingresa las fechas inicial y final.',
  'El frontend valida las fechas y consulta automáticamente GET /api/profesional/estadisticas con desde y hasta y el token de sesión.',
  'El backend comprueba la identidad, la autorización y el intervalo solicitado, obtiene el perfil del usuario autenticado y consulta únicamente sus citas.',
  'El backend calcula los indicadores, las atenciones por servicio, los ingresos agrupados temporalmente y la distribución de citas por estado.',
  'La página presenta los cuatro indicadores, el gráfico circular, el gráfico de líneas, la leyenda y el acceso a valores textuales y al desglose de citas. Aclara que los ingresos son referenciales.',
  'El barbero puede consultar los detalles de los gráficos y cambiar el período; el sistema actualiza los resultados y descarta las respuestas de consultas anteriores que fueron canceladas.'
 ]),
 ('Flujos alternativos', [
  'Sin atenciones: se muestran cero atenciones, cero ingresos y cero promedio, junto con Sin atenciones y un aviso. No se dibujan los gráficos. El total de citas y sus estados pueden ser distintos de cero.',
  'Sin precios históricos: las atenciones se conservan, pero se informa que el monto es parcial. Si ninguna atención tiene precio, se mantiene el gráfico circular y se sustituye el gráfico de ingresos por un aviso.',
  'Fechas inválidas: el frontend informa el error y no envía la consulta ni conserva resultados anteriores. El backend también rechaza parámetros ausentes, fechas inexistentes, orden incorrecto, intervalos superiores a 366 días y parámetros adicionales.',
  'Error de consulta: se informa el problema y se ofrece Reintentar; no se presentan cifras fabricadas ni los resultados del período anterior.',
  'Acceso no autorizado: la interfaz redirige según la política de sesión y rol. La API devuelve 401 por sesión ausente o inválida, o 403 por rol o cuenta no autorizados; si no existe el perfil profesional asociado, devuelve 404.',
  'Empate entre servicios: se indica el empate; el resumen presenta el primer servicio del orden devuelto y se marcan como más solicitados todos los servicios con la cantidad máxima.'
 ]),
 ('Postcondiciones', 'El barbero visualiza únicamente información agregada de su actividad, sin modificar citas, asistencias, servicios ni otros registros. En caso de error, no se presenta una consulta como completada.'),
 ('Requerimientos relacionados', 'RF_21 y RF_23. Condiciones de calidad aplicables: RNF_01, RNF_02, RNF_03, RNF_04, RNF_05, RNF_08 y RNF_11; compatibilidad visual con RF_36.')
]

put(Path('Requerimientos_Actualizados.md'), f'''# Requerimientos actualizados

## Sustituir RF_23 en la Tabla 3.2 (sección 3.4; página impresa 16)

| ID | Módulo | El sistema debe |
|---|---|---|
| RF_23 | Estadísticas | {rf} |

Conservar el identificador, la ubicación y el resto de las filas. No agregar otro requerimiento funcional. El número de RF no aumenta por esta ampliación.

## Condiciones de aplicación de RF_23

- El período inicial es Este mes; la semana comprende lunes a domingo. Mes y año abarcan sus límites civiles completos, aunque incluyan citas futuras.
- Las fechas de consulta corresponden al inicio registrado de la cita en America/Santiago. El máximo es 366 días inclusivos; no se calcula como una cantidad fija de horas por los cambios de horario.
- La API recibe exclusivamente `desde` y `hasta`. La selección nominal del período se resuelve en el frontend.
- Total de citas y total de atenciones son medidas diferentes. Las reglas completas están en [Endpoint_Estadisticas.md](Endpoint_Estadisticas.md).
- La ausencia de datos se comunica explícitamente; no se requiere una cantidad mínima de registros para acceder a la consulta.

## Revisión de los RNF existentes (Tabla 3.3)

| Necesidad | Cobertura existente | Aplicación a estadísticas | Decisión |
|---|---|---|---|
| Claridad y validación | RNF_01, Usabilidad | Filtros identificados, carga, errores, reintento y avisos | Conservar |
| Diseño adaptable | RNF_02, Adaptabilidad | Reorganización de indicadores, gráficos y leyenda; tablas desplazables | Conservar el mínimo de 360 px del informe; las pruebas incluyen 320 px como cobertura adicional |
| Rendimiento | RNF_03 | Una respuesta agregada por consulta y medición pendiente bajo carga | Conservar; no atribuir tiempos de respuesta que no se midieron |
| Seguridad | RNF_04 y RF_21 | JWT, rol barbero, aprobación, cuenta activa y perfil obtenido desde la sesión | Conservar |
| Privacidad | RNF_05 | Agregados propios, sin datos bancarios ni información individual de clientes | Conservar |
| Compatibilidad | RNF_08 | Registros de pruebas en Chromium, Firefox y WebKit | Conservar el alcance exigido por el requisito |
| Accesibilidad | RNF_11 | Teclado, etiquetas, contraste, leyenda textual y tablas alternativas | Conservar; AXE no sustituye una evaluación manual completa |
| Temas visuales | RF_36 y RNF_01, RNF_02, RNF_11 | Variables de estilo y verificación en Original, Claro y Oscuro | Conservar RF_36; no crear un RNF redundante |

No es necesario agregar ni renumerar RNF. La cobertura y las limitaciones de las pruebas se detallan en [Pruebas_Estadisticas.md](Pruebas_Estadisticas.md).
''')

put(Path('Interfaces_Actualizadas.md'), f'''# Interfaces actualizadas

## Agregar DE_16 al final de la Tabla 3.4 (sección 3.6; página impresa 20)

La tabla actual termina en DE_15 y ninguna de sus filas identifica la consulta estadística. Corresponde agregar una interfaz de entrada, sin alterar las existentes.

| Identificador | Nombre del ítem | Datos contenidos |
|---|---|---|
| DE_16 | Consulta de estadísticas profesionales | {de} |

La Tabla 3.4 pasa de 15 a 16 interfaces. El texto introductorio del PDF no declara un conteo numérico que deba reemplazarse. Si el proyecto de Overleaf contiene un contador adicional, actualizar únicamente el total de interfaces de entrada. No se crea un parámetro HTTP `periodo` ni se admite un identificador de otro barbero.

## Sustituir IS_09 en la Tabla 3.5 (sección 3.7; página impresa 21)

| ID | Nombre | Datos contenidos | Medio de salida |
|---|---|---|---|
| IS_09 | Estadísticas profesionales | {is09} | Página independiente Estadísticas profesionales (`/estadisticas-profesionales`), accesible desde el menú lateral del barbero. |

Conservar las otras 15 interfaces de salida; el total continúa siendo 16. Los porcentajes del gráfico circular se calculan en el frontend a partir de la cantidad por servicio y del total de atenciones; no son un campo adicional de la respuesta.

## Comportamiento complementario

Los filtros actualizan la consulta automáticamente. La página distingue carga, error con reintento, período sin atenciones y falta de precios históricos. Las tablas desplegables permiten consultar cantidades e ingresos sin depender de la lectura visual de los gráficos. El total de citas y su desglose por estado se mantienen separados de las atenciones realizadas.

Incluir en la presentación de ingresos la aclaración existente en el software:

> {notice}.
''')

cu_md = '# CU_13: Consultar estadísticas profesionales\n\nSustituir exclusivamente la especificación de la sección 5.2.13 y su párrafo explicativo final (páginas impresas 46–47). Mantener el título y la numeración automática.\n\n'
for key, value in cu:
    cu_md += f'## {key}\n\n'
    if isinstance(value,list):
        cu_md += '\n'.join(f'{i+1}. {v}' for i,v in enumerate(value))+'\n\n'
    else: cu_md += value+'\n\n'
cu_md += ('## Párrafo posterior a la especificación\n\nEl caso de uso CU_13 permite consultar la actividad del profesional por período mediante indicadores, gráficos de atenciones por servicio e ingresos referenciales y el desglose de citas por estado. Se relaciona con RF_21 y RF_23, manteniendo la correspondencia con la matriz de trazabilidad.\n\n'
           '## Conservar\n\nConservar los otros diecinueve casos de uso. Las Figuras 5.1 y 5.3 ya representan CU_13 asociado al Barbero; fueron revisadas visualmente y no requieren cambios por esta ampliación. No se agrega un nuevo actor ni una relación de inclusión o extensión.\n')
put(Path('Caso_de_Uso_13_Actualizado.md'),cu_md)

put(Path('Matriz_Trazabilidad_Actualizada.md'),f'''# Matriz de trazabilidad actualizada

## Sustituir únicamente la descripción de RF_23 en la sección 5.3

Ubicación: página impresa 54, fila cuya descripción actual es «Consultar estadísticas profesionales».

| Requerimiento | Descripción resumida | Caso de uso relacionado |
|---|---|---|
| RF_23 | {trace} | CU_13 |

Conservar RF_23–CU_13 y las demás filas de la matriz. RF_21 continúa siendo transversal y CU_13 mantiene su relación con ese requisito.

## Correspondencia para revisión documental

| Elemento | Evidencia de implementación |
|---|---|
| DE_16 | `statisticsPeriod.ts`, filtros de `ProfessionalStatistics.tsx` y validación `period()` del controlador |
| RF_23 / CU_13 | Página independiente, acceso desde `ProfessionalSidebar.astro` y servicio `professionalStatistics.ts` |
| IS_09 | Cuatro indicadores, `ServiceAttentionChart.tsx`, gráfico de líneas y consultas textuales |
| RNF_04 / RNF_05 / RF_21 | `authenticate`, `authorizeRoles('barbero')`, `ownProfile()` y filtro SQL por `barberoId` |
| RNF_02 / RNF_11 / RF_36 | CSS adaptable y pruebas parametrizadas por ancho y tema |

Esta tabla es un apoyo de revisión; no reemplaza ni amplía la matriz del informe.
''')

put(Path('Endpoint_Estadisticas.md'),f'''# Endpoint de estadísticas profesionales

## Cambio en la Tabla 6.3 (sección 6.1; página impresa 60)

Sustituir exclusivamente la fila de estadísticas; conservar la tabla, su título y el resto de los endpoints.

| Método HTTP | Endpoint | Función | Parámetros principales |
|---|---|---|---|
| GET | `/api/profesional/estadisticas` | Consultar indicadores propios, atenciones por servicio, ingresos referenciales agrupados temporalmente y distribución de citas por estado. | Query obligatoria: `desde` y `hasta`, formato YYYY-MM-DD; de 1 a 366 días inclusivos en America/Santiago. JWT de barbero autorizado. |

## Ruta, autenticación y autorización

`backend/src/index.ts` monta `/api/profesional`; `routes/profesional.ts` declara `GET /estadisticas`. La ruta aplica `authenticate` y `authorizeRoles('barbero')`. El token Bearer se verifica con HS256 y se comprueban la expiración, el usuario existente, la versión de sesión y la cuenta activa. El rol y la aprobación se obtienen de la base de datos. Se rechazan roles distintos de barbero y barberos con `aprobado === false`.

`ownProfile()` busca `BarberProfile` por `usuarioId = req.user.id`. El identificador resultante se utiliza en el filtro de citas; no se recibe un identificador profesional desde el cliente. La respuesta lleva `Cache-Control: no-store`. Se devuelven agregados, sin nombres de clientes, comprobantes ni datos bancarios.

## Entrada real

| Parámetro | Tipo y obligatoriedad | Validación |
|---|---|---|
| `desde` | String obligatorio en query | Fecha civil existente, YYYY-MM-DD, año de cuatro dígitos mayor que cero |
| `hasta` | String obligatorio en query | Misma validación; igual o posterior a `desde`; diferencia máxima de 365 días civiles |

La duración es inclusiva: `días = diferencia(hasta, desde) + 1`, entre 1 y 366. No se admiten claves adicionales, arreglos ni valores no textuales. No hay cuerpo, parámetro `periodo`, selector de agrupación ni identificador de profesional. El backend transforma la fecha inicial al comienzo real de su día en Santiago y la fecha final al comienzo del día siguiente: intervalo `[inicio, fin)`. Se admiten períodos que incluyen fechas futuras; ello no convierte sus citas en atenciones realizadas.

## Reglas de cálculo verificadas

1. **Base de citas:** `Cita.barberoId` coincide con el perfil autenticado, `estado != disponible` y `fecha_hora` pertenece al intervalo. Esta base determina `total` y `estados`, incluyendo citas pendientes, futuras o no realizadas dentro de las fechas consultadas.
2. **Atención realizada:** además de pertenecer a la base, debe tener `duracionReservada > 0`, haber terminado su intervalo (`fecha_hora + duración <= ahora`) y cumplir una de estas condiciones: estado `finalizada` sin respuesta negativa del cliente, o estado `confirmada` con `ClientAttendance.asistio = true`. La asistencia se une por cita y por el mismo cliente de la reserva. Una finalizada sin respuesta de asistencia sí se cuenta; una confirmada sin respuesta no se cuenta.
3. **Exclusiones de atenciones:** disponible, pendiente, cancelada, rechazada e inasistencia; confirmada sin respuesta positiva; finalizada con respuesta negativa; citas futuras o aún en curso; duración nula o no positiva. Los estados distintos de disponible continúan presentes en el desglose de citas aunque no generen atenciones.
4. **Fecha estadística:** se utiliza el inicio `Cita.fecha_hora`, convertido a America/Santiago, no la fecha de confirmación de asistencia ni la publicación de una reseña. Una cita que cruza la medianoche se atribuye al día de su inicio.
5. **Servicio:** se agrupa por `servicioId`. Si falta, se genera una clave de consulta `historico:` seguida del nombre reservado; si falta o es vacío, se usa `historico:sin-nombre`. No se persiste esa clave. El nombre mostrado prioriza `nombreServicioReservado` no vacío, luego `Service.nombre_servicio` y finalmente «Servicio histórico sin nombre». Si un grupo tiene nombres diferentes, se toma el de la cita realizada más reciente, desempatando por id descendente.
6. **Precio histórico:** el cálculo monetario utiliza únicamente `Cita.precioReservado` cuando es mayor o igual a cero. El cero es válido. Un valor nulo o negativo se trata como precio no disponible; no se reemplaza por el precio actual del catálogo. El servicio de reservas ya guarda nombre, precio y duración históricos; esta ampliación no agrega esos campos.
7. **Total de atenciones:** suma de las cantidades de los grupos de servicios realizados, incluidas las atenciones sin precio.
8. **Ingresos referenciales:** suma de precios históricos válidos de las atenciones realizadas. No se descuentan costos, comisiones ni impuestos y no se verifican pagos o comprobantes para este cálculo. Si faltan precios, la suma es parcial y se informa cuántas atenciones quedaron fuera.
9. **Ingreso promedio:** `Math.round(ingresosReferenciales / atencionesConPrecio)`; si no hay atenciones con precio, es cero. El denominador excluye los precios faltantes e incluye los precios cero.
10. **Servicio más solicitado:** mayor cantidad de atenciones. Los grupos se ordenan por cantidad descendente, nombre e id ascendentes. El resumen devuelve el primero y señala `empatado` cuando hay varios con el máximo; cada servicio empatado lleva `masSolicitado = true`. Sin atenciones, el resumen devuelve `null`.
11. **Porcentaje por servicio:** el frontend calcula `atencionesServicio / totalAtenciones × 100`, con hasta un decimal. Las fracciones positivas inferiores a 0,1 % se muestran como «<0,1 %». Las etiquetas interiores pequeñas pueden omitirse para evitar superposición; la leyenda conserva todos los valores. Los porcentajes redondeados no necesariamente suman exactamente 100 %.
12. **No duplicación:** cada cita es una fila de la base. `ClientAttendance.citaId` es clave primaria y `Service.id` es único. No se unen las reseñas ni el historial de estados, evitando multiplicar filas por esos registros. Las proyecciones se calculan en una misma sentencia y comparten la instantánea de PostgreSQL.

> {notice}.

## Prisma y agrupación temporal

El controlador llama a `professionalStatistics()`. Este ejecuta una consulta SQL parametrizada mediante `prisma.$queryRaw`, con expresiones comunes `base`, `realizadas`, `servicios` e `ingresos`, y agrega el resultado en TypeScript. No se utiliza una API de gráficos externa ni se consulta una tabla Estadísticas.

| Días civiles inclusivos | `agrupacion` | Clave `inicio` | Comportamiento |
|---|---|---|---|
| 1 | `hora` | YYYY-MM-DDTHH | 24 posiciones civiles de 00:00 a 23:00 |
| 2 a 62 | `dia` | YYYY-MM-DD | Una posición por día del intervalo |
| 63 a 366 | `mes` | YYYY-MM | Una posición por mes intersectado; los meses extremos pueden ser parciales |

Se completan con cero las posiciones sin actividad. En cambios de horario, las horas civiles repetidas se reúnen en una posición y se conservan ambas atenciones; una hora inexistente puede aparecer con valor cero. El intervalo se calcula por fechas civiles, no sumando 24 horas por día.

## Contrato de respuesta 200

Los nombres siguientes corresponden a la respuesta real. Es una descripción del contrato, no una muestra de datos de producción.

```typescript
type Servicio = {{
  id: string;
  nombre: string;
  atenciones: number;
  ingresosReferenciales: number;
  atencionesSinPrecio: number;
}};
type Respuesta = {{
  desde: string; hasta: string;
  zonaHoraria: 'America/Santiago';
  agrupacion: 'hora' | 'dia' | 'mes';
  total: number;
  estados: {{ pendiente: number; confirmada: number; cancelada: number;
    rechazada: number; finalizada: number; inasistencia: number }};
  resumen: {{
    totalAtenciones: number;
    ingresosReferenciales: number;
    atencionesConPrecio: number;
    atencionesSinPrecio: number;
    ingresoPromedio: number;
    servicioMasSolicitado: (Servicio & {{ empatado: boolean }}) | null;
  }};
  servicios: (Servicio & {{ masSolicitado: boolean }})[];
  ingresos: {{ inicio: string; etiqueta: string; atenciones: number;
    ingresosReferenciales: number; atencionesSinPrecio: number }}[];
}};
```

`desde` y `hasta` son fechas YYYY-MM-DD. Las cantidades y los importes se devuelven como números; el frontend formatea los importes con `Intl.NumberFormat('es-CL', currency='CLP')`, sin decimales. `etiqueta` es el texto para el eje temporal. `servicioMasSolicitado` no agrega el campo `masSolicitado` de la colección `servicios`; el backend construye ambos objetos por separado.

Sin registros: `total = 0`, estados en cero, indicadores monetarios y cantidades en cero, `servicioMasSolicitado = null`, `servicios = []`; `ingresos` conserva las posiciones del período con ceros. Si hay citas pero ninguna atención, el desglose de citas puede ser positivo y los indicadores de atenciones permanecen en cero.

## Errores previstos por esta ruta

| HTTP | Condición | Cuerpo |
|---|---|---|
| 400 | Fechas o query inválidas; parámetros adicionales | `{{ "message": "…" }}` con la explicación de validación |
| 401 | Token ausente, inválido, expirado, usuario inexistente o versión de sesión inválida | `{{ "message": "…" }}` |
| 403 | Rol incorrecto, cuenta deshabilitada o barbero pendiente | `{{ "message": "…" }}` |
| 404 | Perfil profesional no encontrado | `{{ "message": "Perfil profesional no encontrado" }}` |
| 500 | Fallo no previsto en la operación | `{{ "message": "No se pudo completar la operación del panel profesional" }}` |

El frontend presenta carga y errores, permite reintentar y cancela la petición anterior cuando cambia el período. También actualiza la consulta al recibir `professional-calendar-updated`; no existe sondeo periódico ni actualización por WebSocket en este módulo.

## Anexo C

La fila de la Tabla C.1 ya contiene el método y la ruta correctos. Conservarla y agregar después de la tabla una nota breve sobre `desde`, `hasta`, autorización y nuevos agregados. Véase el fragmento `Actualizacion_LaTeX/Anexo_C.tex`.
''')

put(Path('Tecnologias_y_Referencias.md'),f'''# Tecnologías y referencias

## Agregar en 2.4, después del párrafo del frontend

{tech} (Recharts Group).

## Agregar una fila en la Tabla 2.1

Ubicación: después de React, sin alterar las otras tecnologías ni actualizar sus versiones ajenas a este alcance.

| Elemento | Función en el proyecto | Versión y evidencia |
|---|---|---|
| Recharts | Gráficos interactivos y adaptables de atenciones por servicio e ingresos referenciales. | 3.11.3; `Frontend/package.json`, lockfile, paquete instalado y componentes `ProfessionalStatistics.tsx` y `ServiceAttentionChart.tsx`. Licencia MIT. |

## Agregar en la tabla de 2.7, después de React

| Herramienta | Descripción y uso |
|---|---|
| Recharts | Biblioteca React utilizada con TypeScript para el gráfico circular de atenciones por servicio y el gráfico de líneas de ingresos referenciales; versión 3.11.3, licencia MIT. |

## Dependencias verificadas localmente

| Paquete | Declaración en package.json | Versión instalada | Uso relacionado |
|---|---|---|---|
| recharts | 3.11.3 | 3.11.3 | PieChart, Pie, Sector, LineChart, Line, Tooltip y ResponsiveContainer |
| react / react-dom | ^18.2.0 | 18.3.1 | Componentes interactivos |
| react-is | 18.3.1 | 18.3.1 | Compatibilidad de elementos React |
| typescript | ^5.2.2 | 5.9.3 | Tipado de componentes y contratos |
| astro | ^3.5.0 | 3.6.5 | Página independiente e integración de React |
| @js-temporal/polyfill | ^0.5.1 | 0.5.1 | Fechas civiles y zona horaria |
| @playwright/test | ^1.64.0 | 1.64.0 | Pruebas de navegador |
| @axe-core/playwright | ^4.14.0 | 4.14.0 | Comprobaciones automatizadas de accesibilidad |

Las versiones se leyeron de los paquetes instalados y se contrastaron con el lockfile. No confundir los rangos declarados con versiones efectivamente instaladas. Esta tabla es evidencia técnica; basta agregar Recharts al informe.

## Ajuste mínimo en 2.2

Reemplazar únicamente el objetivo específico 3 del software por:

> Mejorar la organización de los horarios de atención y la gestión de reservas de los profesionales, y facilitar la consulta de indicadores de su actividad e ingresos referenciales.

Conservar el resto de la enumeración y el objetivo general. No cambiar los objetivos del proyecto de título de 1.5 y 1.6.

## Licencia, costos y clasificación

La [documentación oficial de Recharts](https://recharts.github.io/) describe una biblioteca de componentes React basada en SVG. Su [licencia oficial MIT](https://github.com/recharts/recharts/blob/main/LICENSE) permite su uso y distribución bajo sus condiciones de conservación del aviso de copyright y licencia. El archivo LICENSE del paquete instalado confirma MIT.

La biblioteca se ejecuta en el frontend y utiliza los datos del endpoint existente. No introduce un proveedor de API REST ni una tarifa de suscripción o de licencia. La implementación no agrega servicios o infraestructura independientes. Por ello se conserva el Capítulo 4 y sus cifras. No se deduce que el consumo de recursos sea nulo ni se recalculan costos de operación sin mediciones.

## Referencias para incorporar con el formato existente

El PDF utiliza autor institucional, título, URL y fecha de consulta, con citas autor–año. Añadir las entradas siguientes y dejar que el gestor bibliográfico resuelva el orden y los sufijos a/b si corresponden:

Recharts Group. *Recharts: A composable charting library built on React components*. Disponible en: https://recharts.github.io/. Consultado el 9 de diciembre de 2026.

Recharts Group. *The MIT License (MIT)*. Disponible en: https://github.com/recharts/recharts/blob/main/LICENSE. Consultado el 9 de diciembre de 2026.

Se entregan entradas BibTeX en `Actualizacion_LaTeX/Referencias_Recharts.bib`. No se inventa un año de publicación ni se usa una referencia bibliográfica para demostrar la versión local: la versión 3.11.3 se sustenta en los archivos del proyecto.
''')

put(Path('Diseno_Interfaz_Estadisticas.md'),f'''# Diseño de la interfaz de estadísticas

## Agregar al final de 6.3.5, antes de 6.4

Usar el encabezado no numerado «Interfaz de estadísticas profesionales», como los otros nombres de pantallas de esta sección. Mantener el contenido anterior.

{ui}

La figura correspondiente muestra la página completa en un entorno de pruebas con datos controlados.

> {notice}.

## Elementos observados

- Página Astro `/estadisticas-profesionales` con `ProfessionalSidebar`, `SessionNav` y una única instancia de `ProfessionalStatistics`, separada de Mis citas.
- Mes actual como selección inicial; filtros Hoy, Esta semana, Este mes, Este año y Período personalizado. Desde y Hasta son editables únicamente en el período personalizado.
- Cuatro tarjetas de indicadores y aviso de carácter referencial y precios faltantes cuando corresponde.
- Gráfico circular tradicional: `PieChart` y `Pie` con `innerRadius={{0}}`, sin espacio vacío central. Los sectores representan cantidades exactas, con colores diferenciados, porcentajes, leyenda completa y detalle al pasar el cursor. Los segmentos y la leyenda permiten seleccionar por puntero o teclado. El líder del resumen aparece primero y en amarillo; los colores siguen el orden del período y pueden cambiar cuando cambia el líder.
- Las etiquetas interiores se muestran solo si hay espacio y una participación de al menos 7 %; la leyenda conserva cantidades y porcentajes de todos los servicios, incluso si un segmento no tiene etiqueta interior.
- Gráfico de líneas de ingresos en CLP, con agrupación por hora, día o mes según la duración, valores detallados al interactuar y tabla textual alternativa.
- Apartados desplegables de valores por servicio, valores de ingresos, explicación de cálculos y desglose del total de citas por estado.
- Actualización automática al cambiar fechas válidas; cancelación de respuestas anteriores, carga, error con Reintentar y estados sin registros o sin precios.
- Distribución adaptable, leyenda debajo del círculo hasta 600 px y a la derecha por encima de ese ancho; temas Original, Claro y Oscuro.

## Captura entregada y procedencia

Se reutiliza una captura de pantalla real obtenida por Playwright de la interfaz ejecutada. No se generó una imagen ni se alteraron sus valores. La API y el reloj fueron controlados por `Frontend/tests/professional-statistics.spec.ts`: el escenario fija el día local de Santiago en agosto de 2026, seis atenciones y una atención sin precio histórico. Estos valores ilustran la interfaz; no corresponden a actividad real ni a resultados económicos.

Origen: `quality-artifacts/statistics-pie/final-results/professional-statistics-gr-95344-y-responsivos-original-1366-chromium/pagina-estadisticas.png`.

Destino: `Actualizacion_LaTeX/figuras/estadisticas-profesionales.png`, página completa de 1366 × 1672 px, tema Original, Chromium, viewport de 1366 × 900 px. Se incluye también la captura móvil existente de 390 px como apoyo, sin agregar otra figura al informe.

La figura principal conserva la captura íntegra. Por su altura, el fragmento usa límites de ancho y alto con `keepaspectratio` para que quepa en una página; el PNG original conserva la resolución para ampliarlo. La nota de datos controlados se sitúa en el texto, manteniendo exactamente el título de figura solicitado.

## Figura y referencias cruzadas

Título: «Interfaz de estadísticas profesionales de Conce Barber Club».

Etiqueta nueva propuesta: `fig:estadisticas-profesionales-cbc`. El fragmento `Actualizacion_LaTeX/Capitulo_06_Interfaz.tex` contiene `figure`, `includegraphics`, `caption`, `label` y la referencia `ref`. No utiliza números manuales. Agregado al final de 6.3.5, después de la Figura 6.23, ocupará previsiblemente el número 6.24 y desplazará la figura de arquitectura posterior; la numeración definitiva la resolverá LaTeX. No cambiar etiquetas existentes ni escribir manualmente los nuevos números.

No se dispone del proyecto LaTeX completo del informe. Los `.tex` existentes en `docs/` son documentos auxiliares y no se sustituyen por una supuesta copia del original. Se entregan fragmentos para insertar en el proyecto de Overleaf, con instrucciones precisas.
''')

put(Path('Desarrollo_Implantacion_Conclusiones.md'),f'''# Desarrollo, implantación, conclusiones y anexos

## Capítulo 1: agregar una frase en 1.4

Después del párrafo que comienza «Desde la perspectiva del cliente» y antes de «La propuesta busca facilitar…» (página impresa 5), agregar:

> Para el profesional, la consulta de indicadores de atenciones e ingresos referenciales por período complementa las herramientas de organización de su actividad.

Conservar los objetivos del proyecto de título, la comparación de plataformas y los antecedentes del problema.

## Capítulo 7: complementar 7.2.4

Agregar antes del párrafo de síntesis que comienza «La implementación de estas funcionalidades requirió…»:

{iteration}

Conservar los otros contenidos de la cuarta iteración y las referencias Git anteriores. No crear una quinta iteración ni atribuir esta mejora a un commit de noviembre.

### Organización de archivos: agregar dos párrafos breves

En 7.1.1, después de la Tabla 7.1:

> El servicio `backend/src/services/professionalStatistics.ts` concentra la consulta agregada de estadísticas. El controlador de profesionales valida el período y obtiene el perfil autenticado antes de solicitar los indicadores, las atenciones por servicio, los ingresos referenciales y el desglose por estado.

En 7.1.2, después de la Tabla 7.2:

> La página `estadisticas-profesionales.astro` incorpora el componente `ProfessionalStatistics.tsx`, que administra los filtros y resultados. `ServiceAttentionChart.tsx` representa el gráfico circular y `statisticsPeriod.ts` reúne las reglas de los períodos y sus tipos. La presentación se adapta mediante `professional-statistics.css` y estilos compartidos del panel profesional.

Conservar las Tablas 7.1 y 7.2: su organización por directorios sigue siendo correcta. No agregar una tabla por cada archivo.

### Pruebas, sección 7.5

Conservar los resultados del 5 de diciembre y las Tablas 7.4, 7.5 y 7.6. Agregar los párrafos complementarios dentro de 7.5.1 y 7.5.2 que se entregan en [Pruebas_Estadisticas.md](Pruebas_Estadisticas.md). Son registros adicionales y no una corrección retroactiva del total de 3.077 ejecuciones.

En 7.5, sustituir solamente «las funcionalidades de la versión actual del sistema» por «las funcionalidades de la versión evaluada en esa fecha», para delimitar el alcance temporal de la verificación del 5 de diciembre.

En 7.6, agregar al primer párrafo: «La ampliación de estadísticas profesionales incorporó indicadores, filtros temporales y gráficos de atenciones e ingresos referenciales en una página independiente». Mantener las cifras históricas del párrafo siguiente.

## Capítulo 8: capacitación de barberos

En 8.1, agregar al final del párrafo destinado a barberos:

> También se abordarán la consulta de estadísticas profesionales, la selección de períodos y la interpretación de sus indicadores y gráficos.

En 8.2.2 (página impresa 110), reemplazar únicamente la primera oración del párrafo que empieza «Además, se presentarán las estadísticas…» por:

> Además, se enseñará a ingresar a Estadísticas desde el menú lateral, seleccionar períodos y consultar los indicadores, el gráfico circular de atenciones por servicio y el gráfico de líneas de ingresos referenciales. Se explicarán la diferencia entre citas registradas y atenciones realizadas, el uso de precios históricos y los avisos por falta de datos. Los participantes practicarán la consulta textual de los valores y reconocerán que los ingresos corresponden al valor de servicios realizados y no a pagos verificados. También se presentarán las funciones de mensajería interna y las reseñas y calificaciones recibidas.

Conservar la oración posterior sobre notificaciones. No afirmar que esta capacitación propuesta ya fue ejecutada.

En la Tabla 8.1, fila «Agenda profesional», sustituir solamente «estadísticas» por «estadísticas por período e interpretación de indicadores y gráficos»; agregar al resultado esperado «e interpretar sus estadísticas profesionales». Conservar las otras actividades, metodología y duración estimada de 75 minutos; no hay una nueva estimación que justifique cambiarla.

## Capítulo 9: agregar y sustituir

Después del párrafo que enumera la cuarta iteración y antes del que presenta las pruebas del 5 de diciembre, agregar:

> La ampliación de las estadísticas profesionales permitió consultar la actividad del barbero por período mediante indicadores y gráficos de atenciones por servicio e ingresos referenciales. Esta información complementa la organización de su actividad, manteniendo el acceso restringido al profesional y diferenciando el valor de los servicios realizados de los pagos efectivamente verificados.

En 9.1, reemplazar solamente la última viñeta por:

> Evaluar una eventual integración de pagos electrónicos, mecanismos de moderación de reseñas públicas y análisis profesionales adicionales, como comparaciones entre períodos o indicadores por horario, sobre la base de las estadísticas de atenciones e ingresos referenciales ya implementadas.

Esta sustitución conserva las otras líneas de trabajo futuro y evita presentar los gráficos y filtros implementados como pendientes. Las comparaciones y los indicadores por horario se mencionan como posibilidades futuras, no como capacidades actuales. Conservar las cifras históricas de pruebas y el análisis económico del capítulo.

## Anexos afectados

| Anexo | Acción exacta |
|---|---|
| A | Agregar a la tabla existente cuatro términos: atención realizada, ingreso referencial, precio histórico e ingreso promedio por atención. Definiciones en el fragmento Anexo_A.tex. No reemplazar la definición general de Cita. |
| B | Conservar íntegro. |
| C | Conservar ruta, método y acceso de la fila de estadísticas de la Tabla C.1. Agregar después de la tabla una nota sobre fechas, autorización y agregados; no crear otro endpoint. |
| D.1 / Tabla D.1 | Complementar la celda de actividades de Cuarta iteración con «ampliación de estadísticas profesionales con filtros, indicadores y gráficos, en página independiente (9 de diciembre de 2026)». Conservar los identificadores Git previos y aclarar después de la tabla que esta ampliación se verificó en la copia de trabajo sin commit propio identificado. |
| D.3 / Tabla D.3 | Agregar «y estadísticas profesionales» al final de las actividades de Implementación. Conservar la fila histórica de Verificación; agregar una nota que remita a los registros adicionales de 7.5 para estadísticas. |
| D.2 y D.4 | Conservar la clasificación cualitativa y los antecedentes históricos. No inferir nuevas horas, cambios de complejidad formal ni resultados globales a partir de esta ampliación. |
| E / Tabla E.1 | Conservar CU_13, su nombre y actor, que ya son correctos. Agregar después de la tabla una frase de alcance que remita a su especificación actualizada del Capítulo 5. |
| F | Conservar: los datos estadísticos se calculan y no hay modificaciones estructurales atribuibles a esta ampliación. |

No corregir otros asuntos del informe durante esta tarea. Por ejemplo, el PDF alterna menciones de 36 RF con un catálogo que llega a RF_37; es una discrepancia preexistente y ajena a la ampliación de RF_23, que no crea nuevos RF.
''')

put(Path('Impacto_Modelo_Datos.md'),'''# Impacto en el modelo de datos

## Dictamen

Conservar el modelo entidad–relación, el modelo relacional, el diccionario, las relaciones, las claves y la política de integridad referencial. Esta ampliación calcula agregados de lectura sobre entidades existentes; no agrega una entidad Estadísticas, una tabla de ingresos ni una tabla de pagos.

## Comparación con el informe

| Elemento | Presencia en el informe | Uso actual | Decisión |
|---|---|---|---|
| Cita | Figuras 6.2 y 6.3, vista de agenda y Anexo F | Perfil, fecha, estado e instantánea del servicio | Conservar |
| `precioReservado: Int?` | MER, relacional y diccionario (páginas impresas 64, 68 y 134) | Suma monetaria histórica; nulo o negativo fuera del cálculo monetario | Conservar |
| `nombreServicioReservado: String?` | Figuras y diccionario | Nombre del grupo y recuperación de servicios históricos sin vínculo | Conservar |
| `duracionReservada: Int?` | Figuras y diccionario | Verificación del término del intervalo | Conservar |
| Service | Figuras y Anexo F | Identificador de servicio y nombre de respaldo; no se usa el precio actual para ingresos | Conservar |
| ClientAttendance | Figuras y Anexo F | Respuesta de asistencia de la misma cita y cliente | Conservar |
| `ClientAttendance.citaId` como PK | Relacional y schema.prisma | Garantiza a lo sumo una asistencia por cita en la unión | Conservar |
| BarberProfile.usuarioId único | Relacional y esquema | Obtiene el profesional de la sesión autenticada | Conservar |
| CitaCambioEstado y Review | Figuras y diccionario existentes | No se unen al cálculo, evitando multiplicar las citas | Conservar |

Se revisaron los catorce modelos del esquema y su representación en las Figuras 6.2 y 6.3 y la Tabla F.1. Los campos utilizados por estadísticas ya figuran en el informe. `git diff HEAD -- backend/prisma` no muestra cambios en el esquema ni en sus migraciones. Los controles de alcance conservados en `quality-artifacts/statistics-page/scope-checks.json` y `statistics-pie/scope-checks.json` también registran que Prisma no cambió en esas etapas. Esta comprobación se limita a los archivos: no sustituye una auditoría del catálogo de una base de datos desplegada.

## Resultados calculados, sin persistencia nueva

Los objetos `resumen`, `servicios`, `ingresos` y `estados`, la clave de agrupación `historico:…` y los porcentajes de la interfaz no son entidades ni columnas nuevas. Se construyen mediante SQL agregado y TypeScript para responder la consulta. No requieren actualizar el Anexo F ni ejecutar migraciones.

En particular, el código de estadísticas no usa el respaldo al precio actual que pueda existir en otros procesos de visualización de reservas: aquí solo se suma `Cita.precioReservado` válido. La presencia de un comprobante no interviene en la suma ni demuestra pago recibido.

Puede agregarse en 6.2, como nota explicativa opcional y sin cambiar diagramas: «Las estadísticas profesionales se calculan a partir de las citas, los servicios y las respuestas de asistencia ya registrados, utilizando el precio histórico conservado en cada reserva. Los indicadores y series temporales se generan durante la consulta y no requieren una entidad adicional».
''')

put(Path('Pruebas_Estadisticas.md'),'''# Pruebas de estadísticas profesionales

## Alcance y procedencia

Se revisaron el código actual, los registros locales y los manifiestos de cambios. Durante esta tarea documental no se ejecutó nuevamente la batería ni se modificaron las pruebas. Los registros corresponden a etapas de la ampliación; sus fechas de modificación locales son del 9 de diciembre de 2026 y no constituyen por sí solas una certificación de la hora de ejecución. Los logs y manifiestos permiten verificar resultados, cobertura y correspondencia del código.

Los resultados del 5 de diciembre de 2026 (353 backend, 2.724 frontend, 3.077 ejecuciones) se conservan en las Tablas 7.4–7.6. No se suman estas pruebas posteriores a aquel consolidado ni se afirma que los casos del día 5 cubrían la ampliación.

## Backend: evidencia adicional para 7.5.1

Archivo: `backend/tests/professional-statistics-postgres.test.cjs`. Los diez casos del archivo están aprobados en `quality-artifacts/professional-statistics/backend-final-results.ndjson`. El log de esa ejecución completa registra 61 pruebas aprobadas, cero fallidas y cero omitidas; solo diez corresponden a este archivo y se reportan aquí. Los SHA-256 actuales del controlador, servicio y archivo de pruebas coinciden con el manifiesto de esa etapa.

| Caso existente | Verificación documentada | Resultado del registro |
|---|---|---|
| Atenciones y no duplicación | Finalizada; confirmada con asistencia; exclusión de respuestas negativas; reseña e historial sin multiplicar citas | Aprobada |
| Tiempo y duración | Exclusión de futuras, intervalos en curso y duración ausente; cero rechazado por restricción de base de datos | Aprobada |
| Precio histórico | Cambio de precio y nombre del catálogo no altera la reserva; servicio desactivado y cita sin vínculo al catálogo | Aprobada |
| Precio faltante o cero | No usa precio actual; cuenta atenciones sin precio; cero válido; promedio sobre precios existentes | Aprobada |
| Agrupación y empates | Agrupación por id, servicios históricos sin vínculo y marca de empate | Aprobada |
| Series temporales | Hora, día y mes; sumas consistentes; posiciones con cero y año bisiesto | Aprobada |
| Inicio de horario de verano | Límites civiles, día de 23 horas, fecha de cita y confirmación tardía | Aprobada |
| Hora repetida | Día de 25 horas y reunión de ambas atenciones en la hora civil | Aprobada |
| HTTP y privacidad | JWT/roles/aprobación, aislamiento entre profesionales, parámetros ajenos, inyección y fechas inválidas; no-store | Aprobada |
| Sin datos | Ceros, servicio líder nulo y ausencia de servicios ficticios | Aprobada |

Estas pruebas utilizan HTTP y PostgreSQL reales en el entorno descartable permitido por el archivo, cuya URL debe apuntar a `/schedule_tests`. La suite se omite si falta `SCHEDULE_TEST_DATABASE_URL`; por tanto, no debe interpretarse una ejecución omitida como aprobada. No se ha conectado ni modificado la base de datos de uso habitual para esta documentación.

### Párrafo listo para agregar al final de 7.5.1

Como verificación adicional de la ampliación de estadísticas profesionales, se revisaron los registros de diez pruebas de integración con PostgreSQL y HTTP, todas aprobadas. Los casos comprueban las condiciones de atención realizada, la agrupación por servicio, los precios históricos, los ingresos referenciales, las fechas civiles de Santiago, la ausencia de duplicaciones y las restricciones de acceso. Estos resultados se conservan por separado de la batería del 5 de diciembre y no modifican sus totales.

## Frontend: evidencia adicional para 7.5.2

Archivo actual: `Frontend/tests/professional-statistics.spec.ts`. La etapa final `quality-artifacts/statistics-pie/frontend-tests.log` registra **102 ejecuciones aprobadas: 34 casos por cada proyecto Chromium, Firefox y WebKit**, cero fallidas. `final-results/.last-run.json` confirma estado passed. El manifiesto y los SHA-256 actuales coinciden para el componente principal, el gráfico circular, el CSS y el archivo de pruebas.

| Cobertura | Evidencia en la suite actual |
|---|---|
| Acceso y navegación | Página independiente, menú activo, recarga, regreso a Mis citas y ausencia de consultas estadísticas allí |
| Autorización de interfaz | Redirección de cliente, administrador, barbero pendiente e invitado; respuesta de sesión prevalece sobre rol cacheado |
| Períodos | Hoy, semana, mes, año y personalizado; zona Santiago; actualización automática |
| Validación | Fechas invertidas, rango excesivo o vacío; no consulta ni muestra resultados anteriores |
| Indicadores y gráficos | Cuatro KPI; gráfico circular de centro lleno; proporciones, colores, leyenda, selección y gráfico de líneas |
| Sin registros / sin precios | Indicadores y avisos, ausencia de gráficos sin atenciones y ausencia de línea cuando no hay precios |
| Errores y concurrencia | Carga, reintento, respuesta tardía cancelada y evento de actualización de agenda |
| Adaptabilidad y temas | Original, Claro y Oscuro; anchos de 320, 390, 768, 1024, 1366 y 1920 px; sin desbordamiento horizontal de la página |
| Accesibilidad | Teclado, Enter/Espacio, etiquetas, tablas textuales y AXE con WCAG 2 A/AA y 2.1 AA en el componente |
| Servicios extremos | Un servicio ocupa el círculo; veinte servicios mantienen leyenda y colores; omisión de etiquetas interiores sin espacio |

Los tests de navegador interceptan la API y utilizan un reloj y datos controlados. Verifican la interfaz real, pero no constituyen una prueba de extremo a extremo con la API y la base de datos reales. Las pruebas backend verifican las reglas separadamente.

### Registros de etapas previas

Se localizaron 231 ejecuciones aprobadas en la ampliación inicial, 270 en la separación de la página y nueve en una comprobación enfocada de interacción. Algunas incluyen otros archivos y versiones anteriores del gráfico. No deben sumarse a las 102 finales como casos distintos ni trasladarse al consolidado histórico. Los intentos iniciales fallidos se conservan como antecedentes y no se presentan como resultados de la ejecución final.

El registro final de `astro check` para la etapa circular indica cero errores, cero advertencias y cuatro sugerencias preexistentes en 134 archivos; el build registra 19 páginas y finalización satisfactoria. Son evidencia auxiliar de compilación de esa etapa, no mediciones de rendimiento.

### Párrafo listo para agregar al final de 7.5.2

Para la interfaz ampliada de estadísticas se revisó un registro final de 102 ejecuciones aprobadas, correspondientes a 34 casos en cada uno de los proyectos Chromium, Firefox y WebKit. Se comprobaron la navegación a la página independiente, los filtros, los indicadores, ambos gráficos, los estados sin registros, el teclado y la accesibilidad automatizada, además de la adaptación a distintos anchos y a los tres temas visuales. Estas pruebas utilizan respuestas controladas de la API y se documentan por separado de la verificación del 5 de diciembre.

## Verificaciones pendientes o sin evidencia suficiente

| Verificación | Estado documental |
|---|---|
| Recorrido navegador → API real → PostgreSQL para la nueva página | Pendiente de evidencia; las baterías separadas no prueban esa integración completa |
| Accesibilidad manual con lector de pantalla, ampliación y uso táctil real | Pendiente; AXE y geometría automatizada tienen alcance acotado |
| Rendimiento del endpoint y volumen elevado / concurrencia | Pendiente de medición; no se entregan latencias, percentiles ni umbrales inventados |
| Flujo de estadísticas en el entorno desplegado | Pendiente de evidencia de despliegue y aceptación; no se deduce de los tests locales |
| Errores 404/500, cuenta deshabilitada y sesión expirada en este endpoint específico | Comportamiento identificado en el código; la suite específica no cubre expresamente todas estas variantes |

Se mantiene la separación Backend/Frontend de 7.5.1 y 7.5.2. No se agrega un nuevo total global, una tasa de aprobación del sistema actual ni una afirmación de validación exhaustiva.

## Reproducción futura, sin ejecución durante esta tarea

Desde `Frontend`, puede ejecutarse `npx playwright test tests/professional-statistics.spec.ts` con los tres navegadores instalados. La configuración existente genera una compilación de prueba y utiliza respuestas controladas. Para backend se requiere preparar por separado una base descartable `/schedule_tests`, con el esquema y restricciones de prueba correctos, y definir `SCHEDULE_TEST_DATABASE_URL` antes de ejecutar `node --test tests/professional-statistics-postgres.test.cjs` desde `backend`. No utilizar una base de producción ni declarar aprobación si la suite resulta omitida.
''')

# Evidence: copies, hashes and checks, never modifying software files.
for src, dst in [
 ('quality-artifacts/statistics-pie/frontend-tests.log','frontend-estadisticas-final.log'),
 ('quality-artifacts/statistics-pie/change-manifest.json','manifiesto-grafico-circular.json'),
 ('quality-artifacts/professional-statistics/change-manifest.json','manifiesto-ampliacion.json'),
 ('quality-artifacts/statistics-pie/scope-checks.json','alcance-grafico-circular.json'),
 ('quality-artifacts/statistics-pie/check.log','frontend-check.log'),
 ('quality-artifacts/statistics-pie/build.log','frontend-build.log'),
 ('quality-artifacts/statistics-pie/final-results/.last-run.json','frontend-ultimo-resultado.json'),
]: shutil.copy2(ROOT/src, EVI/dst)
backend_rows = [json.loads(line) for line in (ROOT/'quality-artifacts/professional-statistics/backend-final-results.ndjson').read_text(encoding='utf-8-sig').splitlines() if line.strip()]
stats_rows = [r for r in backend_rows if r.get('file')=='professional-statistics-postgres.test.cjs']
(EVI/'backend-estadisticas-resultados.ndjson').write_text('\n'.join(json.dumps(r,ensure_ascii=False) for r in stats_rows)+'\n',encoding='utf8')
shotroot=ROOT/'quality-artifacts/statistics-pie/final-results'
for suffix,name in [('original-1366-chromium','estadisticas-profesionales.png'),('original-390-chromium','estadisticas-profesionales-movil.png')]:
 matches=[p for p in shotroot.rglob('pagina-estadisticas.png') if suffix in str(p.parent)]
 assert len(matches)==1
 shutil.copy2(matches[0],LAT/'figuras'/name)
srcpaths=[
 'Frontend/package.json','Frontend/package-lock.json','Frontend/src/pages/estadisticas-profesionales.astro',
 'Frontend/src/components/ProfessionalSidebar.astro','Frontend/src/components/ProfessionalStatistics.tsx',
 'Frontend/src/components/ServiceAttentionChart.tsx','Frontend/src/lib/statisticsPeriod.ts','Frontend/src/lib/access.ts',
 'Frontend/src/styles/professional-statistics.css','Frontend/tests/professional-statistics.spec.ts',
 'backend/src/index.ts','backend/src/routes/profesional.ts','backend/src/controllers/profesional.ts',
 'backend/src/services/professionalStatistics.ts','backend/src/services/businessTime.ts',
 'backend/src/services/reservationLifecycle.ts','backend/src/middleware/auth.ts',
 'backend/prisma/schema.prisma','backend/tests/professional-statistics-postgres.test.cjs'
]
hashes={p:hashlib.sha256((ROOT/p).read_bytes()).hexdigest() for p in srcpaths}
(EVI/'fuentes-sha256.json').write_text(json.dumps(hashes,indent=2),encoding='utf8')
gitlog=subprocess.check_output(['git','log','-8','--date=iso','--format=%h %ad %s'],text=True,encoding='utf8')
(EVI/'git-historial-reciente.txt').write_text(gitlog,encoding='utf8')
gitdiff=subprocess.check_output(['git','diff','HEAD','--','backend/prisma'],text=True,encoding='utf8')
assert not gitdiff.strip()
(EVI/'prisma-comparacion.txt').write_text('git diff HEAD -- backend/prisma\nResultado: sin diferencias en archivos versionados.\n',encoding='utf8')

# LaTeX: all table fragments explicitly target existing environments.
def esc(s):
    return ''.join({'\\':r'\textbackslash{}','&':r'\&','%':r'\%','$':r'\$','#':r'\#','_':r'\_','{':r'\{','}':r'\}','~':r'\textasciitilde{}','^':r'\textasciicircum{}'}.get(c,c) for c in s)
def texfile(name,s): (LAT/name).write_text(s.strip()+'\n',encoding='utf8')
def row(*cells): return ' & '.join(esc(c) for c in cells)+r' \\ \hline'+'\n'

texfile('Capitulo_01.tex',r'''% AGREGAR en 1.4, tras el párrafo «Desde la perspectiva del cliente...»,
% antes de «La propuesta busca facilitar...». No agregar section/chapter.
Para el profesional, la consulta de indicadores de atenciones e ingresos referenciales por período complementa las herramientas de organización de su actividad.
''')
texfile('Capitulo_02_Prosa.tex','% REEMPLAZAR solo el ítem 3 de la enumeración de 2.2.\n'+r'\item '+esc('Mejorar la organización de los horarios de atención y la gestión de reservas de los profesionales, y facilitar la consulta de indicadores de su actividad e ingresos referenciales.')+'\n\n% AGREGAR después del párrafo de frontend en 2.4.\n'+esc(tech)+r' \cite{recharts_documentacion,recharts_licencia}.'+'\n')
texfile('Capitulo_02_Tabla_2_1.tex','% AGREGAR después de React DENTRO de la Tabla 2.1 existente.\n'+row('Recharts','Gráficos interactivos y adaptables de atenciones por servicio e ingresos referenciales.','Versión 3.11.3; dependencias instaladas del frontend, package-lock.json y componentes .tsx. Licencia MIT.'))
texfile('Capitulo_02_Tabla_2_7.tex','% AGREGAR después de React DENTRO de la tabla de la sección 2.7.\n'+row('Recharts','Biblioteca utilizada con React y TypeScript para el gráfico circular de atenciones por servicio y el gráfico de líneas de ingresos referenciales. Versión 3.11.3, licencia MIT.'))
texfile('Capitulo_03_RF_23.tex','% REEMPLAZAR solo la fila RF_23 DENTRO de la Tabla 3.2.\n'+row('RF_23','Estadísticas',rf))
texfile('Capitulo_03_DE_16.tex','% AGREGAR después de DE_15 DENTRO de la Tabla 3.4.\n% Total de interfaces de entrada: 16; conservar DE_01 a DE_15.\n'+row('DE_16','Consulta de estadísticas profesionales',de))
texfile('Capitulo_03_IS_09.tex','% REEMPLAZAR solo IS_09 DENTRO de la Tabla 3.5.\n'+row('IS_09','Estadísticas profesionales',is09,'Página independiente de estadísticas profesionales.'))

cutex=r'''% REEMPLAZAR la tabla completa de CU_13 en 5.2.13 y el párrafo posterior.
% CONSERVAR el comando de título que produce 5.2.13; no duplicarlo aquí.
% El ancho mantiene la proporción aproximada de la tabla del PDF (20/80).
\begingroup
\small
\setlength{\tabcolsep}{4pt}
\renewcommand{\arraystretch}{1.12}
\begin{longtable}{|p{0.19\textwidth}|p{\dimexpr0.81\textwidth-4\tabcolsep-3\arrayrulewidth\relax}|}
\hline
\multicolumn{2}{|l|}{\textbf{CU\_13: Consultar estadísticas profesionales}} \\ \hline
\textbf{Ítem} & \textbf{Descripción} \\ \hline
\endfirsthead
\hline
\multicolumn{2}{|l|}{\textit{Continuación de CU\_13: Consultar estadísticas profesionales}} \\ \hline
\textbf{Ítem} & \textbf{Descripción} \\ \hline
\endhead
'''
for key,value in cu:
    if isinstance(value,list):
        # Continuation rows keep each step breakable between pages.
        for i,v in enumerate(value):
            cutex += row(key if i==0 else '',f'{i+1}. {v}')
    else: cutex += row(key,value)
cutex+=r'''\end{longtable}
\endgroup

El caso de uso CU\_13 permite consultar la actividad del profesional por período mediante indicadores, gráficos de atenciones por servicio e ingresos referenciales y el desglose de citas por estado. Se relaciona con RF\_21 y RF\_23, manteniendo la correspondencia con la matriz de trazabilidad.
'''
texfile('Capitulo_05_CU_13.tex',cutex)
texfile('Capitulo_05_Matriz.tex','% REEMPLAZAR solo la fila RF_23 DENTRO de la matriz existente de 5.3.\n'+row('RF_23',trace,'CU_13'))
texfile('Capitulo_06_Tabla_6_3.tex','% REEMPLAZAR solo la fila de estadísticas DENTRO de la Tabla 6.3.\n'+row('GET','/api/profesional/estadisticas','Consultar indicadores propios, atenciones por servicio, ingresos referenciales agrupados temporalmente y citas por estado.','Query obligatoria: desde y hasta, formato YYYY-MM-DD; entre 1 y 366 días inclusivos en America/Santiago. JWT de barbero autorizado.'))
texfile('Capitulo_06_Reglas.tex',r'''% AGREGAR después de la Tabla 6.3, sin crear una sección numerada.
La consulta de estadísticas profesionales obtiene el perfil desde la sesión y restringe la información a sus propias citas. Las fechas \texttt{desde} y \texttt{hasta} son obligatorias, se interpretan en \texttt{America/Santiago} y admiten entre 1 y 366 días inclusivos. No se aceptan identificadores profesionales ni parámetros adicionales. El servicio devuelve el resumen de indicadores, las atenciones agrupadas por servicio, la serie temporal de ingresos y la distribución de citas por estado. La serie se agrupa por hora para un día, por día para períodos de hasta 62 días y por mes para los restantes, completando con cero los intervalos sin actividad.

El total de citas considera los estados distintos de disponible dentro del período. Para contabilizar una atención realizada, el intervalo reservado debe haber terminado y tener duración positiva. Se incluyen las citas finalizadas sin respuesta negativa del cliente y las confirmadas con asistencia positiva. Las demás citas no contribuyen a las atenciones ni a los ingresos. Cada cita se cuenta una sola vez, sin unir sus reseñas ni su historial de estados.

Las atenciones se agrupan por el identificador del servicio; si no existe, se utiliza el nombre histórico reservado. El servicio más solicitado corresponde a la mayor cantidad de atenciones, indicando los empates. Los ingresos suman exclusivamente \texttt{precioReservado} no negativo. Las atenciones sin ese precio se mantienen en las cantidades y se excluyen del total monetario y del promedio; se informa que el monto es parcial. El ingreso promedio se calcula sobre las atenciones con precio y se redondea al peso; si no existen, se muestra cero. El precio actual del catálogo no reemplaza al precio histórico.

Los ingresos mostrados son referenciales y corresponden al valor de los servicios realizados. No representan pagos efectivamente verificados por la plataforma.

Las validaciones de la ruta responden con 400 ante parámetros inválidos, 401 ante una sesión ausente o inválida, 403 ante falta de autorización, 404 si no existe el perfil profesional y 500 ante un fallo no previsto. Sin registros se devuelven cantidades en cero, ningún servicio más solicitado y una serie temporal sin actividad. La respuesta utiliza \texttt{Cache-Control: no-store}.
''')
texfile('Capitulo_06_Interfaz.tex','% AGREGAR al final de 6.3.5, tras la última interfaz y antes de 6.4.\n'+r'\par\noindent\textbf{Interfaz de estadísticas profesionales}'+'\n\n'+esc(ui)+r' La Figura~\ref{fig:estadisticas-profesionales-cbc} muestra la página completa en un entorno de pruebas con datos controlados.'+'\n\n'+r'''\begin{figure}[htbp]
    \centering
    \includegraphics[width=0.95\textwidth,height=0.80\textheight,keepaspectratio]{figuras/estadisticas-profesionales.png}
    \caption{Interfaz de estadísticas profesionales de Conce Barber Club}
    \label{fig:estadisticas-profesionales-cbc}
\end{figure}
''')
texfile('Capitulo_06_Modelo_Conservar.tex',r'''% NO reemplazar figuras, tablas ni diccionario de datos.
% Nota opcional para AGREGAR al final de la explicación de 6.2:
Las estadísticas profesionales se calculan a partir de las citas, los servicios y las respuestas de asistencia ya registrados, utilizando el precio histórico conservado en cada reserva. Los indicadores y series temporales se generan durante la consulta y no requieren una entidad adicional.
''')
texfile('Capitulo_07_Desarrollo.tex','% AGREGAR en 7.2.4, antes de «La implementación de estas funcionalidades requirió...».\n'+esc(iteration)+r'''

% AGREGAR en 7.1.1, después de la Tabla 7.1.
El servicio \texttt{backend/src/services/professionalStatistics.ts} concentra la consulta agregada de estadísticas. El controlador de profesionales valida el período y obtiene el perfil autenticado antes de solicitar los indicadores, las atenciones por servicio, los ingresos referenciales y el desglose por estado.

% AGREGAR en 7.1.2, después de la Tabla 7.2.
La página \texttt{estadisticas-profesionales.astro} incorpora el componente \texttt{ProfessionalStatistics.tsx}, que administra los filtros y resultados. \texttt{ServiceAttentionChart.tsx} representa el gráfico circular y \texttt{statisticsPeriod.ts} reúne las reglas de los períodos y sus tipos. La presentación se adapta mediante \texttt{professional-statistics.css} y estilos compartidos del panel profesional.

% AGREGAR al final del primer párrafo de 7.6.
La ampliación de estadísticas profesionales incorporó indicadores, filtros temporales y gráficos de atenciones e ingresos referenciales en una página independiente.
''')
texfile('Capitulo_07_Pruebas.tex',r'''% EN 7.5, REEMPLAZAR únicamente «las funcionalidades de la versión actual del sistema»
% por «las funcionalidades de la versión evaluada en esa fecha».
% CONSERVAR las Tablas 7.4, 7.5 y 7.6 y sus cifras del 5 de diciembre.

% AGREGAR al final de 7.5.1, antes del título 7.5.2.
Como verificación adicional de la ampliación de estadísticas profesionales, se revisaron los registros de diez pruebas de integración con PostgreSQL y HTTP, todas aprobadas. Los casos comprueban las condiciones de atención realizada, la agrupación por servicio, los precios históricos, los ingresos referenciales, las fechas civiles de Santiago, la ausencia de duplicaciones y las restricciones de acceso. Estos resultados se conservan por separado de la batería del 5 de diciembre y no modifican sus totales.

% AGREGAR al final de 7.5.2, antes del título 7.5.3.
Para la interfaz ampliada de estadísticas se revisó un registro final de 102 ejecuciones aprobadas, correspondientes a 34 casos en cada uno de los proyectos Chromium, Firefox y WebKit. Se comprobaron la navegación a la página independiente, los filtros, los indicadores, ambos gráficos, los estados sin registros, el teclado y la accesibilidad automatizada, además de la adaptación a distintos anchos y a los tres temas visuales. Estas pruebas utilizan respuestas controladas de la API y se documentan por separado de la verificación del 5 de diciembre.

No se dispone de evidencia suficiente para una verificación de extremo a extremo de la nueva página con API y base de datos reales, una evaluación manual completa de accesibilidad o mediciones de rendimiento bajo carga. Estas comprobaciones permanecen pendientes.
''')
texfile('Capitulo_08.tex',r'''% AGREGAR al final del párrafo de barberos en 8.1.
También se abordarán la consulta de estadísticas profesionales, la selección de períodos y la interpretación de sus indicadores y gráficos.

% REEMPLAZAR solo la primera oración de «Además, se presentarán las estadísticas...» en 8.2.2.
% CONSERVAR la oración posterior sobre notificaciones.
Además, se enseñará a ingresar a Estadísticas desde el menú lateral, seleccionar períodos y consultar los indicadores, el gráfico circular de atenciones por servicio y el gráfico de líneas de ingresos referenciales. Se explicarán la diferencia entre citas registradas y atenciones realizadas, el uso de precios históricos y los avisos por falta de datos. Los participantes practicarán la consulta textual de los valores y reconocerán que los ingresos corresponden al valor de servicios realizados y no a pagos verificados. También se presentarán las funciones de mensajería interna y las reseñas y calificaciones recibidas.

% EN Tabla 8.1, fila «Agenda profesional», REEMPLAZAR solo «estadísticas» por:
% estadísticas por período e interpretación de indicadores y gráficos
% AGREGAR al resultado esperado: e interpretar sus estadísticas profesionales.
% CONSERVAR las demás celdas y la duración de 75 min.
''')
texfile('Capitulo_09.tex',r'''% AGREGAR después del párrafo de cuarta iteración, antes de las pruebas del 5 de diciembre.
La ampliación de las estadísticas profesionales permitió consultar la actividad del barbero por período mediante indicadores y gráficos de atenciones por servicio e ingresos referenciales. Esta información complementa la organización de su actividad, manteniendo el acceso restringido al profesional y diferenciando el valor de los servicios realizados de los pagos efectivamente verificados.

% REEMPLAZAR solo la última viñeta de 9.1 dentro del itemize existente.
\item Evaluar una eventual integración de pagos electrónicos, mecanismos de moderación de reseñas públicas y análisis profesionales adicionales, como comparaciones entre períodos o indicadores por horario, sobre la base de las estadísticas de atenciones e ingresos referenciales ya implementadas.
''')
texfile('Anexo_A.tex','% AGREGAR filas al final de la tabla de términos existente, antes de su cierre.\n'+
row('Atención realizada','Cita cuyo intervalo terminó y tiene duración positiva, finalizada sin respuesta negativa del cliente o confirmada con asistencia positiva. Se contabiliza una sola vez.')+
row('Ingreso referencial','Suma de los precios históricos disponibles de las atenciones realizadas. No corresponde a pagos verificados, ganancias netas ni registros contables.')+
row('Precio histórico','Valor del servicio conservado en precioReservado al registrar la reserva; no se reemplaza por el precio actual del catálogo para las estadísticas.')+
row('Ingreso promedio por atención','Ingreso referencial dividido por la cantidad de atenciones con precio histórico válido, redondeado al peso; cero si no existen atenciones con precio.'))
texfile('Anexo_C.tex',r'''% CONSERVAR la fila GET /api/profesional/estadisticas de la Tabla C.1.
% AGREGAR después de la tabla.
La consulta de estadísticas profesionales recibe únicamente \texttt{desde} y \texttt{hasta}, en formato YYYY-MM-DD, para períodos de entre 1 y 366 días inclusivos en \texttt{America/Santiago}. Requiere una sesión de barbero autorizado y obtiene el profesional desde su cuenta. Devuelve los indicadores, las atenciones por servicio, los ingresos referenciales agrupados temporalmente y las citas por estado, sin exponer información de otros profesionales. Los importes corresponden al valor de los servicios realizados y no a pagos verificados.
''')
texfile('Anexo_D.tex',r'''% EN Tabla D.1, AGREGAR al final de la celda de actividades de «Cuarta iteración»:
Ampliación de estadísticas profesionales con filtros, indicadores y gráficos, en página independiente (9 de diciembre de 2026).

% AGREGAR después del párrafo posterior a la Tabla D.1:
La ampliación de estadísticas profesionales del 9 de diciembre complementa la cuarta iteración. Su implementación se verificó en la copia de trabajo del repositorio, sin identificar un commit propio para esta mejora; se conservan las referencias Git de los avances anteriores.

% EN Tabla D.3, AGREGAR al final de las actividades de «Implementación»:
y estadísticas profesionales.

% AGREGAR después de la Tabla D.3; conservar las cifras históricas de Verificación.
Los registros adicionales de pruebas de estadísticas profesionales se describen por separado en los apartados de backend y frontend de la Sección 7.5, sin alterar los resultados consolidados del 5 de diciembre de 2026.
''')
texfile('Anexo_E.tex',r'''% CONSERVAR la fila CU_13 de la Tabla E.1 (identificador, nombre y actor correctos).
% AGREGAR después de la tabla:
CU\_13 comprende la consulta de indicadores, atenciones por servicio e ingresos referenciales por período mediante gráficos y valores textuales. Su especificación actualizada se presenta en el Capítulo 5, manteniendo al Barbero como actor principal y la relación con RF\_23.
''')
texfile('Referencias_Recharts.bib',r'''@misc{recharts_documentacion,
  author = {{Recharts Group}},
  title = {{Recharts}: A composable charting library built on {React} components},
  url = {https://recharts.github.io/},
  note = {Disponible en: \url{https://recharts.github.io/}. Consultado el 9 de diciembre de 2026},
  urldate = {2026-12-09}
}

@misc{recharts_licencia,
  author = {{Recharts Group}},
  title = {The {MIT} License ({MIT})},
  url = {https://github.com/recharts/recharts/blob/main/LICENSE},
  note = {Disponible en: \url{https://github.com/recharts/recharts/blob/main/LICENSE}. Consultado el 9 de diciembre de 2026},
  urldate = {2026-12-09}
}
''')

put(Path('Actualizacion_LaTeX/LEEME_Integracion.md'),'''# Integración en Overleaf

Los archivos son fragmentos, no un reemplazo completo del informe. No se encontró el proyecto fuente LaTeX de la versión (56); los .tex de docs son documentos auxiliares con otro formato. No se modificaron esos originales ni el PDF de referencia.

1. Conservar una copia del proyecto de Overleaf y sus correcciones previas. Importar los fragmentos por ubicación, siguiendo sus comentarios AGREGAR/REEMPLAZAR/CONSERVAR; no incluir todos los archivos secuencialmente como un capítulo nuevo.
2. Los archivos que contienen filas se pegan **dentro de las tablas existentes**, reemplazando solo la fila indicada o agregando una fila donde se señala. Mantener encabezados, columnas, anchos, captions, labels y continuaciones del original. No agregar otra Tabla 2.1, 3.2, 3.4, 3.5 o 6.3.
3. En archivos mixtos, cada bloque tiene su propia ubicación. Los comandos `item` reemplazan un ítem dentro de una enumeración existente. No se deben pegar fuera de ella ni duplicar los títulos de sección.
4. CU_13 se entrega como tabla completa de dos columnas con longtable, encabezado repetido y pasos en filas separadas para permitir saltos de página. Mantener el comando de título existente de 5.2.13. Se utiliza la familia tipográfica heredada, sin agregar estilos de otro documento.
5. Copiar `figuras/estadisticas-profesionales.png` al directorio figuras del proyecto, o ajustar solo el prefijo si el informe usa otro directorio. El fragmento de interfaz utiliza `graphicx`. Mantener la captura íntegra y su proporción. La imagen móvil es de apoyo y no necesita otra figura.
6. Incorporar las dos entradas de Referencias_Recharts.bib a la base bibliográfica existente y usar el mismo estilo ya configurado. Se utiliza `cite`, compatible con la gestión bibliográfica habitual. Si el proyecto emplea una macro de cita propia, conservarla. Las entradas incluyen URL y fecha en `note` para estilos BibTeX tradicionales: si el estilo original ya imprime `url` y `urldate`, retirar la repetición en `note` para evitar duplicados. No cambiar el estilo bibliográfico global.
7. El fragmento usa `ref` y `label` para la figura nueva. Dejar que LaTeX actualice la numeración y el índice de figuras. No cambiar manualmente etiquetas ni números existentes.
8. Recompilar con el motor y la configuración del informe original, revisar saltos de las tablas, legibilidad de la captura, enlaces y referencias bibliográficas. La compilación integral queda por verificar en Overleaf porque falta el proyecto fuente completo y no hay un motor TeX disponible en PATH en este entorno.

## Archivos y destino

| Archivo | Destino |
|---|---|
| Capitulo_01.tex | Frase en 1.4 |
| Capitulo_02_Prosa.tex | Ítem 3 de 2.2 y párrafo en 2.4 |
| Capitulo_02_Tabla_2_1.tex | Nueva fila Recharts en Tabla 2.1 |
| Capitulo_02_Tabla_2_7.tex | Nueva fila Recharts en tabla de 2.7 |
| Capitulo_03_RF_23.tex | Reemplazo de RF_23, Tabla 3.2 |
| Capitulo_03_DE_16.tex | Nueva entrada al final de Tabla 3.4 |
| Capitulo_03_IS_09.tex | Reemplazo de IS_09, Tabla 3.5 |
| Capitulo_05_CU_13.tex | Tabla completa y párrafo de 5.2.13 |
| Capitulo_05_Matriz.tex | Fila RF_23, sección 5.3 |
| Capitulo_06_Tabla_6_3.tex | Fila del endpoint existente |
| Capitulo_06_Reglas.tex | Explicación breve después de Tabla 6.3 |
| Capitulo_06_Interfaz.tex | Encabezado sin número, descripción y nueva figura al final de 6.3.5 |
| Capitulo_06_Modelo_Conservar.tex | Nota opcional de 6.2; modelos intactos |
| Capitulo_07_Desarrollo.tex | Párrafos en 7.1.1, 7.1.2, 7.2.4 y 7.6 |
| Capitulo_07_Pruebas.tex | Precisión temporal de 7.5 y evidencia separada en 7.5.1/7.5.2 |
| Capitulo_08.tex | Capacitación en 8.1, 8.2.2 y cambios de celdas en Tabla 8.1 |
| Capitulo_09.tex | Párrafo de conclusiones y última viñeta de 9.1 |
| Anexo_A.tex | Nuevas definiciones en la tabla existente |
| Anexo_C.tex | Nota después de Tabla C.1 |
| Anexo_D.tex | Celdas específicas de Tablas D.1/D.3 y notas posteriores |
| Anexo_E.tex | Nota de alcance, con fila CU_13 intacta |
| Referencias_Recharts.bib | Dos entradas para la bibliografía existente |

No se entrega contenido sustitutivo para el Capítulo 4 ni para los Anexos B y F porque deben conservarse. La lista completa de decisiones se encuentra en Resumen_Cambios_Estadisticas.md.
''')

matrix = [
 ('1','1.4, Justificación de la propuesta','Agregar una frase sobre indicadores profesionales.'),
 ('1','1.5 y 1.6, objetivos del proyecto','Conservar objetivos generales y específicos del proyecto de título.'),
 ('2','2.2, objetivo específico 3 del software','Complementar con consulta de indicadores e ingresos referenciales; conservar numeración.'),
 ('2','2.4, Tabla 2.1 y tabla de 2.7','Agregar Recharts 3.11.3, propósito, integración y licencia; conservar otras versiones y filas.'),
 ('3','3.4 / Tabla 3.2 / RF_23','Reemplazar descripción; conservar identificador y total de RF.'),
 ('3','3.5 / Tabla 3.3 / RNF','Conservar los RNF existentes; aplicar los de calidad ya definidos.'),
 ('3','3.6 / Tabla 3.4 / DE_16','Agregar Consulta de estadísticas profesionales; entradas pasan de 15 a 16.'),
 ('3','3.7 / Tabla 3.5 / IS_09','Reemplazar datos y medio de salida; salidas permanecen en 16.'),
 ('4','Evaluación de factibilidad y tablas económicas','Conservar íntegramente; no se identifican costos adicionales de licencia o servicios.'),
 ('5','5.2.13 / CU_13','Reemplazar especificación completa y párrafo explicativo; conservar Barbero.'),
 ('5','5.3 / fila RF_23 de la matriz','Ampliar descripción; conservar RF_23–CU_13 y otras relaciones.'),
 ('5','Figuras 5.1 y 5.3 y otros casos de uso','Conservar; CU_13 y actor ya están representados.'),
 ('6','6.1 / Tabla 6.3','Reemplazar fila del GET existente y agregar explicación de reglas.'),
 ('6','6.2 / MER, relacional, claves e integridad','Conservar diagramas y tablas; nota explicativa opcional.'),
 ('6','6.3.5 / nueva figura','Agregar descripción y captura de Estadísticas profesionales; numeración automática y label nuevo.'),
 ('6','Otras figuras e interfaz / arquitectura','Conservar contenido y etiquetas; la nueva figura desplaza automáticamente números posteriores.'),
 ('7','7.1.1 y 7.1.2','Agregar dos párrafos de archivos relevantes; conservar Tablas 7.1 y 7.2.'),
 ('7','7.2.4, cuarta iteración','Agregar ampliación de estadísticas; mantener cuatro iteraciones y commits previos.'),
 ('7','7.5, 7.5.1 y 7.5.2','Precisar versión evaluada y agregar evidencia adicional separada de backend/frontend.'),
 ('7','Tablas 7.4, 7.5 y 7.6','Conservar resultados del 5 de diciembre; no recalcular 3.077 ejecuciones.'),
 ('7','7.6, conclusión del capítulo','Agregar una frase de la ampliación; conservar cifras históricas.'),
 ('8','8.1, 8.2.2 y Tabla 8.1','Complementar capacitación de barberos y celdas de Agenda profesional; conservar duración estimada.'),
 ('8','Despliegue y estrategia restante','Conservar; no afirmar que la nueva página se verificó en producción.'),
 ('9','Conclusiones','Agregar párrafo de alcance de estadísticas; conservar resultados y cifras históricas.'),
 ('9','9.1, última viñeta','Distinguir estadísticas implementadas de análisis adicionales futuros.'),
 ('Referencias','Bibliografía','Agregar documentación oficial y licencia MIT de Recharts, conservando el formato existente.'),
 ('A','Tabla de términos','Agregar cuatro definiciones relacionadas con estadísticas.'),
 ('B','Antecedentes exploratorios','Conservar íntegro.'),
 ('C','Tabla C.1 y nota posterior','Conservar fila de ruta/método/acceso; agregar nota de consulta ampliada.'),
 ('D','D.1 / Tabla D.1; D.3 / Tabla D.3','Complementar cuarta iteración e implementación, con evidencia adicional separada.'),
 ('D','D.2 y D.4','Conservar estimaciones cualitativas y resultados históricos.'),
 ('E','Tabla E.1 / CU_13','Conservar fila correcta; agregar nota breve de alcance actualizado.'),
 ('F','Tabla F.1 / diccionario','Conservar íntegro; no hay estructura nueva para estadísticas.')
]
table='| Capítulo o anexo | Sección, tabla o elemento | Acción |\n|---|---|---|\n'+'\n'.join('| '+' | '.join(r)+' |' for r in matrix)
put(Path('Resumen_Cambios_Estadisticas.md'),f'''# Actualización de estadísticas profesionales de Conce Barber Club

Fecha de referencia: **9 de diciembre de 2026**, America/Santiago.

## Base y alcance

Se utilizó el informe `2026_2_IECI_FINAL_PT_VALD___FloresCares (56).pdf`, de 143 páginas, con autorización expresa del usuario para sustituir la referencia nominal «(56)(1)». Las páginas citadas en esta entrega son las impresas en el informe, no el índice físico del PDF.

La fuente de verdad es la copia de trabajo actual del software. Se revisaron frontend, página, navegación, dependencias instaladas, endpoint, middleware, controlador, servicio, consulta Prisma, esquema, pruebas y cambios de Git. No se modificó el software ni el PDF original. Los fragmentos conservan identificadores y se limitan a estadísticas; no se documentan cambios de geolocalización, reseñas, reservas o infraestructura ajenos a este módulo.

La mejora incorpora una página independiente, cinco opciones temporales, cuatro indicadores, un gráfico circular tradicional y un gráfico de líneas, además de valores textuales, reglas de cálculo y desglose de citas por estado. Usa **Recharts 3.11.3**, límite de **366 días inclusivos** y zona **America/Santiago**.

## Decisiones principales

- Ampliar **RF_23** y **CU_13**, conservando su relación y el actor Barbero; no agregar RF ni CU.
- Agregar **DE_16**, pues la Tabla 3.4 no contiene otra interfaz estadística; actualizar solo el total de entradas a 16. Ampliar **IS_09**, sin cambiar el total de salidas.
- Conservar RNF, diagramas de casos de uso, modelo de datos, evaluación económica y resultados históricos del 5 de diciembre.
- Incorporar una captura real de Playwright de la interfaz con **datos controlados de prueba**, identificados como tales; no representa actividad real de profesionales.
- Documentar evidencia adicional: diez pruebas backend de estadísticas aprobadas y 102 ejecuciones frontend aprobadas, sin sumarlas al consolidado histórico ni afirmar una nueva ejecución durante esta tarea.

> {notice}.

## Reglas que requieren especial cuidado al integrar el texto

Una cita finalizada sin respuesta de asistencia puede contarse; una confirmada requiere respuesta positiva. En ambos casos el intervalo debe terminar y tener duración positiva. Una respuesta negativa excluye la atención. El total de citas sigue siendo independiente de estas reglas.

Los ingresos utilizan solo `precioReservado` válido. Una atención sin precio sigue aportando a la cantidad y al gráfico circular, pero no a ingresos ni al denominador del promedio. No se utiliza el precio actual del catálogo. El promedio se redondea al peso. En caso de empate se informa tal condición. Los porcentajes se calculan en el frontend; el backend devuelve cantidades.

## Estado de Git y límites de atribución

El último commit revisado es `2ce96c2`, del 30 de noviembre de 2026. Los archivos nuevos del servicio de estadísticas, la página, el gráfico circular y sus pruebas están sin seguimiento, junto con modificaciones de archivos existentes. No hay un commit identificado del 9 de diciembre para esta ampliación. La fecha procede del alcance solicitado y de los artefactos locales; no se inventa un hito de Git.

Se encontraron registros históricos verificables y hashes coincidentes con los archivos relevantes actuales. No se dispone de evidencia de integración completa navegador–API real–PostgreSQL para esta nueva página, de evaluación manual exhaustiva de accesibilidad, ni de rendimiento bajo carga. Las limitaciones y pruebas pendientes están en [Pruebas_Estadisticas.md](Pruebas_Estadisticas.md).

## Contenido entregado

| Archivo | Contenido |
|---|---|
| [Requerimientos_Actualizados.md](Requerimientos_Actualizados.md) | RF_23 y revisión de cobertura RNF |
| [Interfaces_Actualizadas.md](Interfaces_Actualizadas.md) | DE_16, IS_09 y conteos |
| [Caso_de_Uso_13_Actualizado.md](Caso_de_Uso_13_Actualizado.md) | Especificación completa y decisión sobre diagramas |
| [Matriz_Trazabilidad_Actualizada.md](Matriz_Trazabilidad_Actualizada.md) | Fila RF_23–CU_13 |
| [Endpoint_Estadisticas.md](Endpoint_Estadisticas.md) | Contrato, autorización, reglas de negocio, agrupación y errores |
| [Tecnologias_y_Referencias.md](Tecnologias_y_Referencias.md) | Recharts, versión, licencia, bibliografía y objetivos del software |
| [Diseno_Interfaz_Estadisticas.md](Diseno_Interfaz_Estadisticas.md) | Composición, figura y procedencia de captura |
| [Desarrollo_Implantacion_Conclusiones.md](Desarrollo_Implantacion_Conclusiones.md) | Textos por capítulo y anexos afectados |
| [Pruebas_Estadisticas.md](Pruebas_Estadisticas.md) | Resultados comprobados, alcance y pendientes |
| [Impacto_Modelo_Datos.md](Impacto_Modelo_Datos.md) | Comparación con Prisma y conservación de modelos |
| [Actualizacion_LaTeX/LEEME_Integracion.md](Actualizacion_LaTeX/LEEME_Integracion.md) | Fragmentos por ubicación, referencias y figuras |
| Evidencias/ | Logs, manifiestos, resultados filtrados y hashes de las fuentes |

No se encontró el proyecto LaTeX completo del informe. Se entregan fragmentos listos para insertar por ubicación; no se construyó una copia ficticia del original. La compilación integral y la paginación definitiva deben comprobarse en Overleaf con el proyecto fuente y su preámbulo.

## Tabla final de modificaciones y conservación

{table}

Las demás secciones, tablas, figuras, requisitos y casos de uso deben conservarse. La discrepancia preexistente entre menciones de 36 RF y el catálogo que llega a RF_37 queda registrada para revisión independiente, sin alterar contenido ajeno a estadísticas.
''')

put(Path('Evidencias/LEEME.md'),'''# Evidencias de revisión

Los logs y manifiestos se copiaron de quality-artifacts; no se generaron nuevos resultados de ejecución. `backend-estadisticas-resultados.ndjson` contiene únicamente las diez filas del archivo profesional de estadísticas, extraídas sin alterar sus campos del registro backend-final-results.ndjson. El log frontend final corresponde a 102 ejecuciones de la suite específica.

Los manifiestos de etapas anteriores pueden mencionar gráficos anteriores y otros archivos. Para la implementación definitiva prevalecen el código actual y el manifiesto del gráfico circular. Los SHA-256 del controlador, servicio y prueba backend coinciden con el manifiesto de ampliación; los de componentes, CSS y prueba frontend coinciden con el manifiesto circular.

`fuentes-sha256.json` identifica las fuentes actuales revisadas. `git-historial-reciente.txt` conserva los últimos ocho commits; `prisma-comparacion.txt` deja constancia de la comparación sin diferencias. `verificacion-documental.json` registra las comprobaciones de entrega y de integridad del software realizadas durante esta tarea.

Las capturas están en Actualizacion_LaTeX/figuras. Su procedencia y el uso de datos controlados están documentados en Diseno_Interfaz_Estadisticas.md. No deben usarse como evidencia de atenciones o pagos reales.
''')
print('Documentación generada:',OUT)
print('Markdown solicitados:',len(list(OUT.glob('*.md'))))
print('Fragmentos LaTeX:',len(list(LAT.glob('*.tex'))))
