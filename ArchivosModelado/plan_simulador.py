"""
plan_simulador.py — Motor de simulación del plan de prevención (Anticipa BAQ).

Recibe un plan (lista ordenada de acciones) y calcula, con el mismo modelo de
riesgo, cómo quedaría cada inmueble si el plan se ejecuta:

  - cuántos inmuebles críticos bajan de nivel y cuántas personas
  - cuántos menores de 5, adultos mayores y personas con discapacidad salen de crítico
  - cuánto cuesta (costos_referencia.csv) y cuánto riesgo baja por cada millón
  - el estado después de cada paso (para la animación "Ejecutar plan")

Las REGLAS del plan (qué medida va en cada zona y en qué orden) las define el
equipo del plan; este módulo solo calcula su efecto.

Acción = dict con:
    medida   : "reubicar" | "mitigar" | "mejorar" | "comunicar" | "vigilar"
    zona     : id_zona (obligatorio para "mitigar"; opcional para las demás)
    inmuebles: lista de id_inmueble (opcional)
    filtro   : condición pandas sobre la línea base (opcional),
               p. ej. "nivel == 'Crítico' and tipo_ocupacion == 'Informal'"
    obra     : solo "mitigar" en inundación: "canalizacion" (defecto) | "limpieza"
    nombre   : texto libre para mostrar (opcional)

Ejemplo:
    plan = [
        {"medida": "mitigar", "zona": "ZI-05"},
        {"medida": "reubicar", "zona": "ZD-01", "filtro": "nivel == 'Crítico' and tipo_ocupacion == 'Informal'"},
        {"medida": "comunicar", "filtro": "nivel in ['Crítico', 'Alto']"},
    ]
    res = simular_plan(df, plan, geo)
"""
from __future__ import annotations

import copy
import json
from pathlib import Path

import numpy as np
import pandas as pd

import modelo_riesgo as m

# ---------------------------------------------------------------------------
# Efectos y costos (SUPUESTOS de demostración: decirlo así en el pitch)
# ---------------------------------------------------------------------------
EFECTOS = {
    # Reto: "la reubicación lleva la exposición a cero"
    "reubicar":  {"mult_E": 0.0},
    # Reto: "un muro de contención baja la amenaza". Documento del equipo: A × 0,5
    "mitigar":   {"mult_A": 0.5},
    "mitigar_limpieza": {"mult_A": 0.8},   # limpieza de cauce: efecto menor, costo anual bajo
    # Reto: "un mejoramiento baja la vulnerabilidad física": la casa queda en estado
    # Bueno y con estructura equivalente a bloque/concreto
    "mejorar":   {"material_predominante": "Bloque/concreto", "estado_estructural": "Bueno"},
    # Alertas, simulacros y rutas de evacuación -> VS × 0,85. Ajustado desde 0,7: una campaña
    # prepara a la familia (evacúa antes) pero no hace la casa más segura; efecto moderado.
    "comunicar": {"mult_VS": 0.85},
    # Monitoreo, visita técnica y control de ocupación -> VS × 0,9 (efecto menor que comunicar)
    "vigilar":   {"mult_VS": 0.9},
}

COSTOS = {  # COP, de costos_referencia.csv
    "reubicacion_vivienda": 135_000_000,       # por vivienda (= por hogar)
    "mejoramiento_vivienda": 28_000_000,       # por vivienda
    "muro_m": 3_200_000,                       # muro de contención, metro lineal
    "drenaje_ladera_m": 650_000,               # drenaje en ladera, metro lineal
    "canalizacion_m": 18_000_000,              # control de inundaciones, metro lineal
    "limpieza_cauce_m_anio": 120_000,          # limpieza de cauce, metro lineal por año
    "cortafuego_ha": 4_500_000,                # franja cortafuego, hectárea
    "visita_tecnica": 350_000,                 # por visita
}

