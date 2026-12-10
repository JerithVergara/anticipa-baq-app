# Simulador del plan de prevención — guía rápida

`plan_simulador.py` calcula **qué pasaría si se ejecuta un plan**: cuántos inmuebles críticos bajan de nivel, cuántas personas (y cuántos menores, adultos mayores y personas con discapacidad) salen de riesgo crítico, cuánto cuesta y cómo cambia la ciudad después de cada paso.

Usa exactamente el mismo modelo de riesgo (`modelo_riesgo.puntaje_total`), así que la meta de reducción es coherente con los puntajes del mapa.

> **División del trabajo:** las **reglas** del plan (qué medida va en cada zona y en qué orden) las define el equipo del plan. El simulador solo calcula su efecto.

## Cómo se escribe un plan

Un plan es una lista **ordenada** de acciones:

```python
import modelo_riesgo as m, plan_simulador as ps

df  = m.cargar("data/inmuebles_corregido.csv", "data/hogares_limpio.csv", "data/eventos_limpio.csv")
geo = ps.medidas_zonas("data/sample/zonas_amenaza.geojson")

plan = [
    {"medida": "mitigar",  "zona": "ZD-01"},
    {"medida": "reubicar", "zona": "ZI-05", "filtro": "nivel == 'Crítico' and tipo_ocupacion == 'Informal'"},
    {"medida": "comunicar", "filtro": "nivel in ['Crítico', 'Alto']"},
]
res = ps.simular_plan(df, plan, geo)
res["meta"]      # la meta de reducción que pide el reto
res["pasos"]     # el estado después de cada acción (para la animación)
```

| Campo de la acción | Para qué |
|---|---|
| `medida` | `reubicar`, `mitigar`, `mejorar`, `comunicar` o `vigilar` |
| `zona` | `id_zona`. Obligatoria para `mitigar` (la obra beneficia a toda la zona) |
| `filtro` | Condición sobre la línea base, en sintaxis de pandas. Ej.: `"nivel == 'Crítico' and estado_estructural == 'Malo'"`. Se puede usar cualquier columna del modelo (`nivel`, `tipo_ocupacion`, `requiere_visita`, `nivel_amenaza_final`, `menores_5`…) |
| `inmuebles` | Lista de `id_inmueble`, si se quiere escoger a mano |
| `obra` | Solo para mitigar inundación: `"canalizacion"` (por defecto) o `"limpieza"` |
| `nombre` | Texto para mostrar en la interfaz |

## Qué hace cada medida en el modelo

| Medida | Efecto en el puntaje | Origen del supuesto | Costo |
|---|---|---|---|
| **Reubicar** | Exposición = 0 (el inmueble sale del riesgo) | El reto: "la reubicación lleva la exposición a cero" | $135 M por vivienda; se cuenta una vivienda por hogar |
| **Mitigar** (inundación, canalización) | Amenaza × 0,5 en toda la zona | El reto + el documento del equipo | $18 M/m × longitud del cauce de la zona |
| **Mitigar** (inundación, limpieza) | Amenaza × 0,8 | Supuesto: efecto menor, costo anual | $0,12 M/m/año × longitud del cauce |
| **Mitigar** (deslizamiento) | Amenaza × 0,5 y el muro queda construido | El reto: "un muro de contención baja la amenaza" | ($3,2 M + $0,65 M de drenaje)/m × la mitad del perímetro de la zona alta |
| **Mitigar** (incendio) | Amenaza × 0,5 | Documento del equipo | $4,5 M/ha × área de amenaza alta |
| **Mejorar** | La casa queda en estado Bueno y con estructura equivalente a bloque/concreto | El reto: "un mejoramiento baja la vulnerabilidad física" | $28 M por vivienda |
| **Comunicar** | Vulnerabilidad social × 0,85 | Ajustado (antes 0,7): prepara a la familia, no refuerza la casa | $0,35 M por hogar (aproximado con el costo de una visita) |
| **Vigilar** | Vulnerabilidad social × 0,9 + visitas técnicas | Ajustado (antes 0,8): efecto menor que comunicar | $0,35 M por inmueble sin visita válida |

Las longitudes y áreas salen del GeoJSON (`medidas_zonas`). Todos los efectos y costos se cambian en `EFECTOS`, `COSTOS` y `SUPUESTOS_COSTO`, al principio del archivo.

## ⚠️ Tres supuestos que hay que revisar (equipo del plan y mentor)

