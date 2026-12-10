// Configuración de Anticipa (no necesita cuentas ni tokens)
const CONFIG = {
  // Mapa base claro y gratuito con edificios reales (OpenFreeMap / OpenStreetMap)
  ESTILO_MAPA: 'https://tiles.openfreemap.org/styles/positron',

  // Cámara inicial (centro de las zonas del reto)
  CENTRO: [-74.818, 10.962],
  ZOOM: 12.6,
  INCLINACION: 55,
  GIRO: -20,

  // Límite del distrito. Si existe data/limite_barranquilla.geojson se usa ese;
  // si no, se intenta descargar de datos.gov.co (puede fallar sin internet).
  LIMITE_LOCAL: 'data/limite_barranquilla.geojson',
  LIMITE_REMOTO: 'https://www.datos.gov.co/resource/74fb-mmpu.geojson',
};