SUPUESTOS_COSTO = {
    # cuánta obra se necesita por zona (derivado del GeoJSON)
    "canalizacion_fraccion_cauce": 1.0,   # se canaliza todo el cauce de la zona
    "muro_fraccion_perimetro_alta": 0.5,  # muro + drenaje en la mitad del borde de la zona alta (ladera arriba)
    "cortafuego_area": "alta",            # franja cortafuego sobre el área de amenaza alta
    # No hay costo de referencia para comunicar: se usa el de una visita técnica por hogar
    # (comunicación puerta a puerta, simulacro y ruta de evacuación) como aproximación.
    "comunicar_por_hogar": 350_000,
}


# ---------------------------------------------------------------------------
# Geometría de zonas (para costear obras)
# ---------------------------------------------------------------------------

def medidas_zonas(ruta_geojson) -> pd.DataFrame:
    """Por zona: longitud del cauce (m), área de amenaza alta (ha) y perímetro de la zona alta (m)."""
    import geopandas as gpd
    z = gpd.read_file(ruta_geojson).to_crs(m_crs())
    cauce = z[z["elemento"] == "cauce"].set_index("id_zona").geometry.length
    alta = z[(z["elemento"] == "zona") & (z["nivel_amenaza"] == "alta")].set_index("id_zona")
    out = pd.DataFrame({"tipo_amenaza": alta["tipo_amenaza"],
                        "area_alta_ha": (alta.geometry.area / 1e4).round(1),
                        "perimetro_alta_m": alta.geometry.length.round(0)})
    out["cauce_m"] = cauce.reindex(out.index).round(0)
    return out


def m_crs():
    return "EPSG:9377"   # MAGNA-SIRGAS Origen Nacional (metros)


def costo_obra_zona(zona: str, geo: pd.DataFrame, obra: str | None = None) -> tuple[float, str]:
    """Costo de mitigar una zona entera y texto que explica el cálculo."""
    g = geo.loc[zona]
    s = SUPUESTOS_COSTO
    if g["tipo_amenaza"] == "inundacion":
        largo = g["cauce_m"] * s["canalizacion_fraccion_cauce"]
        if obra == "limpieza":
            return largo * COSTOS["limpieza_cauce_m_anio"], f"limpieza de {largo:,.0f} m de cauce (1 año)"
        return largo * COSTOS["canalizacion_m"], f"canalización de {largo:,.0f} m de cauce"
    if g["tipo_amenaza"] == "deslizamiento":
        largo = g["perimetro_alta_m"] * s["muro_fraccion_perimetro_alta"]
        c = largo * (COSTOS["muro_m"] + COSTOS["drenaje_ladera_m"])
        return c, f"muro de contención + drenaje en {largo:,.0f} m de ladera"
    ha = g["area_alta_ha"]
    return ha * COSTOS["cortafuego_ha"], f"franja cortafuego en {ha:,.1f} ha"


# ---------------------------------------------------------------------------
# Selección y aplicación de acciones
# ---------------------------------------------------------------------------

def _seleccion(base: pd.DataFrame, accion: dict) -> pd.Index:
    """id_inmueble afectados por la acción (según la línea base)."""
    sel = base
    if accion.get("zona"):
        z = accion["zona"]
        en_zona = (sel["id_zona"] == z)
        if "id_zona_secundaria" in sel.columns:
            en_zona |= (sel["id_zona_secundaria"] == z)
        sel = sel[en_zona]
    if accion.get("inmuebles"):
        sel = sel[sel["id_inmueble"].isin(accion["inmuebles"])]
    if accion.get("filtro"):
        sel = sel.query(accion["filtro"], engine="python")
    return pd.Index(sel["id_inmueble"])


