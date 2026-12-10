"""Corre el modelo de riesgo completo y deja las salidas en salidas/.

    python correr_modelo.py
"""
import json
from pathlib import Path

import pandas as pd

import modelo_riesgo as m

DATA, OUT = Path("data"), Path("salidas")
OUT.mkdir(exist_ok=True)

df = m.cargar(DATA / "inmuebles_corregido.csv", DATA / "hogares_limpio.csv", DATA / "eventos_limpio.csv")   # correr antes correcciones.py
d = m.preparar(m.explicar(m.puntaje_total(df)))

# 1. Archivo de resultados (entregable 2)
d[m.COLS_RESULTADOS].to_csv(OUT / "resultados_riesgo.csv", index=False)

# 2. Vista funcionario (mapa con inmuebles)
f = d[m.COLS_FUNCIONARIO]
feats = [{"type": "Feature",
          "geometry": {"type": "Point", "coordinates": [round(r["longitud"], 6), round(r["latitud"], 6)]},
          "properties": {k: (None if pd.isna(v) else v.item() if hasattr(v, "item") else v)
                         for k, v in r.items() if k not in ("latitud", "longitud")}}
         for r in f.to_dict("records")]   # to_dict conserva los nombres con espacios o tildes (itertuples los dañaba)
(OUT / "inmuebles_riesgo.geojson").write_text(
    json.dumps({"type": "FeatureCollection", "features": feats}, ensure_ascii=False), encoding="utf-8")

# 3. Vista pública e indicadores (solo agregados)
zonas = m.resumen_zonas(d)
zonas.to_csv(OUT / "zonas_riesgo.csv", index=False)
(OUT / "zonas_riesgo.json").write_text(zonas.to_json(orient="records", force_ascii=False, indent=1), encoding="utf-8")
ind = m.indicadores(d)
(OUT / "indicadores.json").write_text(json.dumps(ind, ensure_ascii=False, indent=2), encoding="utf-8")

# 4. Validación
from scipy.stats import spearmanr
import copy
P0 = copy.deepcopy(m.PARAMS)
P0["pesos_A"] = {"nivel": 0.7, "factor": 0.3, "zona": 0.0}       # modelo SIN ningún dato de eventos
P0["pesos_VF"] = {**P0["pesos_VF"], "eventos": 0.0}
d0 = m.puntaje_total(df, P0)
ev = pd.read_csv(DATA / "eventos_limpio.csv", parse_dates=["fecha"])
ev = ev[ev["fecha"] <= m.PARAMS["fecha_corte"]]
e1 = ev[ev.fecha.dt.year <= 2020].groupby("id_zona").size()
e2 = ev[ev.fecha.dt.year > 2020].groupby("id_zona").size()
e1, e2 = e1.align(e2, fill_value=0)
# Validación espacial independiente: emergencias reales (eventos_historicos.csv) a menos de 200 m
# de cada inmueble, contra el puntaje del modelo SIN datos de eventos.
import numpy as np
def _dist_m(lat1, lon1, lat2, lon2):
    lat1, lon1, lat2, lon2 = map(np.radians, (lat1[:, None], lon1[:, None], lat2[None, :], lon2[None, :]))
    a = np.sin((lat2 - lat1) / 2) ** 2 + np.cos(lat1) * np.cos(lat2) * np.sin((lon2 - lon1) / 2) ** 2
    return 2 * 6371000 * np.arcsin(np.sqrt(a))
dd = _dist_m(d0["latitud"].values, d0["longitud"].values, ev["latitud"].values, ev["longitud"].values)
d0["eventos_200m"] = (dd < 200).sum(axis=1)
por_nivel = d0.groupby("nivel")["eventos_200m"].mean().reindex(["Crítico", "Alto", "Medio", "Bajo"]).round(2)

val = {
    "espacial_eventos_200m_promedio_por_nivel_modelo_sin_eventos": por_nivel.to_dict(),
    "espacial_razon_critico_vs_bajo": round(por_nivel["Crítico"] / por_nivel["Bajo"], 1),
    "espacial_spearman_puntaje_sin_eventos_vs_eventos_200m": round(spearmanr(d0["puntaje"], d0["eventos_200m"]).statistic, 3),
    "puntaje_sin_eventos_vs_eventos_previos_spearman": round(spearmanr(d0["puntaje"], d0["eventos_previos"]).statistic, 3),
    "A_sin_eventos_vs_eventos_previos_spearman": round(spearmanr(d0["A"], d0["eventos_previos"]).statistic, 3),
    "eventos_previos_promedio_por_quintil_de_puntaje_sin_eventos":
        d0.groupby(pd.qcut(d0["puntaje"], 5, labels=["Q1 (menor)", "Q2", "Q3", "Q4", "Q5 (mayor)"]),
                   observed=True)["eventos_previos"].mean().round(2).to_dict(),
    "zonas_estabilidad_eventos_2015_2020_vs_2021_2026_spearman": round(spearmanr(e1, e2).statistic, 3),
    "zonas_validacion": m.validar_con_eventos(d, ev).reset_index().to_dict(orient="records"),
    "sensibilidad_pesos_mas_menos_20pct": m.sensibilidad(df, n=200),
}
(OUT / "validacion.json").write_text(json.dumps(val, ensure_ascii=False, indent=2, default=float), encoding="utf-8")

print(json.dumps(ind, ensure_ascii=False, indent=1))
print(json.dumps({k: v for k, v in val.items() if k != "zonas_validacion"}, ensure_ascii=False, indent=1, default=float))
for p in sorted(OUT.iterdir()):
    print(f"  {p.name:28s} {p.stat().st_size/1024:7.1f} KB")
