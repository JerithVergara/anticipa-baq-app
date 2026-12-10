"""Plan de prevención DEL EQUIPO (entregable 3) — reglas explícitas, orden por zona y meta de reducción.

    python correr_plan_equipo.py
    -> salidas/plan_simulacion.json   (pasos para la animación "Ejecutar plan" de la web)
       salidas/plan_inmuebles.csv     (antes / después por inmueble)
       salidas/plan_por_zona.csv      (ENTREGABLE 3: medida, cobertura, orden, regla y costo por zona)
       salidas/meta_reduccion.json    (meta con y sin las medidas de comunicación)
       salidas/mitigar_vs_reubicar.csv (bonus: comparación por zona)

REGLAS (se aplican zona por zona, en el orden de prioridad):
  R1 Reubicar  : inmueble crítico que (a) está en la ronda hídrica (< 30 m del cauce) o
                 (b) seguiría en riesgo alto o crítico aun con la obra de la zona y el mejoramiento de la vivienda.
  R2 Mitigar   : obra de zona si en ella quedan inmuebles críticos o altos.
                 Inundación -> limpieza y mantenimiento del cauce (la canalización total se evalúa aparte, ver bonus).
                 Deslizamiento -> muro de contención + drenaje.  Incendio -> franja cortafuego.
  R3 Mejorar   : inmueble crítico o alto (no reubicado) con estado estructural no "Bueno" o material precario.
  R4 Vigilar   : inmueble que requiere visita técnica (construcción 2026 sin visita válida).
  R5 Comunicar : hogares de inmuebles críticos o altos, y de riesgo medio con personas dependientes.

ORDEN DE LAS ZONAS: riesgo concentrado = suma del puntaje de sus inmuebles críticos y altos
× (1 + proporción de personas dependientes). Va primero la zona donde más riesgo cae sobre
niños, adultos mayores y personas con discapacidad. El costo no decide el orden: decide la medida.
"""
import json
from pathlib import Path

import pandas as pd

import modelo_riesgo as m
import plan_simulador as ps

DATA, OUT = Path("data"), Path("salidas")
OUT.mkdir(exist_ok=True)
df = m.cargar(DATA / "inmuebles_corregido.csv", DATA / "hogares_limpio.csv", DATA / "eventos_limpio.csv")
geo = ps.medidas_zonas(DATA / "sample" / "zonas_amenaza.geojson")
base = m.puntaje_total(df)
CORTE_ALTO = dict((n, c) for c, n in m.PARAMS["niveles"])["Alto"]
PRECARIO = ["Materiales recuperados", "Madera", "Bahareque"]
OBRA = {"inundacion": "limpieza y mantenimiento del cauce", "deslizamiento": "muro de contención y drenaje",
        "incendio_forestal": "franja cortafuego"}

# ---------- R1: ¿basta con mitigar y mejorar? (puntaje residual) ----------
prueba = df.copy()
prueba["mult_A"] = [ps.EFECTOS["mitigar_limpieza"]["mult_A"] if t == "inundacion" else ps.EFECTOS["mitigar"]["mult_A"]
                    for t in prueba["tipo_amenaza"]]
prueba["material_predominante"] = "Bloque/concreto"
prueba["estado_estructural"] = "Bueno"
residual = m.puntaje_total(prueba).set_index("id_inmueble")["puntaje"]
b = base.set_index("id_inmueble")
ronda = (b["tipo_amenaza"] == "inundacion") & (b["distancia_cauce_m"] < 30)
critico = b["nivel"] == "Crítico"
reubicar = b.index[critico & (ronda | (residual >= CORTE_ALTO))]
motivo_reubicar = {i: ("en ronda hídrica (< 30 m del cauce)" if ronda[i] else
                       f"aun mitigando y mejorando quedaría en {residual[i]:.0f} puntos") for i in reubicar}

