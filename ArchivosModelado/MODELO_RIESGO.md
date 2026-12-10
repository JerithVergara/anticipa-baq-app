# Modelo de clasificación de riesgo — Anticipa BAQ

## 1. Fórmula

Siguiendo la Ley 1523 de 2012 (riesgo = amenaza × exposición × vulnerabilidad) y la base que propone el reto:

```
Riesgo (0-100) = 100 × A × (0,5 · VF + 0,5 · VS) × E
```

Cada componente va de 0 a 1 y se calcula con tablas explícitas, así que cada punto del puntaje se puede rastrear hasta una variable. Las variables se agrupan **tal como las clasifica el README del sample**. Todos los parámetros están en `PARAMS` (`modelo_riesgo.py`).

## 2. Variables y ponderaciones

### Amenaza (A): qué tan probable e intenso es el fenómeno en el sitio

`A = 0,60 · nivel + 0,25 · cercanía + 0,15 · emergencias de la zona`

| Sub-variable | Campo | Valores | Justificación |
|---|---|---|---|
| Nivel de amenaza | `nivel_amenaza_final` (el mayor entre el campo y el polígono) | alta 1,0 · media 0,6 · baja 0,3 | Es la zonificación oficial y por eso pesa más |
| Cercanía (inundación) | `distancia_cauce_m` | 1 − distancia/200 m | El desbordamiento afecta primero a las viviendas más cercanas al cauce |
| Cercanía (deslizamiento) | `pendiente_terreno_pct` | 0 si es < 10 %, 1 si es ≥ 40 %, lineal entre ambos | La pendiente es el detonante principal de la remoción en masa |
| Cercanía (incendio) | `distancia_vegetacion_m` | 1 − distancia/150 m | El fuego alcanza primero las construcciones vecinas a la cobertura vegetal |
| Emergencias de la zona | `eventos_historicos.csv` por `id_zona` | eventos 2015-2026 / 15 (el máximo) | Una zona con emergencias frecuentes tiene una amenaza más activa |

### Vulnerabilidad física (VF): qué tan frágil es la construcción

`VF = 0,35 · material + 0,30 · estado + 0,10 · informal + 0,10 · falta de protección + 0,15 · eventos previos`

| Variable | Valores |
|---|---|
| `material_predominante` | Materiales recuperados 1,0 · Bahareque 0,85 · Madera 0,8 · Mixto 0,55 · Bloque/concreto 0,25 |
| `estado_estructural` | Malo 1,0 · Regular 0,55 · Bueno 0,15 |
| `tipo_ocupacion` | Informal 1 · Formal 0 (sin licencia ni control técnico) |
| Falta de protección: `tiene_alcantarillado`, `tiene_muro_contencion` | Inundación: sin alcantarillado = 1. Deslizamiento: 0,7 × sin muro + 0,3 × sin alcantarillado (el agua sin manejo satura la ladera). Incendio: no aplica, y su peso se reparte entre las demás variables |
| `eventos_previos` | eventos/4 (tope 1). Cada emergencia que el inmueble ya sufrió debilita la estructura (daño acumulado) |
| Construcción 2026 sin visita técnica válida | Estado mínimo "Regular" (principio de precaución: el estado no está verificado) |

### Vulnerabilidad social (VS): qué tan frágiles son las personas

`VS = 0,40 · SISBÉN + 0,40 · dependientes + 0,20 · tenencia`

| Variable | Valores |
|---|---|
| Peor `grupo_sisben` de los hogares del inmueble | A 1,0 · B 0,75 · C 0,4 · D 0,1 · Sin encuesta 0,6 |
| Dependientes = `menores_5` + `adultos_mayores` + 2 × `personas_discapacidad` | dependientes/3 (tope 1) |
| Peor `tenencia` de los hogares | Posesión sin título 1,0 · Arriendo 0,6 · Familiar/cedida 0,5 · Propia 0,2 |

Los dependientes pesan lo mismo que la pobreza porque son las personas que no pueden evacuar solas. La discapacidad cuenta doble.

### Exposición (E): cuántas personas hay en el inmueble

`E = 0,5 + 0,5 · min(num_personas / 9, 1)`. Un inmueble sin habitantes (los 23 comerciales) queda con E = 0,3. El 9 corresponde al percentil 90 del sample. El mínimo de 0,5 evita que una vivienda con pocas personas quede con riesgo cero.

## 3. Niveles

| Nivel | Puntaje | Caso de referencia que define el corte | Inmuebles | Personas |
|---|---|---|---|---|
| **Crítico** | ≥ 50 | Amenaza alta (A ≈ 0,85) + vulnerabilidad alta (0,75) + familia de 5 (E ≈ 0,78) | 93 | 783 |
| **Alto** | 35 – 49 | Amenaza alta + vulnerabilidad media (0,55) | 178 | 1.091 |
| **Medio** | 20 – 34 | Amenaza media (A ≈ 0,55) + vulnerabilidad media | 352 | 1.694 |
| **Bajo** | < 20 | El resto | 287 | 992 |

Los cortes salen de casos de referencia, no de percentiles. Así, si el plan baja la vulnerabilidad, los inmuebles bajan de nivel de verdad. Ningún inmueble en amenaza baja llega a Alto o Crítico.

