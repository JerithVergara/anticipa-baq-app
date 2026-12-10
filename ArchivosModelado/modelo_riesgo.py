"""
modelo_riesgo.py — Modelo de riesgo explicable de Anticipa BAQ.

    Riesgo (0-100) = 100 × A × (w_vf·VF + w_vs·VS) × E

A  = amenaza del sitio            (nivel oficial + factor propio de la amenaza + historial)
VF = vulnerabilidad física        (material + estado estructural + ocupación informal)
VS = vulnerabilidad social        (SISBÉN + personas dependientes + tenencia)
E  = exposición                   (personas en el inmueble)

Todo componente va de 0 a 1 y se arma con tablas explícitas (PARAMS), así que
cada punto del puntaje se puede explicar. La función `puntaje()` es pura:
recibe un DataFrame y devuelve otro con las columnas calculadas, de modo que
el plan de prevención la reutiliza para recalcular el riesgo con medidas
aplicadas (columnas mult_A, mult_VF, mult_VS, mult_E).
"""
from __future__ import annotations

import copy

import numpy as np
import pandas as pd

# ---------------------------------------------------------------------------
# Parámetros (supuestos justificados; se ajustan tras la mentoría)
# ---------------------------------------------------------------------------
PARAMS = {
    # Clasificación de variables según el README del sample (decisión del equipo):
    #   Amenaza: nivel_amenaza, distancias, pendiente, eventos de la zona
    #   VF: material, estado, ocupación, alcantarillado, muro, eventos_previos
    #   VS y exposición: personas, menores 5, mayores, discapacidad, SISBÉN, tenencia

    # --- Amenaza
    "nivel": {"alta": 1.0, "media": 0.6, "baja": 0.3},
    "pesos_A": {"nivel": 0.60, "factor": 0.25, "zona": 0.15},
    "cauce_m_max": 200,        # inundación: a 0 m factor 1, a 200 m o más factor 0
    "pendiente_min": 10,       # deslizamiento: <10 % factor 0, >=40 % factor 1
    "pendiente_max": 40,
    "vegetacion_m_max": 150,   # incendio: a 0 m factor 1, a 150 m o más factor 0
    "eventos_zona_ref": 15,    # emergencias de la zona 2015-2026; 15 (el máximo) = 1
    "fecha_corte": "2026-12-09",  # se ignoran eventos con fecha posterior (EVT-0133)

    # --- Vulnerabilidad física
    "material": {"Materiales recuperados": 1.0, "Bahareque": 0.85, "Madera": 0.8,
                 "Mixto": 0.55, "Bloque/concreto": 0.25},
    "estado": {"Malo": 1.0, "Regular": 0.55, "Bueno": 0.15},
    "pesos_VF": {"material": 0.35, "estado": 0.30, "informal": 0.10, "proteccion": 0.10, "eventos": 0.15},
    # construcción nueva sin visita válida: el estado no está verificado -> mínimo "Regular"
    "estado_min_sin_visita": 0.55,
    # falta de protección: inundación = sin alcantarillado;
    # deslizamiento = 0,7 × sin muro + 0,3 × sin alcantarillado; incendio = no aplica
    "peso_muro_desliz": 0.7,
    "eventos_max": 4,          # 4 o más eventos en el inmueble = 1 (daño acumulado)

    # --- Vulnerabilidad social
    "sisben": {"A": 1.0, "B": 0.75, "C": 0.4, "D": 0.1, "Sin encuesta": 0.6},
    "tenencia": {"Posesión sin título": 1.0, "Arriendo": 0.6, "Familiar/cedida": 0.5, "Propia": 0.2},
    "pesos_VS": {"sisben": 0.40, "dependientes": 0.40, "tenencia": 0.20},
    "dependientes_max": 3,     # menores 5 + mayores 60 + 2×discapacidad; 3 o más = 1
    "peso_discapacidad": 2,

    # --- Combinación y exposición
    "w_vf": 0.5, "w_vs": 0.5,
    "E_min": 0.5,              # una vivienda con 1 persona conserva la mitad del riesgo
    "E_sin_personas": 0.3,     # inmueble sin habitantes (comercial): solo bienes expuestos
    "personas_ref": 9,         # P90 del sample: 9 o más personas = exposición 1

    # --- Niveles
    "niveles": [(50, "Crítico"), (35, "Alto"), (20, "Medio"), (0, "Bajo")],
}

