# Anticipa · Gemelo digital del riesgo de Barranquilla (web)

## Cómo correrlo
1. Abre una terminal dentro de esta carpeta.
2. `python -m http.server 8000`
3. Abre en Chrome: http://localhost:8000  (si ves una versión vieja: Ctrl + Shift + R)

No necesita cuentas ni tokens (MapLibre + OpenStreetMap + imágenes satelitales de Esri). Necesita internet para el mapa.

## Cómo moverse (como Google Maps)
- Arrastrar: mover · Rueda: acercar · Clic derecho y arrastrar (o Ctrl + arrastrar): girar e inclinar
- Botones a la derecha: acercar, alejar, girar, norte, 2D/3D y volver a la ciudad
- Botón ⧉ arriba: satélite automático al acercarse / satélite siempre / solo mapa
- Botón ☰: muestra u oculta los paneles inferiores

## Datos
La carpeta `data/` sale del modelo con `python exportar_web.py <ruta a esta carpeta>/data`
(en la carpeta `modelo/`). Si cambian el modelo, el plan o las alertas, se vuelve a exportar.

Para la demo sin depender de internet para el límite de la ciudad, guarden el límite oficial
como `data/limite_barranquilla.geojson` (datos.gov.co, Límite Distrito de Barranquilla).