**En riesgo crítico:** 159 menores de 5 años, 97 adultos mayores y 15 personas con discapacidad.

## 4. Explicación por inmueble

Para cada variable se recalcula el puntaje poniéndola en su mejor valor (por ejemplo, el material como bloque/concreto). La diferencia son los puntos que esa variable aporta. Se muestran las tres que más aportan y una frase en lenguaje sencillo:

> Posición 1 · 84/100 · nivel de amenaza (+38); número de personas (+23); personas dependientes (+19)
> "Riesgo crítico (84/100) porque está en zona de amenaza alta de inundación, viven 15 personas y viven 3 niños menores de 5 años, 1 adulto mayor."

## 5. Tratamiento de datos incompletos e inconsistentes

- 37 vacíos en material o estado: se imputaron con la moda del barrio en la limpieza y quedan marcados en `dato_imputado`.
- 39 construcciones de 2026 sin visita técnica válida: estado mínimo "Regular" y marca `requiere_visita`. Alimentan la medida "vigilar y controlar la ocupación". Una visita anterior al año de construcción no cuenta, porque evaluó el lote y no la casa (27 inmuebles tienen una visita así).
- 7 inmuebles cuyo `nivel_amenaza` no coincide con el polígono de su zona: se usa el mayor de los dos (principio de precaución) y quedan marcados en `revisar_nivel`.
- 19 inmuebles expuestos a dos amenazas, porque la ladera ZD-04 se traslapa con las zonas de inundación ZI-04 y ZI-05: se calcula el riesgo de cada amenaza y el inmueble toma el mayor. Para una amenaza de inundación secundaria, la distancia al cauce se mide sobre el cauce de esa zona, y las emergencias de la zona son las de esa zona.
- 148 hogares con jefe "60+" y `adultos_mayores = 0`: se conserva el campo. Se asume que el jefe tiene exactamente 60 años y que el campo cuenta mayores de 60 (pendiente de confirmar con la organización).
- EVT-0133 tiene fecha futura (13-dic-2026): se excluye del conteo de emergencias por zona y de la validación.
- `codigo_predial` se maneja siempre como texto (es la llave con catastro).

## 6. Validación

1. **Contra emergencias reales, por inmueble.** Se recalculó el modelo *sin ningún dato de eventos* (ni de la zona ni del inmueble) y se comparó con las emergencias que de verdad tuvo cada inmueble. La amenaza sola correlaciona 0,24 (Spearman, p < 10⁻¹²). En el 40 % de inmuebles con mayor puntaje hubo en promedio 1,9 emergencias, contra 1,4 en el 20 % con menor puntaje. Las variables físicas del sitio señalan los mismos lugares donde ocurrieron las emergencias.
2. **Espacial, con una fuente distinta.** Con el modelo sin datos de eventos, se contaron las emergencias reales de `eventos_historicos.csv` a menos de 200 m de cada inmueble: Crítico 2.7, Alto 1.84, Medio 1.53, Bajo 0.7 en promedio. Los críticos tienen **3.9 veces** más emergencias cerca que los de riesgo bajo (Spearman 0.356). Dos fuentes independientes coinciden.
3. **Por zona no es concluyente, y se explica por qué.** Las emergencias por zona de 2015-2020 casi no predicen las de 2021-2026 (Spearman 0,14). Con 14 zonas, el conteo por zona es ruidoso. Por eso las emergencias de la zona pesan solo 15 % de la amenaza.
4. **Sensibilidad.** Con 200 simulaciones moviendo todos los pesos ±20 % al azar, el orden de priorización casi no cambia (Spearman ≥ 0,99), el top 50 coincide en 94 % (mediana) y el conjunto de críticos coincide en 89 % (Jaccard). La priorización no depende de un peso puntual.

## 7. Simular medidas (para el plan)

`puntaje_total()` calcula todas las amenazas del inmueble y se queda con la mayor. Acepta `mult_por_zona = {"ZI-05": {"mult_A": 0.5}}` para que una obra en una zona reduzca solo esa amenaza. También acepta columnas multiplicadoras por inmueble: `mult_A` (mitigar: obra, muro, cortafuego), `mult_VF` (mejoramiento de vivienda), `mult_VS` (comunicar / acompañamiento) y `mult_E` (reubicar = 0). La meta de reducción se calcula recalculando el puntaje con esos multiplicadores y contando cuántos críticos bajan de nivel.

## 8. Archivos

| Archivo | Contenido | Quién lo ve |
|---|---|---|
| `resultados_riesgo.csv` | id_inmueble, puntaje, nivel, posición, componentes y explicación | Entregable del modelo |
| `inmuebles_riesgo.geojson` | Inmuebles con puntaje, explicación y conteos de personas (sin datos de hogares individuales) | Rol funcionario |
| `zonas_riesgo.json` / `.csv` | Agregados por zona | Vista pública |
| `indicadores.json` | Inmuebles y personas por nivel; poblaciones vulnerables en riesgo crítico | Panel de indicadores |
| `validacion.json` | Resultados de la sección 6 | Documentación |