SUBVARS = {"A": {"nivel": "a_nivel", "factor": "a_factor", "zona": "a_zona"},
           "VF": {"material": "vf_material", "estado": "vf_estado", "informal": "vf_informal",
                  "proteccion": "vf_proteccion", "eventos": "vf_eventos"},
           "VS": {"sisben": "vs_sisben", "dependientes": "vs_dependientes", "tenencia": "vs_tenencia"}}

TIPOS = {"inundacion": "inundación", "deslizamiento": "deslizamiento",
         "incendio_forestal": "incendio de cobertura vegetal"}


# ---------------------------------------------------------------------------
# Carga
# ---------------------------------------------------------------------------

def cargar(ruta_inmuebles, ruta_hogares, ruta_eventos) -> pd.DataFrame:
    """Lee los CSV limpios (usar data/inmuebles_corregido.csv), une a cada
    inmueble el resumen de sus hogares y las emergencias de su zona."""
    inm = pd.read_csv(ruta_inmuebles, dtype={"codigo_predial": str})
    hog = pd.read_csv(ruta_hogares)
    ev = pd.read_csv(ruta_eventos, parse_dates=["fecha"])
    return agregar_eventos_zona(agregar_hogares(inm, hog), ev)


def eventos_por_zona(eventos: pd.DataFrame, P: dict | None = None) -> pd.Series:
    P = P or PARAMS
    ev = eventos[pd.to_datetime(eventos["fecha"]) <= P["fecha_corte"]]
    return ev.groupby("id_zona").size()


def agregar_eventos_zona(inm: pd.DataFrame, eventos: pd.DataFrame) -> pd.DataFrame:
    n = eventos_por_zona(eventos)
    inm = inm.copy()
    inm["eventos_zona"] = inm["id_zona"].map(n).fillna(0).astype(int)
    if "id_zona_secundaria" in inm.columns:
        inm["eventos_zona_secundaria"] = inm["id_zona_secundaria"].map(n)
    return inm


def agregar_hogares(inm: pd.DataFrame, hog: pd.DataFrame) -> pd.DataFrame:
    """Por inmueble: el PEOR grupo SISBÉN y la PEOR tenencia entre sus hogares,
    y cuántos hogares aceptan notificaciones (para el bonus, sin datos personales)."""
    h = hog.copy()
    h["_sis"] = h["grupo_sisben"].map(PARAMS["sisben"])
    h["_ten"] = h["tenencia"].map(PARAMS["tenencia"])
    orden_sis = {v: k for k, v in PARAMS["sisben"].items()}
    orden_ten = {v: k for k, v in PARAMS["tenencia"].items()}
    g = h.groupby("id_inmueble").agg(
        _sis=("_sis", "max"), _ten=("_ten", "max"),
        hogares_aceptan_notif=("acepta_notificaciones", "sum"))
    g["sisben_peor"] = g["_sis"].map(orden_sis)
    g["tenencia_peor"] = g["_ten"].map(orden_ten)
    out = inm.merge(g[["sisben_peor", "tenencia_peor", "hogares_aceptan_notif"]],
                    left_on="id_inmueble", right_index=True, how="left")
    out["hogares_aceptan_notif"] = out["hogares_aceptan_notif"].fillna(0).astype(int)
    return out


# ---------------------------------------------------------------------------
# Componentes
# ---------------------------------------------------------------------------

def _clip01(s):
    return np.clip(s, 0, 1)


def _prom(x, pesos: dict, cols: dict):
    """Promedio ponderado de sub-variables; si una es NaN (no aplica), su peso se reparte."""
    num = 0.0
    den = 0.0
    for k, w in pesos.items():
        v = x[cols[k]]
        ok = v.notna()
        num = num + w * v.fillna(0)
        den = den + w * ok
    return num / den.replace(0, np.nan)


def _combinar(x, P):
    """A, VF, VS a partir de las sub-variables (lo usan el puntaje y la explicación)."""
    return (_prom(x, P["pesos_A"], SUBVARS["A"]),
            _prom(x, P["pesos_VF"], SUBVARS["VF"]),
            _prom(x, P["pesos_VS"], SUBVARS["VS"]))


