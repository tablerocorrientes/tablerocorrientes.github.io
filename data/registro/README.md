# Registro permanente del Tablero Ciudadano de Corrientes

Tablas en formato CSV (se abren con Excel, Google Sheets o cualquier herramienta de análisis) con toda la información que el tablero releva. Se completan solas en cada actualización automática de GitHub y nunca se recortan: el registro va desde el primer dato disponible hasta el final de El Niño. La información anterior a la creación del sitio (octubre de 2026) se recuperó de las series históricas que ya tenía el tablero.

| Archivo | Contenido | Desde |
|---|---|---|
| `rios.csv` | Altura de los ríos Paraná y Uruguay por puerto, con cotas de alerta y evacuación y fuente | 01/10/2026 |
| `pronosticos_rio.csv` | Pronósticos y tendencias de los organismos (INA, EBY y otros) | según disponibilidad |
| `lluvia_horaria.csv` | Lluvia medida hora por hora en cada estación (la hora indica el inicio del intervalo: 07 = de 7 a 8 h) | 12/11/2026 |
| `pronostico_lluvia_dia.csv` | Lluvia pronosticada para hoy y mañana por ciudad, en cada emisión | 03/11/2026 |
| `pronostico_lluvia_horaria_capital.csv` | Lluvia pronosticada hora por hora para Corrientes Capital, en cada emisión | 03/11/2026 |
| `pronostico_extendido.csv` | Pronóstico extendido por ciudad: probabilidad de lluvia y temperaturas | 03/11/2026 |
| `alertas.csv` | Todas las alertas vistas (SMN y COE): nivel, horario, zonas, rango de milímetros y fuente | 03/11/2026 |
| `evacuados_localidad.csv` | Evacuados y autoevacuados por localidad y fecha, con fuente | 16/10/2026 |
| `evacuados_total.csv` | Total provincial de personas fuera de sus casas | 16/10/2026 |
| `resumen_diario_lluvia.csv` | Por día y localidad: pronosticado, llovido, hora más lluviosa, alerta máxima y si la alerta cubrió las horas de mayor lluvia | 12/11/2026 |
| `inferencias.csv` | Todas las inferencias publicadas por el tablero (generales, satelitales y de calibración), una sola vez cada una, con la fecha en que se vieron por primera vez: sirve para comparar después lo inferido con lo ocurrido | 14/11/2026 |
| `satelite_lluvia.csv` | Lluvia estimada por satélite (CMORPH e IMERG) frente a la medida por estaciones, por día y localidad | 22/12/2026 |
| `calibracion_lluvia.csv` | Evolución diaria del factor de corrección de la lluvia satelital y su error, por fuente | 24/12/2026 |
| `satelite_calor.csv`, `satelite_suelo.csv`, `satelite_agua.csv`, `satelite_radar.csv` | Temperatura de la superficie (VIIRS), humedad del suelo (SMAP), agua fuera de lo normal (VIIRS) y agua nueva por radar (Sentinel-1), por localidad | 22/12/2026 |

La carpeta `historico_inicial/` conserva, sin cambios, las series de altura de los ríos Paraná y Uruguay recopiladas antes del sitio (desde el 01/10/2026), que también están incorporadas a `rios.csv`.

Además, `data/bitacora/` guarda por mes el detalle diario completo (lluvia hora por hora, pronóstico al comenzar el día y alertas) y, en `satelites_AAAA-MM.json`, la foto diaria de todos los satélites con sus inferencias, calibraciones y validaciones en el terreno, y el historial de cambios del repositorio conserva cada versión de todos los archivos.