# ---------- Orden de zonas ----------
b["dependientes"] = b["menores_5"] + b["adultos_mayores"] + b["personas_discapacidad"]
zonas = []
for z, g in b.groupby("id_zona"):
    ca = g[g["nivel"].isin(["Crítico", "Alto"])]
    prop = g["dependientes"].sum() / max(g["num_personas"].sum(), 1)
    zonas.append({"id_zona": z, "tipo_amenaza": g["tipo_amenaza"].iat[0], "indice": ca["puntaje"].sum() * (1 + prop)})
zonas = pd.DataFrame(zonas).sort_values("indice", ascending=False).reset_index(drop=True)
zonas["orden"] = zonas.index + 1

# ---------- Construcción del plan ----------
plan, fisicas = [], []
for _, z in zonas.iterrows():
    zid, tipo = z["id_zona"], z["tipo_amenaza"]
    g = b[b["id_zona"] == zid]
    reub = [i for i in g.index if i in reubicar]
    if reub:
        plan.append({"medida": "reubicar", "zona": zid, "inmuebles": reub, "regla": "R1",
                     "nombre": f"{zid} · Reubicar {len(reub)} viviendas críticas"})
    if (g["nivel"].isin(["Crítico", "Alto"]) & ~g.index.isin(reub)).any():
        a = {"medida": "mitigar", "zona": zid, "regla": "R2", "nombre": f"{zid} · {OBRA[tipo].capitalize()}"}
        if tipo == "inundacion":
            a["obra"] = "limpieza"
        plan.append(a)
    mej = g.index[g["nivel"].isin(["Crítico", "Alto"]) & ~g.index.isin(reub)
                  & ((g["estado_estructural"] != "Bueno") | g["material_predominante"].isin(PRECARIO))].tolist()
    if mej:
        plan.append({"medida": "mejorar", "zona": zid, "inmuebles": mej, "regla": "R3",
                     "nombre": f"{zid} · Mejorar {len(mej)} viviendas"})
    vig = g.index[g["requiere_visita"].astype(bool) & ~g.index.isin(reub)].tolist()
    if vig:
        plan.append({"medida": "vigilar", "zona": zid, "inmuebles": vig, "regla": "R4",
                     "nombre": f"{zid} · Visitar {len(vig)} construcciones nuevas"})
    com = g.index[~g.index.isin(reub) & (g["nivel"].isin(["Crítico", "Alto"]) | ((g["nivel"] == "Medio") & (g["dependientes"] > 0)))].tolist()
    if com:
        plan.append({"medida": "comunicar", "zona": zid, "inmuebles": com, "regla": "R5",
                     "nombre": f"{zid} · Alertas y simulacro ({len(com)} inmuebles)"})

fisicas = [a for a in plan if a["medida"] in ("reubicar", "mitigar", "mejorar")]
res = ps.simular_plan(df, plan, geo)
res_fis = ps.simular_plan(df, fisicas, geo)
ps.exportar(res, OUT)