def componentes(df: pd.DataFrame, P: dict | None = None) -> pd.DataFrame:
    """Calcula las sub-variables (todas 0-1) y los componentes A, VF, VS, E."""
    P = P or PARAMS
    d = df.copy()
    t = d["tipo_amenaza"]

    # ---- Amenaza: nivel, cercanía/pendiente y emergencias de la zona
    col_nivel = "nivel_amenaza_final" if "nivel_amenaza_final" in d.columns else "nivel_amenaza"
    d["a_nivel"] = d[col_nivel].map(P["nivel"])
    f_inund = 1 - _clip01(d["distancia_cauce_m"] / P["cauce_m_max"])
    f_desl = _clip01((d["pendiente_terreno_pct"] - P["pendiente_min"]) / (P["pendiente_max"] - P["pendiente_min"]))
    f_inc = 1 - _clip01(d["distancia_vegetacion_m"] / P["vegetacion_m_max"])
    d["a_factor"] = pd.Series(np.select([t == "inundacion", t == "deslizamiento", t == "incendio_forestal"],
                                        [f_inund.fillna(0), f_desl.fillna(0), f_inc.fillna(0)], default=0.0), index=d.index)
    d["a_zona"] = _clip01(d["eventos_zona"] / P["eventos_zona_ref"]) if "eventos_zona" in d.columns else 0.0

    # ---- Vulnerabilidad física
    d["vf_material"] = d["material_predominante"].map(P["material"]).fillna(0.55)
    d["vf_estado"] = d["estado_estructural"].map(P["estado"]).fillna(0.55)
    if "requiere_visita" in d.columns:      # corrección 4: visita anterior a la construcción no cuenta
        sin_visita_nueva = d["requiere_visita"].astype(bool)
    else:
        sin_visita_nueva = d["construccion_nueva"].astype(bool) & d["nunca_visitado"].astype(bool)
    d["vf_estado"] = d["vf_estado"].where(~sin_visita_nueva, d["vf_estado"].clip(lower=P["estado_min_sin_visita"]))
    d["vf_informal"] = (d["tipo_ocupacion"] == "Informal").astype(float)
    sin_alc = (~d["tiene_alcantarillado"].astype(bool)).astype(float)
    sin_muro = (~d["tiene_muro_contencion"].astype(str).str.lower().isin(["true", "1", "1.0"])).astype(float)
    pm = P["peso_muro_desliz"]
    d["vf_proteccion"] = pd.Series(np.select([t == "inundacion", t == "deslizamiento"],
                                             [sin_alc, pm * sin_muro + (1 - pm) * sin_alc], default=np.nan),
                                   index=d.index)
    d["vf_eventos"] = _clip01(d["eventos_previos"] / P["eventos_max"])

    # ---- Vulnerabilidad social
    sis_estrato = (3 - d["estrato"]) / 2 * 0.75 + 0.1      # respaldo si no hay hogares
    d["vs_sisben"] = d["sisben_peor"].map(P["sisben"]).fillna(sis_estrato)
    dep = d["menores_5"] + d["adultos_mayores"] + P["peso_discapacidad"] * d["personas_discapacidad"]
    d["vs_dependientes"] = _clip01(dep / P["dependientes_max"])
    d["vs_tenencia"] = d["tenencia_peor"].map(P["tenencia"]).fillna(
        pd.Series(np.where(d["tipo_ocupacion"] == "Informal", 1.0, 0.2), index=d.index))

    d["A"], d["VF"], d["VS"] = _combinar(d, P)

    # ---- Exposición
    e = P["E_min"] + (1 - P["E_min"]) * _clip01(d["num_personas"] / P["personas_ref"])
    d["E"] = pd.Series(np.where(d["num_personas"] > 0, e, P["E_sin_personas"]), index=d.index)
    return d


def nivel_de(p, P=None):
    for umbral, nombre in (P or PARAMS)["niveles"]:
        if p >= umbral:
            return nombre
    return "Bajo"


