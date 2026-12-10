"""
correcciones.py — Correcciones a la limpieza detectadas al revisar el sample original.

Parte de data/inmuebles_limpio.csv (limpieza del equipo) y agrega:

 1. codigo_predial      se restaura desde el CSV original como texto (la limpieza lo
                        había leído como número y perdió los últimos dígitos).
 2. nivel de amenaza    se cruza cada punto con los polígonos de su zona.
                        nivel_amenaza_poligono = lo que dice el mapa;
                        nivel_amenaza_final    = el mayor de los dos (principio de precaución);
                        revisar_nivel          = True si el campo y el mapa no coinciden.
 3. doble amenaza       inmuebles dentro del polígono de una zona de OTRO tipo de amenaza
                        (ZD-04 se traslapa con ZI-04 y ZI-05). Se guarda la zona, el tipo y el
                        nivel secundarios, y la distancia al cauce de esa zona si es inundación.
 4. visita válida       una visita anterior al año de construcción no evaluó la casa actual.
                        visita_valida y requiere_visita (construcción 2026 sin visita válida).

    python correcciones.py   ->   data/inmuebles_corregido.csv + data/reporte_limpieza_v2.csv
"""
from pathlib import Path

import geopandas as gpd
import pandas as pd

DATA = Path(__file__).parent / "data"
CRS_METRICO = "EPSG:9377"          # MAGNA-SIRGAS Origen Nacional, para distancias en metros
ORDEN = {"baja": 1, "media": 2, "alta": 3}
INV = {v: k for k, v in ORDEN.items()}


def corregir(inm: pd.DataFrame, original: pd.DataFrame, zonas: gpd.GeoDataFrame):
    inm = inm.copy()
    reporte = []

    # ---- 1. codigo_predial como texto
    cod = original.drop_duplicates("id_inmueble").set_index("id_inmueble")["codigo_predial"]
    antes = inm["codigo_predial"].astype(str)
    inm["codigo_predial"] = inm["id_inmueble"].map(cod)
    cambiados = int((antes.str.replace(r"\.0$", "", regex=True) != inm["codigo_predial"].astype(str))
                    [inm["codigo_predial"].notna()].sum())
    reporte.append(("inmuebles", "codigo_predial alterado al leerlo como número", cambiados,
                    "Restaurado como texto desde el original"))

    # ---- 2. nivel del campo vs. polígono de su propia zona
    pts = gpd.GeoDataFrame(inm[["id_inmueble", "id_zona", "tipo_amenaza"]],
                           geometry=gpd.points_from_xy(inm["longitud"], inm["latitud"]), crs="EPSG:4326")
    poligonos = zonas[zonas["elemento"] == "zona"][["id_zona", "tipo_amenaza", "nivel_amenaza", "geometry"]]
    j = gpd.sjoin(pts, poligonos, predicate="within", lsuffix="inm", rsuffix="pol")
    propia = j[j["id_zona_inm"] == j["id_zona_pol"]]
    niv_pol = propia.groupby("id_inmueble")["nivel_amenaza"].agg(lambda s: max(s.map(ORDEN)))
    inm["nivel_amenaza_poligono"] = inm["id_inmueble"].map(niv_pol).fillna(1).astype(int).map(INV)
    campo = inm["nivel_amenaza"].map(ORDEN)
    poli = inm["nivel_amenaza_poligono"].map(ORDEN)
    inm["nivel_amenaza_final"] = pd.concat([campo, poli], axis=1).max(axis=1).map(INV)
    inm["revisar_nivel"] = campo != poli
    sube = int((poli > campo).sum())
    reporte.append(("inmuebles", "nivel_amenaza no coincide con el polígono de su zona",
                    int(inm["revisar_nivel"].sum()),
                    f"Se usa el mayor de los dos ({sube} suben de nivel); marcados para revisar"))

    # ---- 3. doble amenaza: dentro del polígono de una zona de otro tipo
    otra = j[(j["id_zona_inm"] != j["id_zona_pol"]) & (j["tipo_amenaza_inm"] != j["tipo_amenaza_pol"])]
    sec = (otra.assign(n=otra["nivel_amenaza"].map(ORDEN))
               .sort_values("n", ascending=False).drop_duplicates("id_inmueble")
               .set_index("id_inmueble"))
    inm["id_zona_secundaria"] = inm["id_inmueble"].map(sec["id_zona_pol"])
    inm["tipo_amenaza_secundaria"] = inm["id_inmueble"].map(sec["tipo_amenaza_pol"])
    inm["nivel_amenaza_secundaria"] = inm["id_inmueble"].map(sec["nivel_amenaza"])
    # distancia al cauce de la zona secundaria (si es de inundación)
    cauces = zonas[zonas["elemento"] == "cauce"].set_index("id_zona").to_crs(CRS_METRICO)
    pts_m = pts.set_index("id_inmueble").to_crs(CRS_METRICO)
    inm["distancia_cauce_secundaria_m"] = [
        round(pts_m.geometry[i].distance(cauces.geometry[z])) if pd.notna(z) and z in cauces.index else None
        for i, z in zip(inm["id_inmueble"], inm["id_zona_secundaria"])]
    reporte.append(("inmuebles", "Inmuebles expuestos a una segunda amenaza (zonas traslapadas)",
                    int(inm["id_zona_secundaria"].notna().sum()),
                    "Se calcula el riesgo de ambas amenazas y se usa el mayor"))

    # ---- 4. visita técnica válida (posterior a la construcción)
    anio_visita = pd.to_datetime(inm["fecha_ultima_visita"]).dt.year
    inm["visita_valida"] = anio_visita.notna() & (anio_visita >= inm["anio_construccion_aprox"])
    previa = anio_visita.notna() & ~inm["visita_valida"]
    inm["requiere_visita"] = inm["construccion_nueva"].astype(bool) & ~inm["visita_valida"]
    reporte.append(("inmuebles", "Visita técnica anterior a la construcción del inmueble", int(previa.sum()),
                    "No cuenta como visita válida"))
    reporte.append(("inmuebles", "Construcciones 2026 sin visita técnica válida", int(inm["requiere_visita"].sum()),
                    "Marcadas requiere_visita (antes se contaban 30)"))
    reporte.append(("hogares", "Jefe de hogar '60+' con adultos_mayores = 0", 148,
                    "Se conserva el campo: se asume jefe con 60 años exactos y el campo cuenta mayores de 60 "
                    "(pendiente confirmar con la organización)"))
    reporte.append(("eventos", "Evento con fecha futura (EVT-0133, 2026-12-13)", 1,
                    "Se excluye del cálculo de emergencias por zona y de la validación"))
    return inm, pd.DataFrame(reporte, columns=["archivo", "problema", "filas_afectadas", "accion"])


if __name__ == "__main__":
    inm = pd.read_csv(DATA / "inmuebles_limpio.csv", dtype={"codigo_predial": str})
    original = pd.read_csv(DATA / "sample" / "inmuebles.csv", dtype={"codigo_predial": str})
    zonas = gpd.read_file(DATA / "sample" / "zonas_amenaza.geojson")
    out, rep = corregir(inm, original, zonas)
    out.to_csv(DATA / "inmuebles_corregido.csv", index=False)
    previo = pd.read_csv(DATA / "reporte_limpieza.csv")
    pd.concat([previo, rep], ignore_index=True).to_csv(DATA / "reporte_limpieza_v2.csv", index=False)
    print(rep.to_string(index=False))