def _aplicar(df: pd.DataFrame, mult_zona: dict, base: pd.DataFrame, accion: dict, geo: pd.DataFrame):
    """Modifica df / mult_zona en el lugar y devuelve (ids afectados, costo, detalle)."""
    med = accion["medida"]
    ids = _seleccion(base, accion)
    fila = df["id_inmueble"].isin(ids)
    b = base.set_index("id_inmueble")

    if med == "mitigar":
        z = accion["zona"]
        efecto = EFECTOS["mitigar_limpieza" if accion.get("obra") == "limpieza" else "mitigar"]
        prev = mult_zona.setdefault(z, {})
        for k, v in efecto.items():
            prev[k] = prev.get(k, 1.0) * v
        if geo.loc[z, "tipo_amenaza"] == "deslizamiento":     # el muro queda construido
            df.loc[df["id_zona"] == z, "tiene_muro_contencion"] = True
        costo, detalle = costo_obra_zona(z, geo, accion.get("obra"))
        ids = _seleccion(base, {"zona": z})                     # beneficia a toda la zona
        return ids, costo, detalle

    if med == "reubicar":
        df.loc[fila, "mult_E"] = 0.0
        viviendas = b.loc[ids, "num_hogares"].clip(lower=1).sum()
        return ids, viviendas * COSTOS["reubicacion_vivienda"], f"reubicación de {int(viviendas)} viviendas (una por hogar)"

    if med == "mejorar":
        for col, val in EFECTOS["mejorar"].items():
            df.loc[fila, col] = val
        return ids, len(ids) * COSTOS["mejoramiento_vivienda"], f"mejoramiento estructural de {len(ids)} viviendas"

    if med in ("comunicar", "vigilar"):
        for k, v in EFECTOS[med].items():
            df.loc[fila, k] = df.loc[fila, k].fillna(1.0) * v if k in df.columns else v
        if med == "comunicar":
            hog = b.loc[ids, "num_hogares"].sum()
            return ids, hog * SUPUESTOS_COSTO["comunicar_por_hogar"], f"alertas, simulacro y ruta de evacuación para {int(hog)} hogares (1 visita por hogar)"
        sin_visita = (~b.loc[ids, "visita_valida"].astype(bool)).sum() if "visita_valida" in b.columns else len(ids)
        return ids, sin_visita * COSTOS["visita_tecnica"], f"vigilancia y {int(sin_visita)} visitas técnicas"

    raise ValueError(f"Medida desconocida: {med}")


# ---------------------------------------------------------------------------
# Indicadores
# ---------------------------------------------------------------------------
ORDEN = ["Crítico", "Alto", "Medio", "Bajo"]
RANGO = {"Crítico": 3, "Alto": 2, "Medio": 1, "Bajo": 0}


def _indicadores(r: pd.DataFrame) -> dict:
    """r = resultado de puntaje_total (una fila por inmueble). Reubicados no cuentan como expuestos."""
    activos = r[r["puntaje"] > 0] if "mult_E" not in r.columns else r[r["mult_E"].fillna(1) > 0]
    crit = activos[activos["nivel"] == "Crítico"]
    return {
        "inmuebles_por_nivel": {k: int((activos["nivel"] == k).sum()) for k in ORDEN},
        "personas_por_nivel": {k: int(activos.loc[activos["nivel"] == k, "num_personas"].sum()) for k in ORDEN},
        "criticos": int(len(crit)),
        "personas_en_critico": int(crit["num_personas"].sum()),
        "menores_5_en_critico": int(crit["menores_5"].sum()),
        "adultos_mayores_en_critico": int(crit["adultos_mayores"].sum()),
        "discapacidad_en_critico": int(crit["personas_discapacidad"].sum()),
        "reubicados": int(len(r) - len(activos)),
        "riesgo_total": round(float(r["puntaje"].sum()), 1),
    }


# ---------------------------------------------------------------------------
# Simulación
# ---------------------------------------------------------------------------