def puntaje(df: pd.DataFrame, P: dict | None = None) -> pd.DataFrame:
    """Devuelve df con A, VF, VS, E, puntaje (0-100), nivel y posicion.

    Para simular medidas, agrega antes columnas multiplicadoras (por defecto 1):
      mult_A  (mitigar: obra, muro, cortafuegos)   mult_VF (mejoramiento de vivienda)
      mult_VS (comunicar / acompañamiento social)  mult_E  (reubicar = 0)
    """
    P = P or PARAMS
    d = componentes(df, P)
    m = {k: d[k].fillna(1.0) if k in d.columns else 1.0 for k in ("mult_A", "mult_VF", "mult_VS", "mult_E")}
    A = _clip01(d["A"] * m["mult_A"])
    VF = _clip01(d["VF"] * m["mult_VF"])
    VS = _clip01(d["VS"] * m["mult_VS"])
    E = _clip01(d["E"] * m["mult_E"])
    d["puntaje"] = (100 * A * (P["w_vf"] * VF + P["w_vs"] * VS) * E).round(1)
    d["nivel"] = d["puntaje"].map(lambda p: nivel_de(p, P))
    return posicionar(d)


def posicionar(d: pd.DataFrame) -> pd.DataFrame:
    """Posición en la priorización: puntaje, luego personas vulnerables, luego personas."""
    d = d.copy()
    vul = d["menores_5"] + d["adultos_mayores"] + d["personas_discapacidad"]
    orden = d.assign(_vul=vul).sort_values(["puntaje", "_vul", "num_personas"], ascending=False).index
    d.loc[orden, "posicion"] = np.arange(1, len(d) + 1)
    d["posicion"] = d["posicion"].astype(int)
    return d


# ---------------------------------------------------------------------------
# Doble amenaza (corrección 3): un inmueble puede estar en dos zonas traslapadas
# ---------------------------------------------------------------------------

def expandir_amenazas(df: pd.DataFrame) -> pd.DataFrame:
    """Una fila por (inmueble, amenaza). La fila 'secundaria' usa el tipo, nivel y
    zona del polígono traslapado; si es inundación, la distancia al cauce de esa zona."""
    base = df.copy()
    base["amenaza_evaluada"] = "principal"
    base["id_zona_evaluada"] = base["id_zona"]
    if "id_zona_secundaria" not in df.columns:
        return base
    s = df[df["id_zona_secundaria"].notna()].copy()
    s["amenaza_evaluada"] = "secundaria"
    s["id_zona_evaluada"] = s["id_zona_secundaria"]
    s["tipo_amenaza"] = s["tipo_amenaza_secundaria"]
    s["nivel_amenaza_final"] = s["nivel_amenaza_secundaria"]
    s["nivel_amenaza"] = s["nivel_amenaza_secundaria"]
    s["distancia_cauce_m"] = s["distancia_cauce_secundaria_m"]
    s["distancia_vegetacion_m"] = np.nan
    s.loc[s["tipo_amenaza"] == "deslizamiento", "tiene_muro_contencion"] = False
    if "eventos_zona_secundaria" in s.columns:
        s["eventos_zona"] = s["eventos_zona_secundaria"].fillna(0)
    return pd.concat([base, s], ignore_index=True)


def puntaje_total(df: pd.DataFrame, P: dict | None = None, mult_por_zona: dict | None = None) -> pd.DataFrame:
    """Puntaje final por inmueble = el mayor entre sus amenazas.

    mult_por_zona = {"ZI-05": {"mult_A": 0.5}} aplica una medida solo a la amenaza
    evaluada en esa zona (p. ej. una canalización en ZI-05 no reduce el deslizamiento
    de ZD-04). Las columnas mult_* del df se aplican a todas las amenazas del inmueble
    (p. ej. reubicar: mult_E = 0; mejoramiento: mult_VF).
    """
    x = expandir_amenazas(df)
    for zona, mults in (mult_por_zona or {}).items():
        sel = x["id_zona_evaluada"] == zona
        for k, v in mults.items():
            x[k] = x[k].fillna(1.0) if k in x.columns else 1.0
            x.loc[sel, k] = x.loc[sel, k] * v
    todas = puntaje(x, P)
    d = todas.sort_values("puntaje", ascending=False).drop_duplicates("id_inmueble")
    # puntaje de la amenaza que NO quedó como dominante (para mostrarlo en la ficha)
    alt = todas.merge(d[["id_inmueble", "amenaza_evaluada"]], on="id_inmueble", suffixes=("", "_dom"))
    alt = alt[alt["amenaza_evaluada"] != alt["amenaza_evaluada_dom"]].set_index("id_inmueble")["puntaje"]
    d["puntaje_otra_amenaza"] = d["id_inmueble"].map(alt)
    return posicionar(d.sort_index())


