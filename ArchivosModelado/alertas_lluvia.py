"""
alertas_lluvia.py — Motor de alertas tempranas por lluvia (Anticipa BAQ).

Reproduce septiembre de 2026 hora a hora y decide, para cada zona, si está en
alerta amarilla (1), naranja (2) o roja (3). Usa dos señales:

  1. INTENSIDAD: lluvia en una hora frente al umbral oficial de la zona
     (umbral_lluvia_mm_h del GeoJSON). Es lo que desborda un cauce.
  2. ACUMULADO: lluvia de las últimas 24 h (inundación) o 72 h (ladera).
     Los deslizamientos ocurren cuando el suelo ya está saturado, a veces días
     después del aguacero. Los umbrales salen de la lluvia registrada en las
     emergencias históricas (eventos_historicos.csv).

Para incendio (sin umbral de lluvia) la señal es la sequía: días seguidos sin llover.

La lluvia de una zona = la mayor entre las estaciones que la cubren (precaución).
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

NIVELES = {0: "Sin alerta", 1: "Amarilla", 2: "Naranja", 3: "Roja"}

PARAMS = {
    # Intensidad horaria: fracción del umbral oficial de la zona
    "intensidad": {1: 0.6, 2: 1.0, 3: 1.5},
    "persistencia_intensidad_h": 12,   # una alerta por intensidad se mantiene 12 h
    # Acumulado: percentiles de la lluvia de 24 h en emergencias históricas del mismo tipo
    # (amarilla = cayó en el 90 % de las emergencias, naranja = 75 %, roja = 50 %)
    "percentiles_acumulado": {1: 10, 2: 25, 3: 50},
    "ventana_h": {"inundacion": 24, "deslizamiento": 72},
    # Incendio: días seguidos con menos de 1 mm
    "sequia_dias": {1: 7, 2: 14, 3: 21},
    "dia_seco_mm": 1.0,
    # Notificaciones: desde qué nivel se avisa a los hogares
    "nivel_notificar": 2,
}


# ---------------------------------------------------------------------------
# Datos
# ---------------------------------------------------------------------------

def cargar(ruta_lluvia, ruta_estaciones, ruta_zonas, ruta_eventos):
    import geopandas as gpd
    lluvia = pd.read_csv(ruta_lluvia, parse_dates=["fecha_hora"])
    est = pd.read_csv(ruta_estaciones)
    z = gpd.read_file(ruta_zonas)
    zonas = (z[z["elemento"] == "zona"].drop_duplicates("id_zona")
             .set_index("id_zona")[["nombre_zona", "tipo_amenaza", "umbral_lluvia_mm_h"]])
    eventos = pd.read_csv(ruta_eventos, parse_dates=["fecha"])
    return lluvia, est, zonas, eventos


def lluvia_por_zona(lluvia: pd.DataFrame, est: pd.DataFrame) -> pd.DataFrame:
    """Tabla hora × zona con la lluvia (mm/h) de la estación más lluviosa que la cubre."""
    cobertura = (est.assign(id_zona=est["zonas_cubiertas"].str.split(r",\s*"))
                    .explode("id_zona")[["id_estacion", "id_zona"]])
    ancho = lluvia.pivot_table(index="fecha_hora", columns="id_estacion", values="lluvia_mm")
    return pd.DataFrame({z: ancho[g["id_estacion"]].max(axis=1)
                         for z, g in cobertura.groupby("id_zona")}).sort_index()


def umbrales_acumulado(eventos: pd.DataFrame, P=None) -> dict:
    """mm acumulados por nivel y tipo, desde la lluvia de 24 h de emergencias históricas."""
    P = P or PARAMS
    tipo = eventos["id_zona"].str[:2].map({"ZI": "inundacion", "ZD": "deslizamiento"})
    out = {}
    for t in ("inundacion", "deslizamiento"):
        mm = eventos.loc[tipo == t, "lluvia_mm_24h"]
        out[t] = {n: round(float(np.percentile(mm, p)), 1) for n, p in P["percentiles_acumulado"].items()}
    return out


# ---------------------------------------------------------------------------
# Motor
# ---------------------------------------------------------------------------

def _nivel_por_umbrales(valor: pd.Series, umbrales: dict) -> pd.Series:
    n = pd.Series(0, index=valor.index)
    for nivel, u in sorted(umbrales.items()):
        n = n.where(valor < u, nivel)
    return n


def calcular_alertas(Z: pd.DataFrame, zonas: pd.DataFrame, u_acum: dict, P=None) -> dict:
    """Devuelve {'nivel', 'por_intensidad', 'por_acumulado', 'por_sequia', 'acumulado'}: tablas hora × zona."""
    P = P or PARAMS
    nivel, n_int, n_acu, n_seq, acum = {}, {}, {}, {}, {}
    for z in Z.columns:
        tipo = zonas.loc[z, "tipo_amenaza"]
        s = Z[z]
        if tipo == "incendio_forestal":
            seco = (s.resample("D").sum() < P["dia_seco_mm"]).astype(int)
            racha = seco.groupby((seco == 0).cumsum()).cumsum()          # días secos seguidos
            racha_h = racha.reindex(s.index, method="ffill").fillna(0)
            n_seq[z] = _nivel_por_umbrales(racha_h, P["sequia_dias"])
            n_int[z] = n_acu[z] = pd.Series(0, index=s.index)
            acum[z] = racha_h
        else:
            u = zonas.loc[z, "umbral_lluvia_mm_h"]
            ni = _nivel_por_umbrales(s, {k: f * u for k, f in P["intensidad"].items()})
            n_int[z] = ni.rolling(P["persistencia_intensidad_h"], min_periods=1).max().astype(int)
            a = s.rolling(P["ventana_h"][tipo], min_periods=1).sum()
            n_acu[z] = _nivel_por_umbrales(a, u_acum[tipo])
            n_seq[z] = pd.Series(0, index=s.index)
            acum[z] = a
        nivel[z] = pd.concat([n_int[z], n_acu[z], n_seq[z]], axis=1).max(axis=1)
    f = lambda d: pd.DataFrame(d)[Z.columns]
    return {"nivel": f(nivel), "por_intensidad": f(n_int), "por_acumulado": f(n_acu),
            "por_sequia": f(n_seq), "acumulado": f(acum)}


def episodios(al: dict, Z: pd.DataFrame, zonas: pd.DataFrame) -> pd.DataFrame:
    """Agrupa horas seguidas en alerta en episodios (inicio, fin, nivel máximo, qué la disparó)."""
    filas = []
    for z in al["nivel"].columns:
        n = al["nivel"][z]
        activo = n > 0
        grupo = (activo != activo.shift()).cumsum()[activo]
        for _, idx in grupo.groupby(grupo).groups.items():
            seg = n.loc[idx]
            causas = []
            if al["por_intensidad"].loc[idx, z].max() > 0:
                causas.append("intensidad horaria")
            if al["por_acumulado"].loc[idx, z].max() > 0:
                causas.append("lluvia acumulada")
            if al["por_sequia"].loc[idx, z].max() > 0:
                causas.append("sequía")
            nmax = int(seg.max())
            filas.append({
                "id_zona": z, "nombre_zona": zonas.loc[z, "nombre_zona"], "tipo_amenaza": zonas.loc[z, "tipo_amenaza"],
                "inicio": idx.min(), "fin": idx.max(), "horas": len(idx),
                "nivel_max": NIVELES[nmax], "nivel_max_n": nmax,
                "inicio_naranja": seg.index[seg >= 2].min() if (seg >= 2).any() else pd.NaT,
                "lluvia_max_mm_h": round(float(Z.loc[idx, z].max()), 1),
                "acumulado_max_mm": round(float(al["acumulado"].loc[idx, z].max()), 1),
                "causa": " + ".join(causas),
            })
    return pd.DataFrame(filas).sort_values(["inicio", "id_zona"]).reset_index(drop=True)


# ---------------------------------------------------------------------------
# Validación contra emergencias reales del mismo período
# ---------------------------------------------------------------------------

def validar(al: dict, eventos: pd.DataFrame, solo_hora: dict | None = None) -> pd.DataFrame:
    """Para cada emergencia del período: ¿la zona estaba en alerta ese día o en las 24 h previas?
    y con cuántas horas de anticipación empezó la alerta (dentro de las 72 h previas)."""
    n = al["nivel"]
    ini, fin = n.index.min(), n.index.max()
    ev = eventos[(eventos["fecha"] >= ini.normalize()) & (eventos["fecha"] <= fin)]
    filas = []
    for _, e in ev.iterrows():
        z = e["id_zona"]
        if z not in n.columns:
            continue
        dia_fin = e["fecha"] + pd.Timedelta(hours=23)
        ventana = n.loc[e["fecha"] - pd.Timedelta(hours=24):dia_fin, z]
        previas = n.loc[e["fecha"] - pd.Timedelta(hours=72):dia_fin, z]
        primera = previas[previas > 0].index.min() if (previas > 0).any() else pd.NaT
        fila = {"id_evento": e["id_evento"], "fecha": e["fecha"].date(), "id_zona": z, "tipo_evento": e["tipo_evento"],
                "alerta_max": NIVELES[int(ventana.max())], "detectado": bool(ventana.max() > 0),
                "horas_de_anticipacion": (round((e["fecha"] - primera).total_seconds() / 3600)
                                          if pd.notna(primera) and primera < e["fecha"] else 0)
                if pd.notna(primera) else None}
        if solo_hora is not None:
            fila["detectado_solo_intensidad"] = bool(solo_hora.loc[e["fecha"] - pd.Timedelta(hours=24):dia_fin, z].max() > 0)
        filas.append(fila)
    return pd.DataFrame(filas)


# ---------------------------------------------------------------------------
# Notificaciones simuladas (Ley 1581: solo hogares que aceptaron)
# ---------------------------------------------------------------------------
MENSAJES = {
    ("inundacion", 2): "Anticipa BAQ: ALERTA NARANJA por lluvia en {zona}. El arroyo puede crecer. Aleje a niños y mayores del cauce y tenga lista su maleta de emergencia.",
    ("inundacion", 3): "Anticipa BAQ: ALERTA ROJA en {zona}. Riesgo de desbordamiento. No cruce arroyos. Si su casa está cerca del cauce, vaya al punto de encuentro.",
    ("deslizamiento", 2): "Anticipa BAQ: ALERTA NARANJA en {zona}. El suelo está saturado por la lluvia. Revise grietas en paredes y piso y avise a la línea de emergencias.",
    ("deslizamiento", 3): "Anticipa BAQ: ALERTA ROJA en {zona}. Riesgo de deslizamiento. Si ve grietas nuevas o árboles inclinados, salga de la vivienda y vaya al punto de encuentro.",
    ("incendio_forestal", 2): "Anticipa BAQ: ALERTA NARANJA por sequía en {zona}. No queme basuras ni haga fogatas. Reporte humo a los bomberos.",
    ("incendio_forestal", 3): "Anticipa BAQ: ALERTA ROJA por sequía en {zona}. Riesgo alto de incendio. Tenga a mano agua y una ruta de salida.",
}


def notificaciones(epis: pd.DataFrame, zonas: pd.DataFrame, inmuebles: pd.DataFrame, hogares: pd.DataFrame,
                   P=None) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Por cada episodio que llega a naranja: una alerta general de zona (sin restricción)
    y mensajes a hogares que ACEPTARON notificaciones, empezando por los inmuebles críticos.
    No incluye teléfonos: el envío real lo haría el sistema de mensajería con su propio registro."""
    P = P or PARAMS
    inm = inmuebles[["id_inmueble", "id_zona", "nivel", "posicion"]].copy()
    if "id_zona_secundaria" in inmuebles.columns:
        sec = inmuebles.loc[inmuebles["id_zona_secundaria"].notna(), ["id_inmueble", "id_zona_secundaria", "nivel", "posicion"]]
        inm = pd.concat([inm, sec.rename(columns={"id_zona_secundaria": "id_zona"})])
    hog = hogares[["id_hogar", "id_inmueble", "canal_contacto_preferido", "acepta_notificaciones"]].merge(inm, on="id_inmueble")
    orden_nivel = {"Crítico": 0, "Alto": 1, "Medio": 2, "Bajo": 3}
    resumen, mensajes = [], []
    for _, ep in epis[epis["nivel_max_n"] >= P["nivel_notificar"]].iterrows():
        z, tipo, nv = ep["id_zona"], ep["tipo_amenaza"], ep["nivel_max_n"]
        texto = MENSAJES[(tipo, min(nv, 3))].format(zona=ep["nombre_zona"])
        h = hog[hog["id_zona"] == z]
        ok = h[h["acepta_notificaciones"].astype(bool)].copy()
        ok["_o"] = ok["nivel"].map(orden_nivel)
        ok = ok.sort_values(["_o", "posicion"])
        resumen.append({
            "id_zona": z, "nombre_zona": ep["nombre_zona"], "envio": ep["inicio_naranja"], "nivel": ep["nivel_max"],
            "alerta_general_de_zona": texto,
            "hogares_en_zona": len(h), "hogares_notificados": len(ok), "hogares_sin_autorizacion": int(len(h) - len(ok)),
            "de_inmuebles_criticos": int((ok["nivel"] == "Crítico").sum()),
            **{f"por_{c.lower().replace(' ', '_')}": int((ok["canal_contacto_preferido"] == c).sum())
               for c in ("WhatsApp", "SMS", "Llamada", "Visita presencial")},
        })
        for _, r in ok.iterrows():
            mensajes.append({"envio": ep["inicio_naranja"], "id_zona": z, "id_hogar": r["id_hogar"],
                             "id_inmueble": r["id_inmueble"], "nivel_riesgo_inmueble": r["nivel"],
                             "canal": r["canal_contacto_preferido"], "mensaje": texto})
    return pd.DataFrame(resumen), pd.DataFrame(mensajes)