def simular_plan(df: pd.DataFrame, plan: list[dict], geo: pd.DataFrame, P: dict | None = None) -> dict:
    """Aplica el plan en orden y devuelve antes, después, cada paso y el detalle por inmueble.

    df  = salida de modelo_riesgo.cargar(...)
    geo = medidas_zonas("zonas_amenaza.geojson")
    """
    base = m.puntaje_total(df, P)
    trabajo = df.copy()
    mult_zona: dict = {}
    pasos, costo_acum, prev = [], 0.0, base
    medidas_por_inm: dict[str, list] = {}
    antes = _indicadores(base)

    for i, accion in enumerate(plan, 1):
        ids, costo, detalle = _aplicar(trabajo, mult_zona, base, accion, geo)
        r = m.puntaje_total(trabajo, P, mult_por_zona=copy.deepcopy(mult_zona))
        costo_acum += costo
        ind = _indicadores(r)
        bajan = _bajan_de_critico(prev, r)
        for x in ids:
            medidas_por_inm.setdefault(x, []).append(accion["medida"])
        pasos.append({
            "paso": i,
            "accion": accion.get("nombre") or _nombre(accion),
            "medida": accion["medida"], "zona": accion.get("zona"),
            "detalle": detalle,
            "inmuebles_cubiertos": int(len(ids)),
            "personas_cubiertas": int(base.set_index("id_inmueble").loc[ids, "num_personas"].sum()),
            "costo": round(costo), "costo_acumulado": round(costo_acum),
            "criticos_que_bajan_en_este_paso": int(len(bajan)),
            "riesgo_reducido_en_este_paso": round(float(prev["puntaje"].sum() - r["puntaje"].sum()), 1),
            "estado_despues": ind,
        })
        prev = r

    despues = _indicadores(prev)
    detalle = _detalle_inmuebles(base, prev, medidas_por_inm)
    meta = _meta(base, prev, detalle, costo_acum)
    return {"antes": antes, "despues": despues, "meta": meta, "pasos": pasos,
            "inmuebles": detalle, "supuestos": {"efectos": EFECTOS, "costos": COSTOS, "costeo": SUPUESTOS_COSTO}}


def _nombre(a: dict) -> str:
    partes = [a["medida"].capitalize()]
    if a.get("zona"):
        partes.append(a["zona"])
    if a.get("filtro"):
        partes.append(f"({a['filtro']})")
    return " ".join(partes)


def _bajan_de_critico(antes: pd.DataFrame, despues: pd.DataFrame) -> pd.Index:
    a = antes.set_index("id_inmueble")["nivel"]
    d = despues.set_index("id_inmueble")["nivel"].reindex(a.index)
    return a.index[(a == "Crítico") & (d != "Crítico")]


def _detalle_inmuebles(base, final, medidas) -> pd.DataFrame:
    b = base.set_index("id_inmueble")
    f = final.set_index("id_inmueble").reindex(b.index)
    reubicado = f["puntaje"].eq(0) & b["puntaje"].gt(0)
    out = pd.DataFrame({
        "id_zona": b["id_zona"], "barrio": b["barrio"],
        "puntaje_antes": b["puntaje"], "nivel_antes": b["nivel"],
        "puntaje_despues": f["puntaje"],
        "nivel_despues": f["nivel"].where(~reubicado, "Reubicado"),
        "num_personas": b["num_personas"], "menores_5": b["menores_5"],
        "adultos_mayores": b["adultos_mayores"], "personas_discapacidad": b["personas_discapacidad"],
        "medidas": pd.Series({k: ", ".join(dict.fromkeys(v)) for k, v in medidas.items()}).reindex(b.index).fillna(""),
    })
    out["baja_de_nivel"] = reubicado | (out["nivel_despues"].map(RANGO) < out["nivel_antes"].map(RANGO))
    return out.reset_index()