# ---------------------------------------------------------------------------
# Explicación: cuántos puntos aporta cada variable
# ---------------------------------------------------------------------------
# Para cada variable se recalcula el puntaje poniéndola en su valor "mejor"
# (contrafactual). La diferencia es lo que esa variable le suma al riesgo.
CONTRAFACTUALES = {
    "nivel de amenaza":        ("a_nivel", 0.3),
    "cercanía a la amenaza":   ("a_factor", 0.0),
    "emergencias en la zona":  ("a_zona", 0.0),
    "material":                ("vf_material", PARAMS["material"]["Bloque/concreto"]),
    "estado estructural":      ("vf_estado", PARAMS["estado"]["Bueno"]),
    "ocupación informal":      ("vf_informal", 0.0),
    "falta de protección":     ("vf_proteccion", 0.0),
    "eventos previos":         ("vf_eventos", 0.0),
    "grupo SISBÉN":            ("vs_sisben", PARAMS["sisben"]["D"]),
    "personas dependientes":   ("vs_dependientes", 0.0),
    "tenencia":                ("vs_tenencia", PARAMS["tenencia"]["Propia"]),
    # exposición: solo cuenta lo que excede a un hogar típico (4 personas)
    "número de personas":      ("E", PARAMS["E_min"] + (1 - PARAMS["E_min"]) * 4 / PARAMS["personas_ref"]),
}


def _recombinar(d, P, cambios: dict):
    """Recalcula el puntaje (sin multiplicadores de medidas) a partir de las sub-variables."""
    cols = [c for g in SUBVARS.values() for c in g.values()] + ["E"]
    x = pd.DataFrame({c: d[c] for c in cols}, index=d.index)
    for c, v in cambios.items():
        x[c] = v
    A, VF, VS = _combinar(x, P)
    return 100 * A * (P["w_vf"] * VF + P["w_vs"] * VS) * x["E"]


def aportes(d: pd.DataFrame, P: dict | None = None) -> pd.DataFrame:
    """Puntos que aporta cada variable (>= 0) para cada inmueble."""
    P = P or PARAMS
    base = _recombinar(d, P, {})
    out = {}
    for nombre, (col, mejor) in CONTRAFACTUALES.items():
        mejor_s = np.minimum(d[col], mejor) if col == "E" else pd.Series(mejor, index=d.index).where(d[col].notna())
        out[nombre] = (base - _recombinar(d, P, {col: mejor_s})).clip(lower=0).round(1)
    return pd.DataFrame(out, index=d.index)


def explicar(d: pd.DataFrame, P: dict | None = None, top: int = 3) -> pd.DataFrame:
    """Agrega top-3 de variables con sus puntos y una frase en lenguaje sencillo."""
    P = P or PARAMS
    ap = aportes(d, P)
    d = d.copy()
    frases, tops = [], []
    for i, row in d.iterrows():
        a = ap.loc[i].sort_values(ascending=False)
        a = a[a > 0.5].head(top)
        tops.append("; ".join(f"{k} (+{v:.0f})" for k, v in a.items()))
        frases.append(_frase(row, a))
    d["variables_clave"] = tops
    d["explicacion"] = frases
    return d.join(ap.add_prefix("aporte_"))


