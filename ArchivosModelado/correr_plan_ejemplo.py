"""Ejemplo de uso del simulador. El plan REAL lo define el equipo del plan (D).

    python correr_plan_ejemplo.py  ->  salidas/plan_simulacion.json, plan_inmuebles.csv, acciones_evaluadas.csv
"""
from pathlib import Path

import modelo_riesgo as m
import plan_simulador as ps

DATA, OUT = Path("data"), Path("salidas")
df = m.cargar(DATA / "inmuebles_corregido.csv", DATA / "hogares_limpio.csv", DATA / "eventos_limpio.csv")
geo = ps.medidas_zonas(DATA / "sample" / "zonas_amenaza.geojson")

# 1. Plan de EJEMPLO (reemplazar por el del equipo)
plan = [
    {"medida": "reubicar", "filtro": "nivel == 'Crítico' and tipo_ocupacion == 'Informal' and nivel_amenaza_final == 'alta'",
     "nombre": "Reubicar críticos informales en amenaza alta"},
    {"medida": "mitigar", "zona": "ZD-01", "nombre": "Muro y drenaje en ladera Alto Bonito"},
    {"medida": "mitigar", "zona": "ZF-01", "nombre": "Franja cortafuego Villa Linda"},
    {"medida": "mitigar", "zona": "ZI-01", "obra": "limpieza", "nombre": "Limpieza del cauce ZI-01"},
    {"medida": "mejorar", "filtro": "nivel == 'Crítico' and estado_estructural == 'Malo'", "nombre": "Mejorar viviendas críticas en mal estado"},
    {"medida": "vigilar", "filtro": "requiere_visita", "nombre": "Visitar y controlar construcciones nuevas"},
    {"medida": "comunicar", "filtro": "nivel in ['Crítico', 'Alto']", "nombre": "Alertas y simulacros en riesgo alto y crítico"},
]
res = ps.simular_plan(df, plan, geo)
ps.exportar(res, OUT)

print("META DE REDUCCIÓN")
for k, v in res["meta"].items():
    print(f"  {k:42s} {v:,}" if isinstance(v, (int, float)) else f"  {k:42s} {v}")
print("\nPASO A PASO")
for p in res["pasos"]:
    print(f"  {p['paso']}. {p['accion']:48s} ${p['costo']/1e6:>9,.0f} M  "
          f"bajan {p['criticos_que_bajan_en_este_paso']:>3}  quedan {p['estado_despues']['criticos']:>3} críticos")

# 2. Comparar acciones sueltas por zona (insumo para decidir el orden)
cand = []
for z in geo.index:
    cand.append({"medida": "mitigar", "zona": z})
    cand.append({"medida": "reubicar", "zona": z, "filtro": "nivel == 'Crítico'", "nombre": f"Reubicar críticos {z}"})
    cand.append({"medida": "mejorar", "zona": z, "filtro": "nivel == 'Crítico' and estado_estructural != 'Bueno'",
                 "nombre": f"Mejorar críticos {z}"})
ps.evaluar_acciones(df, cand, geo).to_csv(OUT / "acciones_evaluadas.csv", index=False)
print("\n-> salidas/plan_simulacion.json, plan_inmuebles.csv, acciones_evaluadas.csv")