# ---------- Entregable 3: plan por zona ----------
pasos = pd.DataFrame(res["pasos"])
det = res["inmuebles"].set_index("id_inmueble") if isinstance(res["inmuebles"], pd.DataFrame) else pd.read_csv(OUT / "plan_inmuebles.csv").set_index("id_inmueble")
filas = []
for _, z in zonas.iterrows():
    zid = z["id_zona"]
    acc = [a for a in plan if a.get("zona") == zid]
    pz = pasos[pasos["zona"] == zid]
    g = b[b["id_zona"] == zid]
    dz = det[det["id_zona"] == zid]
    cuenta = {med: next((len(a["inmuebles"]) for a in acc if a["medida"] == med and "inmuebles" in a), 0)
              for med in ["reubicar", "mejorar", "vigilar", "comunicar"]}
    hay_obra = any(a["medida"] == "mitigar" for a in acc)
    principal = "Reubicar" if cuenta["reubicar"] > len(g) * 0.3 else ("Mitigar" if hay_obra else ("Vigilar" if cuenta["vigilar"] else "Comunicar"))
    partes = []
    if cuenta["reubicar"]:
        ej = [motivo_reubicar[i] for i in acc[0]["inmuebles"]]
        partes.append(f"R1 reubicar {cuenta['reubicar']} críticos ({sum('ronda' in e for e in ej)} en ronda hídrica, "
                      f"{sum('ronda' not in e for e in ej)} que no bajan solo con obras)")
    if hay_obra:
        partes.append(f"R2 {OBRA[z['tipo_amenaza']]} para toda la zona")
    if cuenta["mejorar"]:
        partes.append(f"R3 mejorar {cuenta['mejorar']} viviendas críticas o altas en estado o material precario")
    if cuenta["vigilar"]:
        partes.append(f"R4 visitar {cuenta['vigilar']} construcciones nuevas sin visita válida")
    if cuenta["comunicar"]:
        partes.append(f"R5 alertas y simulacro en {cuenta['comunicar']} inmuebles")
    crit_a = (dz["nivel_antes"] == "Crítico").sum(); crit_d = (dz["nivel_despues"] == "Crítico").sum()
    filas.append({
        "orden": z["orden"], "id_zona": zid, "tipo_amenaza": z["tipo_amenaza"],
        "barrios": ", ".join(sorted(g["barrio"].unique())), "medida_principal": principal,
        "inm_reubicar": cuenta["reubicar"], "obra_zona": OBRA[z["tipo_amenaza"]] if hay_obra else "",
        "inm_mejorar": cuenta["mejorar"], "inm_vigilar": cuenta["vigilar"], "inm_comunicar": cuenta["comunicar"],
        "inmuebles_zona": len(g), "personas_zona": int(g["num_personas"].sum()),
        "personas_cubiertas": int(dz.loc[dz["medidas"].fillna("") != "", "num_personas"].sum()),
        "criticos_antes": int(crit_a), "criticos_despues": int(crit_d),
        "costo_cop": round(pz["costo"].sum()), "indice_prioridad": round(z["indice"], 1),
        "justificacion": f"Orden {z['orden']}: " + "; ".join(partes) + f". Críticos {crit_a} → {crit_d}.",
    })
pz_df = pd.DataFrame(filas)
pz_df.to_csv(OUT / "plan_por_zona.csv", index=False)

# ---------- Meta con y sin comunicación ----------
meta = {"plan_completo": res["meta"], "solo_medidas_fisicas": res_fis["meta"],
        "nota": "La meta principal se reporta con medidas físicas (reubicar, mitigar, mejorar). "
                "Comunicar y vigilar preparan a las familias, pero no hacen la casa más segura."}
(OUT / "meta_reduccion.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2, default=float), encoding="utf-8")

# ---------- Bonus: mitigar (canalizar / muro / cortafuego) vs reubicar los críticos y altos ----------
cand = []
for zid in geo.index:
    cand.append({"medida": "mitigar", "zona": zid, "nombre": f"{zid} · obra completa"})
    cand.append({"medida": "reubicar", "zona": zid, "filtro": "nivel in ['Crítico', 'Alto']", "nombre": f"{zid} · reubicar críticos y altos"})
ev = ps.evaluar_acciones(df, cand, geo)
ev.to_csv(OUT / "mitigar_vs_reubicar.csv", index=False)

# ---------- Resumen en pantalla ----------
print("ORDEN Y MEDIDAS POR ZONA")
print(pz_df[["orden", "id_zona", "medida_principal", "inm_reubicar", "inm_mejorar", "inm_vigilar", "inm_comunicar",
             "criticos_antes", "criticos_despues", "costo_cop"]].to_string(index=False))
for nombre, mt in [("PLAN COMPLETO", res["meta"]), ("SOLO MEDIDAS FÍSICAS", res_fis["meta"])]:
    print(f"\n{nombre}: {mt['criticos_que_bajan_de_nivel']} de {mt['criticos_antes']} críticos bajan · "
          f"{mt['personas_que_salen_de_critico']} personas salen de crítico "
          f"({mt['menores_5_que_salen_de_critico']} menores de 5) · costo ${mt['costo_total'] / 1e9:,.1f} mil millones")
print("\n-> salidas/plan_simulacion.json, plan_inmuebles.csv, plan_por_zona.csv, meta_reduccion.json, mitigar_vs_reubicar.csv")