def _frase(r, a) -> str:
    detalle = {
        "nivel de amenaza": f"está en zona de amenaza {r.get('nivel_amenaza_final', r['nivel_amenaza'])} de {TIPOS[r['tipo_amenaza']]}"
                            + (f" (zona {r['id_zona_evaluada']}, traslapada con su zona {r['id_zona']})"
                               if r.get("amenaza_evaluada") == "secundaria" else ""),
        "cercanía a la amenaza": {
            "inundacion": ("está al borde del cauce" if r['distancia_cauce_m'] < 1 else f"queda a {r['distancia_cauce_m']:.0f} m del cauce")
                          if pd.notna(r['distancia_cauce_m']) else "está cerca del cauce",
            "deslizamiento": f"está en una pendiente de {r['pendiente_terreno_pct']:.0f} %",
            "incendio_forestal": ("colinda con la vegetación" if r['distancia_vegetacion_m'] < 1 else f"queda a {r['distancia_vegetacion_m']:.0f} m de la vegetación")
                                 if pd.notna(r['distancia_vegetacion_m']) else "está cerca de la vegetación",
        }[r["tipo_amenaza"]],
        "emergencias en la zona": f"su zona ({r.get('id_zona_evaluada', r['id_zona'])}) ha tenido {int(r['eventos_zona'])} emergencias desde 2015",
        "eventos previos": ("ya tuvo 1 emergencia" if int(r['eventos_previos']) == 1
                            else f"ya tuvo {int(r['eventos_previos'])} emergencias"),
        "falta de protección": {
            "inundacion": "no tiene alcantarillado",
            "deslizamiento": "no tiene muro de contención"
                             + ("" if r["tiene_alcantarillado"] else " ni alcantarillado"),
            "incendio_forestal": "",
        }[r["tipo_amenaza"]],
        "material": f"está construida en {str(r['material_predominante']).lower()}",
        "estado estructural": f"su estructura está en estado {str(r['estado_estructural']).lower()}"
                              + (" (sin visita técnica)" if r["construccion_nueva"] and r["nunca_visitado"] else ""),
        "ocupación informal": "es una ocupación informal",
        "grupo SISBÉN": (f"tiene un hogar en SISBÉN {r['sisben_peor']}" if r['sisben_peor'] != "Sin encuesta"
                         else "tiene un hogar sin encuesta SISBÉN") if pd.notna(r['sisben_peor'])
                        else f"es estrato {int(r['estrato'])}",
        "personas dependientes": "viven " + ", ".join(x for x in [
            _n(r["menores_5"], "niño menor de 5 años", "niños menores de 5 años"),
            _n(r["adultos_mayores"], "adulto mayor", "adultos mayores"),
            _n(r["personas_discapacidad"], "persona con discapacidad", "personas con discapacidad")] if x),
        "tenencia": f"la tenencia es {str(r['tenencia_peor']).lower()}",
        "número de personas": f"viven {int(r['num_personas'])} personas",
    }
    cab = f"Riesgo {r['nivel'].lower()} ({r['puntaje']:.0f}/100)"
    if a.empty:
        return f"{cab}: ninguna variable sube mucho el puntaje."
    return f"{cab} porque {_lista([detalle[k] for k in a.index])}."


def _n(x, sing, plur):
    x = int(x)
    return "" if x == 0 else (f"1 {sing}" if x == 1 else f"{x} {plur}")


def _lista(xs):
    xs = [x for x in xs if x]
    if not xs:
        return ""
    return xs[0] if len(xs) == 1 else ", ".join(xs[:-1]) + " y " + xs[-1]


# ---------------------------------------------------------------------------
# Validación
# ---------------------------------------------------------------------------

def validar_con_eventos(d: pd.DataFrame, eventos: pd.DataFrame) -> pd.DataFrame:
    """Por zona: riesgo promedio vs. emergencias históricas."""
    ev = eventos.groupby("id_zona").agg(eventos=("id_evento", "size"),
                                        viviendas_afectadas=("viviendas_afectadas", "sum"),
                                        personas_afectadas=("personas_afectadas", "sum"))
    z = d.groupby("id_zona").agg(inmuebles=("id_inmueble", "size"), riesgo_prom=("puntaje", "mean"),
                                 criticos=("nivel", lambda s: (s == "Crítico").sum()))
    z = z.join(ev).fillna(0)
    z["eventos_por_100_inm"] = (100 * z["eventos"] / z["inmuebles"]).round(1)
    return z.round(1).sort_values("riesgo_prom", ascending=False)


def sensibilidad(df: pd.DataFrame, n: int = 200, ruido: float = 0.2, semilla: int = 0) -> dict:
    """Mueve todos los pesos ±20 % al azar y mide qué tan estable es la priorización."""
    from scipy.stats import spearmanr
    rng = np.random.default_rng(semilla)
    base = puntaje_total(df).set_index("id_inmueble")
    top_base = set(base.nsmallest(50, "posicion").index)
    crit_base = set(base.index[base["nivel"] == "Crítico"])
    rhos, top50, jac = [], [], []
    for _ in range(n):
        P = copy.deepcopy(PARAMS)
        for grupo in ("pesos_A", "pesos_VF", "pesos_VS"):
            w = {k: v * rng.uniform(1 - ruido, 1 + ruido) for k, v in P[grupo].items()}
            s = sum(w.values())
            P[grupo] = {k: v / s for k, v in w.items()}
        wvf = 0.5 * rng.uniform(1 - ruido, 1 + ruido)
        P["w_vf"], P["w_vs"] = wvf, 1 - wvf
        r = puntaje_total(df, P).set_index("id_inmueble").reindex(base.index)
        rhos.append(spearmanr(base["puntaje"], r["puntaje"]).statistic)
        top50.append(len(top_base & set(r.nsmallest(50, "posicion").index)) / 50)
        crit = set(r.index[r["nivel"] == "Crítico"])
        jac.append(len(crit & crit_base) / max(len(crit | crit_base), 1))
    q = lambda x: (round(float(np.percentile(x, 5)), 3), round(float(np.median(x)), 3))
    return {"spearman_p5_mediana": q(rhos), "top50_coincidencia_p5_mediana": q(top50),
            "criticos_jaccard_p5_mediana": q(jac)}