# ---------------------------------------------------------------------------
# Exportar para el mapa
# ---------------------------------------------------------------------------

def exportar(al: dict, Z: pd.DataFrame, epis, val, resumen_notif, mensajes, u_acum, carpeta):
    carpeta = Path(carpeta)
    carpeta.mkdir(parents=True, exist_ok=True)
    n = al["nivel"]
    animacion = {
        "niveles": NIVELES,
        "horas": [h.strftime("%Y-%m-%dT%H:%M") for h in n.index],
        "nivel_por_zona": {z: n[z].astype(int).tolist() for z in n.columns},
        "lluvia_mm_h_por_zona": {z: Z[z].round(1).tolist() for z in Z.columns},
        "umbrales_acumulado_mm": u_acum,
        "parametros": {k: v for k, v in PARAMS.items()},
    }
    (carpeta / "alertas_animacion.json").write_text(json.dumps(animacion, ensure_ascii=False), encoding="utf-8")
    epis.drop(columns="nivel_max_n").to_csv(carpeta / "alertas_episodios.csv", index=False)
    val.to_csv(carpeta / "alertas_validacion.csv", index=False)
    resumen_notif.to_csv(carpeta / "notificaciones_resumen.csv", index=False)
    mensajes.to_csv(carpeta / "notificaciones_simuladas.csv", index=False)