def _meta(base, final, det, costo) -> dict:
    """La meta de reducción que pide el reto."""
    crit = det[det["nivel_antes"] == "Crítico"]
    salen = crit[crit["nivel_despues"] != "Crítico"]
    riesgo_red = float(base["puntaje"].sum() - final["puntaje"].sum())
    return {
        "criticos_antes": int(len(crit)),
        "criticos_que_bajan_de_nivel": int(len(salen)),
        "porcentaje_criticos_que_bajan": round(100 * len(salen) / max(len(crit), 1), 1),
        "personas_que_salen_de_critico": int(salen["num_personas"].sum()),
        "menores_5_que_salen_de_critico": int(salen["menores_5"].sum()),
        "adultos_mayores_que_salen_de_critico": int(salen["adultos_mayores"].sum()),
        "discapacidad_que_salen_de_critico": int(salen["personas_discapacidad"].sum()),
        "inmuebles_que_bajan_de_nivel_total": int(det["baja_de_nivel"].sum()),
        "personas_que_bajan_de_nivel_total": int(det.loc[det["baja_de_nivel"], "num_personas"].sum()),
        "riesgo_reducido_puntos": round(riesgo_red, 1),
        "riesgo_reducido_pct": round(100 * riesgo_red / float(base["puntaje"].sum()), 1),
        "costo_total": round(costo),
        "costo_por_critico_que_baja": round(costo / len(salen)) if len(salen) else None,
    }


# ---------------------------------------------------------------------------
# Comparar acciones sueltas (para decidir el orden o para el plan "de la IA")
# ---------------------------------------------------------------------------

def evaluar_acciones(df, candidatas: list[dict], geo, P=None) -> pd.DataFrame:
    """Efecto de cada acción POR SEPARADO frente a la línea base."""
    filas = []
    base = m.puntaje_total(df, P)
    for a in candidatas:
        r = simular_plan(df, [a], geo, P)
        mt, paso = r["meta"], r["pasos"][0]
        ids = _seleccion(base, a if a["medida"] != "mitigar" else {"zona": a["zona"]})
        hogares = int(base.loc[base["id_inmueble"].isin(ids), "num_hogares"].sum())
        filas.append({
            "accion": paso["accion"], "medida": a["medida"], "zona": a.get("zona"),
            "inmuebles_cubiertos": paso["inmuebles_cubiertos"], "hogares": hogares,
            "criticos_que_bajan": mt["criticos_que_bajan_de_nivel"],
            "personas_que_salen_de_critico": mt["personas_que_salen_de_critico"],
            "vulnerables_que_salen_de_critico": mt["menores_5_que_salen_de_critico"]
            + mt["adultos_mayores_que_salen_de_critico"] + mt["discapacidad_que_salen_de_critico"],
            "riesgo_reducido": mt["riesgo_reducido_puntos"], "costo": mt["costo_total"],
        })
    t = pd.DataFrame(filas)
    # Prioridad del documento del equipo: (puntos reducidos × hogares) ÷ costo (en millones)
    t["prioridad"] = (t["riesgo_reducido"] * t["hogares"] / (t["costo"].replace(0, np.nan) / 1e6)).round(1)
    t = t[t["inmuebles_cubiertos"] > 0]          # acciones que no tocan ningún inmueble
    return t.sort_values("prioridad", ascending=False, na_position="last").reset_index(drop=True)


def plan_voraz(df, candidatas, geo, presupuesto: float, P=None) -> list[dict]:
    """Escoge acciones de mayor a menor prioridad hasta agotar el presupuesto
    (algoritmo voraz tipo mochila del documento del equipo)."""
    t = evaluar_acciones(df, candidatas, geo, P)
    elegidas, gasto = [], 0.0
    por_nombre = {_nombre(a) if not a.get("nombre") else a["nombre"]: a for a in candidatas}
    for _, f in t.iterrows():
        if f["riesgo_reducido"] <= 0:
            continue
        if gasto + f["costo"] <= presupuesto:
            elegidas.append(por_nombre[f["accion"]])
            gasto += f["costo"]
    return elegidas


# ---------------------------------------------------------------------------
# Exportar
# ---------------------------------------------------------------------------

def exportar(res: dict, carpeta) -> None:
    carpeta = Path(carpeta)
    carpeta.mkdir(parents=True, exist_ok=True)
    salida = {k: v for k, v in res.items() if k != "inmuebles"}
    (carpeta / "plan_simulacion.json").write_text(
        json.dumps(salida, ensure_ascii=False, indent=2, default=lambda o: o.item() if hasattr(o, "item") else str(o)),
        encoding="utf-8")
    res["inmuebles"].to_csv(carpeta / "plan_inmuebles.csv", index=False)