# ---------------------------------------------------------------------------
# Exportación
# ---------------------------------------------------------------------------
COLS_RESULTADOS = ["id_inmueble", "puntaje", "nivel", "posicion", "id_zona", "barrio", "localidad",
                   "tipo_amenaza", "nivel_amenaza_final", "id_zona_evaluada", "puntaje_otra_amenaza", "A", "VF", "VS", "E", "variables_clave",
                   "explicacion", "requiere_visita"]
# Vista funcionario: sin datos de hogares individuales (ni teléfono, ni SISBÉN por hogar)
COLS_FUNCIONARIO = COLS_RESULTADOS + ["latitud", "longitud", "num_hogares", "num_personas", "menores_5",
                                      "adultos_mayores", "personas_discapacidad", "tipo_ocupacion",
                                      "material_predominante", "estado_estructural", "construccion_nueva",
                                      "dato_imputado", "revisar_nivel", "codigo_predial"] + [f"aporte_{k}" for k in CONTRAFACTUALES]
ORDEN_NIVELES = ["Crítico", "Alto", "Medio", "Bajo"]


def preparar(d):
    d = d.copy()
    if "requiere_visita" not in d.columns:
        d["requiere_visita"] = d["construccion_nueva"].astype(bool) & d["nunca_visitado"].astype(bool)
    d["dato_imputado"] = d["material_predominante_imputado"].astype(bool) | d["estado_estructural_imputado"].astype(bool)
    for c in ("A", "VF", "VS", "E"):
        d[c] = d[c].round(3)
    return d.sort_values("posicion")


def indicadores(d) -> dict:
    crit = d[d["nivel"] == "Crítico"]
    return {
        "inmuebles": int(len(d)), "personas": int(d["num_personas"].sum()),
        "inmuebles_por_nivel": {k: int((d["nivel"] == k).sum()) for k in ORDEN_NIVELES},
        "personas_por_nivel": {k: int(d.loc[d["nivel"] == k, "num_personas"].sum()) for k in ORDEN_NIVELES},
        "en_riesgo_critico": {"menores_5": int(crit["menores_5"].sum()),
                              "adultos_mayores": int(crit["adultos_mayores"].sum()),
                              "personas_discapacidad": int(crit["personas_discapacidad"].sum())},
        "requieren_visita": int(d["requiere_visita"].sum()),
    }


def resumen_zonas(d) -> pd.DataFrame:
    """Vista pública: solo agregados por zona (nada por inmueble ni por hogar)."""
    filas = []
    for z, g in d.groupby("id_zona"):
        crit = g[g["nivel"] == "Crítico"]
        fila = {"id_zona": z, "tipo_amenaza": g["tipo_amenaza"].iat[0],
                "barrios": ", ".join(sorted(g["barrio"].unique())), "localidad": g["localidad"].mode().iat[0],
                "inmuebles": len(g), "personas": int(g["num_personas"].sum()),
                "riesgo_promedio": round(g["puntaje"].mean(), 1)}
        fila.update({f"inmuebles_{k.lower().replace('í', 'i')}": int((g["nivel"] == k).sum()) for k in ORDEN_NIVELES})
        fila.update({"personas_criticas": int(crit["num_personas"].sum()),
                     "menores_5_criticos": int(crit["menores_5"].sum()),
                     "adultos_mayores_criticos": int(crit["adultos_mayores"].sum()),
                     "discapacidad_criticos": int(crit["personas_discapacidad"].sum()),
                     "requieren_visita": int(g["requiere_visita"].sum())})
        filas.append(fila)
    return pd.DataFrame(filas).sort_values("riesgo_promedio", ascending=False)
