"""Copia y adapta las salidas del modelo, el plan y las alertas a la carpeta de la web.

    python exportar_web.py ../../anticipa-web/data
"""
import json
import shutil
import sys
from pathlib import Path

import pandas as pd

S, OUT = Path("salidas"), Path(sys.argv[1] if len(sys.argv) > 1 else "../web_data")
OUT.mkdir(parents=True, exist_ok=True)
leer = lambda f: json.loads((S / f).read_text(encoding="utf-8"))

# 1. Inmuebles (vista funcionario): modelo + resultado del plan. Sin datos de hogares individuales.
geo = leer("inmuebles_riesgo.geojson")
plan_inm = pd.read_csv(S / "plan_inmuebles.csv").set_index("id_inmueble")
CAMPOS = ["id_inmueble", "puntaje", "nivel", "posicion", "id_zona", "barrio", "localidad", "tipo_amenaza",
          "nivel_amenaza_final", "A", "VF", "VS", "E", "variables_clave", "explicacion", "num_personas",
          "menores_5", "adultos_mayores", "personas_discapacidad", "requiere_visita", "tipo_ocupacion",
          "material_predominante", "estado_estructural"]
for f in geo["features"]:
    p = f["properties"]
    q = {k: p.get(k) for k in CAMPOS}
    r = plan_inm.loc[p["id_inmueble"]]
    q.update(puntaje_despues=float(r["puntaje_despues"]), nivel_despues=r["nivel_despues"],
             medidas="" if pd.isna(r["medidas"]) else r["medidas"])
    f["properties"] = q
(OUT / "inmuebles.geojson").write_text(json.dumps(geo, ensure_ascii=False), encoding="utf-8")

# 2. Zonas, plan y meta
shutil.copy("data/sample/zonas_amenaza.geojson", OUT / "zonas_amenaza.geojson")
pd.read_csv(S / "plan_por_zona.csv").to_json(OUT / "plan_zonas.json", orient="records", force_ascii=False)
sim = leer("plan_simulacion.json")
pasos = [{"paso": p["paso"], "accion": p["accion"], "medida": p["medida"], "zona": p["zona"], "costo": p["costo"],
          "bajan": p["criticos_que_bajan_en_este_paso"], "criticos": p["estado_despues"]["criticos"]} for p in sim["pasos"]]
meta = leer("meta_reduccion.json")
val = leer("validacion.json")
resumen = {"pasos": pasos, "meta": meta["plan_completo"], "meta_fisica": meta["solo_medidas_fisicas"],
           "indicadores": leer("indicadores.json"),
           "validacion": {"razon_critico_vs_bajo": val["espacial_razon_critico_vs_bajo"],
                          "eventos_200m_por_nivel": val["espacial_eventos_200m_promedio_por_nivel_modelo_sin_eventos"],
                          "sensibilidad": val["sensibilidad_pesos_mas_menos_20pct"]}}
(OUT / "plan.json").write_text(json.dumps(resumen, ensure_ascii=False), encoding="utf-8")

# 3. Vista pública: solo agregados por zona
shutil.copy(S / "zonas_riesgo.json", OUT / "zonas_publico.json")

# 4. Alertas por lluvia
an = leer("alertas_animacion.json")
notif = pd.read_csv(S / "notificaciones_resumen.csv")
epis = pd.read_csv(S / "alertas_episodios.csv")
valid = pd.read_csv(S / "alertas_validacion.csv")
alertas = {
    "horas": an["horas"], "nivel_por_zona": an["nivel_por_zona"], "lluvia_por_zona": an["lluvia_mm_h_por_zona"],
    "nombres": epis.drop_duplicates("id_zona").set_index("id_zona")["nombre_zona"].to_dict(),
    "notificaciones": notif[["id_zona", "nombre_zona", "envio", "nivel", "alerta_general_de_zona", "hogares_en_zona",
                             "hogares_notificados", "hogares_sin_autorizacion", "de_inmuebles_criticos"]].to_dict("records"),
    "validacion": valid.astype(object).where(valid.notna(), None).to_dict("records"),
    "resumen": leer("alertas_resumen.json"),
}
(OUT / "alertas.json").write_text(json.dumps(alertas, ensure_ascii=False, default=str), encoding="utf-8")
print("Archivos para la web en", OUT.resolve())
for p in sorted(OUT.iterdir()):
    print(f"  {p.name:24s} {p.stat().st_size / 1024:7.1f} KB")