1. **"Comunicar" sale muy barato frente a su efecto.** Con vulnerabilidad social × 0,7, alertar a los hogares críticos y altos de una zona cuesta unos $20 M y saca varios inmuebles de crítico. Si el plan se ordena solo por costo-efectividad, comunicar queda siempre de primero. ¿Es realista que una campaña de alertas baje el riesgo tanto? Tal vez × 0,85 sea más defendible. Además, un plan que "solo comunica" no convence al jurado.
2. **La canalización es carísima.** Canalizar todo el cauce de una zona cuesta entre $28.000 y $39.000 M. Con esa plata se reubican más de 200 viviendas. Puede ser un hallazgo valioso para el bonus de "mitigar vs. reubicar", pero también puede pasar que no haga falta canalizar todo el cauce (`canalizacion_fraccion_cauce`).
3. **El muro va en la mitad del perímetro de la zona alta.** Es una aproximación de "el borde ladera arriba". Conviene validarla.

## Qué devuelve

| Clave | Contenido |
|---|---|
| `antes` / `despues` | Inmuebles y personas por nivel, críticos, menores, adultos mayores y personas con discapacidad en crítico, reubicados |
| `meta` | **La meta de reducción:** críticos que bajan de nivel, personas que salen de crítico (y cuántos son vulnerables), riesgo reducido, costo total y costo por crítico que baja |
| `pasos` | Para cada acción: qué cubrió, cuánto costó, cuántos críticos bajaron en ese paso y el estado de la ciudad después. **Esto es lo que necesita la animación de "Ejecutar plan"** |
| `inmuebles` | Por inmueble: puntaje y nivel antes y después, y las medidas que recibió |

`ps.exportar(res, "salidas")` escribe `plan_simulacion.json` (para la web) y `plan_inmuebles.csv`.

## Herramientas para decidir el orden

- **`evaluar_acciones(df, candidatas, geo)`**: prueba cada acción **por separado** y devuelve una tabla con críticos que bajan, personas vulnerables que salen de crítico, costo y la prioridad del documento del equipo: `(puntos reducidos × hogares) ÷ costo en millones`.
- **`plan_voraz(df, candidatas, geo, presupuesto)`**: escoge acciones de mayor a menor prioridad hasta agotar el presupuesto. Sirve para el "plan de la IA" del modo 72 Horas.

## Ejemplo

`python correr_plan_ejemplo.py` corre un plan de **ejemplo** de 7 pasos (no es el plan del equipo):

| Paso | Acción | Costo | Críticos restantes |
|---|---|---|---|
| — | Línea base | — | 93 |
| 1 | Reubicar críticos informales en amenaza alta | $11.880 M | 45 |
| 2 | Muro y drenaje en ladera Alto Bonito (ZD-01) | $2.589 M | 38 |
| 3 | Franja cortafuego Villa Linda (ZF-01) | $77 M | 38 |
| 4 | Limpieza del cauce ZI-01 | $254 M | 31 |
| 5 | Mejorar viviendas críticas en mal estado | $1.512 M | 18 |
| 6 | Visitar y controlar construcciones nuevas | $14 M | 18 |
| 7 | Alertas y simulacros en riesgo alto y crítico | $158 M | 1 |

**Resultado:** 92 de 93 críticos bajan de nivel; 774 personas salen de riesgo crítico (157 menores de 5, 96 adultos mayores, 15 personas con discapacidad); costo total de unos $16.500 M.


## Plan del equipo (entregable 3) — `python correr_plan_equipo.py`

Reglas aplicadas zona por zona (detalle en el encabezado de `correr_plan_equipo.py`):

| Regla | Medida | Cuándo |
|---|---|---|
| R1 | Reubicar | Crítico en ronda hídrica (< 30 m del cauce) o que seguiría en riesgo alto aun con obra + mejoramiento |
| R2 | Mitigar (obra de zona) | Quedan críticos o altos. Inundación: limpieza y mantenimiento del cauce; ladera: muro + drenaje; incendio: cortafuego |
| R3 | Mejorar | Crítico o alto con estado no "Bueno" o material precario |
| R4 | Vigilar | Construcción 2026 sin visita técnica válida |
| R5 | Comunicar | Críticos y altos, y riesgo medio con personas dependientes |

**Orden de las zonas:** suma del puntaje de críticos y altos × (1 + proporción de dependientes). El costo no decide el orden; decide la medida.

**Meta:** 93 de 93 críticos bajan de nivel; 783 personas salen de riesgo crítico (159 menores de 5, 97 adultos mayores, 15 con discapacidad). Costo: $35.7 mil millones.
**Solo con medidas físicas** (sin comunicar ni vigilar) se logra lo mismo: 93 de 93, por $35.4 mil millones. La meta no depende de supuestos de comunicación.

Salidas: `plan_por_zona.csv` (entregable 3), `plan_simulacion.json` (web), `plan_inmuebles.csv`, `meta_reduccion.json`, `mitigar_vs_reubicar.csv` (bonus). `correr_plan_ejemplo.py` queda solo como ejemplo de uso.
