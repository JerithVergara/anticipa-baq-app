"""Corre el motor de alertas por lluvia de septiembre 2026 y deja las salidas para el mapa.

    python correr_alertas.py
    -> salidas/alertas_animacion.json, alertas_episodios.csv, alertas_validacion.csv,
       notificaciones_resumen.csv, notificaciones_simuladas.csv, alertas_resumen.json
"""
import json
from pathlib import Path

import pandas as pd

import alertas_lluvia as al
import modelo_riesgo as m

DATA, S, OUT = Path("data"), Path("data/sample"), Path("salidas")
lluvia, est, zonas, eventos = al.cargar(S / "lluvia_horaria_sep2026.csv", S / "estaciones_lluvia.csv",
                                        S / "zonas_amenaza.geojson", DATA / "eventos_limpio.csv")
eventos = eventos[eventos["fecha"] <= m.PARAMS["fecha_corte"]]          # excluye EVT-0133 (fecha futura)

Z = al.lluvia_por_zona(lluvia, est)
u_acum = al.umbrales_acumulado(eventos)
alertas = al.calcular_alertas(Z, zonas, u_acum)
epis = al.episodios(alertas, Z, zonas)

# Validación: ¿las emergencias reales de septiembre ocurrieron con la zona en alerta?
solo_int = alertas["por_intensidad"]
val = al.validar(alertas, eventos, solo_hora=solo_int)

# Notificaciones (solo hogares que aceptaron) a partir del nivel de riesgo del modelo
df = m.cargar(DATA / "inmuebles_corregido.csv", DATA / "hogares_limpio.csv", DATA / "eventos_limpio.csv")
inm = m.puntaje_total(df)
hog = pd.read_csv(DATA / "hogares_limpio.csv")
resumen, mensajes = al.notificaciones(epis, zonas, inm, hog)

al.exportar(alertas, Z, epis, val, resumen, mensajes, u_acum, OUT)
res = {
    "episodios": int(len(epis)),
    "episodios_por_nivel": epis["nivel_max"].value_counts().to_dict(),
    "emergencias_del_periodo": int(len(val)),
    "emergencias_detectadas": int(val["detectado"].sum()) if len(val) else 0,
    "emergencias_detectadas_solo_intensidad": int(val["detectado_solo_intensidad"].sum()) if len(val) else 0,
    "hogares_notificados": int(resumen["hogares_notificados"].sum()) if len(resumen) else 0,
    "hogares_sin_autorizacion": int(resumen["hogares_sin_autorizacion"].sum()) if len(resumen) else 0,
    "umbrales_acumulado_mm": u_acum,
}
(OUT / "alertas_resumen.json").write_text(json.dumps(res, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
print(json.dumps(res, ensure_ascii=False, indent=1, default=str))
print(val.to_string(index=False))
