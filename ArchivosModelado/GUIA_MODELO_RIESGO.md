# Guía del modelo de riesgo — Anticipa BAQ

*Documento interno del equipo: qué hicimos, cómo funciona cada parte, por qué tomamos cada decisión y qué preguntas quedan abiertas para la mentoría.*

---

## 0. El modelo en un minuto

Para cada uno de los 910 inmuebles calculamos un **puntaje de riesgo de 0 a 100**, que luego se traduce en un **nivel** (Crítico, Alto, Medio, Bajo) y en una **posición** dentro de la lista de prioridades.

```
Riesgo = 100 × Amenaza × (0,5 × Vulnerabilidad física + 0,5 × Vulnerabilidad social) × Exposición
```

- **Amenaza (A):** qué tan peligroso es el sitio (zona alta o media, cercanía al cauce o a la vegetación, pendiente, emergencias de la zona).
- **Vulnerabilidad física (VF):** qué tan frágil es la construcción (material, estado, informalidad, alcantarillado o muro, golpes anteriores).
- **Vulnerabilidad social (VS):** qué tan frágiles son las personas (pobreza según SISBÉN, niños, adultos mayores, discapacidad, tenencia).
- **Exposición (E):** cuántas personas viven ahí.

Cada componente es un número entre 0 y 1 armado con tablas que se pueden leer y discutir. No hay "caja negra": de cada puntaje podemos decir exactamente qué variables lo subieron y cuántos puntos aportó cada una.

**Resultado actual:** 93 inmuebles críticos (783 personas), 178 altos, 352 medios y 287 bajos. En riesgo crítico hay 159 menores de 5 años, 97 adultos mayores y 15 personas con discapacidad.

---

## 1. De dónde sale el modelo

Tres fuentes nos marcaron la forma:

1. **La Ley 1523 de 2012** define el riesgo como la combinación de **amenaza**, **exposición** y **vulnerabilidad**. Nuestros cuatro componentes son exactamente esos tres conceptos, con la vulnerabilidad dividida en física y social.
2. **El reto** propone como base `Riesgo = Amenaza × (w1·VF + w2·VS) × Exposición` y exige que el modelo sea **explicable**. Usamos esa fórmula tal cual, con w1 = w2 = 0,5.
3. **El README del sample** dice qué variables van en cada componente. Decidimos seguir esa clasificación al pie de la letra (decisión 7), para no tener que justificar ante el jurado una clasificación distinta a la que ellos mismos propusieron.

---

## 2. El recorrido completo de los datos

Así viajan los datos desde los archivos hasta el puntaje. Cada paso está en el código con el mismo nombre.

```
inmuebles_limpio.csv ──► correcciones.py ──► inmuebles_corregido.csv
                                                     │
hogares_limpio.csv ───► agregar_hogares() ──────────┤  (peor SISBÉN y peor tenencia por inmueble)
eventos_limpio.csv ───► agregar_eventos_zona() ─────┤  (emergencias por zona)
                                                     ▼
                                          expandir_amenazas()   (una fila por cada amenaza del inmueble)
                                                     ▼
                                             componentes()      (sub-variables 0-1 → A, VF, VS, E)
                                                     ▼
                                               puntaje()        (fórmula → puntaje → nivel)
                                                     ▼
                                            puntaje_total()     (si hay 2 amenazas, se queda con la mayor)
                                                     ▼
                                              posicionar()      (orden de prioridad)
                                                     ▼
                                               explicar()       (puntos por variable + frase)
                                                     ▼
                              resultados_riesgo.csv · inmuebles_riesgo.geojson · zonas_riesgo.json · indicadores.json
```

Para regenerar todo:

```bash
python correcciones.py     # aplica las correcciones a la limpieza
python correr_modelo.py    # calcula el modelo y escribe salidas/
```

---

## 3. La fórmula y por qué tiene esta forma

### ¿Por qué multiplicar y no sumar?

Porque el riesgo **solo existe si hay amenaza y hay alguien expuesto**. Una casa de bahareque habitada por una familia muy pobre, pero lejos de cualquier amenaza, no está en riesgo de desastre, aunque sea vulnerable. Al multiplicar, si la amenaza es baja el puntaje queda bajo, aunque la vulnerabilidad sea máxima. Con una suma, una vulnerabilidad muy alta podría compensar la ausencia de amenaza, y eso no tiene sentido para planear la prevención.

### ¿Por qué la vulnerabilidad física y la social se suman entre sí?

Porque se compensan parcialmente. Una casa frágil con una familia con recursos está en riesgo; una casa sólida con una familia muy vulnerable también. Ninguna de las dos por sí sola debería anular el riesgo, así que se promedian (50 % cada una).

### ¿Por qué la exposición no arranca en cero?

La exposición va de 0,5 a 1. Si arrancara en 0, una vivienda con una sola persona tendría un riesgo casi nulo, y una persona sola (por ejemplo, un adulto mayor que vive solo) puede ser de las más vulnerables. El mínimo de 0,5 hace que el número de personas **suba** el riesgo, pero sin borrar a los hogares pequeños.

### Una consecuencia importante: los puntajes se comprimen hacia abajo

Al multiplicar tres números menores que 1, el resultado tiende a ser bajo. Por ejemplo: 0,7 × 0,6 × 0,75 × 100 = 31,5, aunque cada componente parece "medio-alto". Por eso **los cortes de nivel no pueden ser 75 / 50 / 25**: con esos cortes casi nada saldría crítico. En la sección 8 explicamos cómo definimos los cortes.

---

## 4. Amenaza (A)

```
A = 0,60 × nivel + 0,25 × cercanía + 0,15 × emergencias de la zona
```

Mide **qué tan peligroso es el sitio donde está el inmueble**, sin importar quién vive ahí ni cómo está construida la casa.

### 4.1 Nivel de amenaza (60 %)

| Campo | `nivel_amenaza_final` |
|---|---|
| Valores | alta = 1,0 · media = 0,6 · baja = 0,3 |
| Por qué pesa más | Es la zonificación oficial del sample, la información "institucional" de la amenaza |

**Comentario:** usamos `nivel_amenaza_final`, que es el **mayor** entre lo que dice el campo `nivel_amenaza` y el polígono del mapa donde cae el punto (corrección 2). En 7 inmuebles el campo y el mapa no coinciden. Ante la duda, aplicamos el principio de precaución: un error de subestimar el riesgo cuesta más que uno de sobreestimarlo. Esos 7 quedan marcados en `revisar_nivel`.

**Por qué baja = 0,3 y no 0:** los inmuebles en amenaza baja están dentro del área de estudio del reto, así que el peligro no es nulo, solo menor.

### 4.2 Cercanía a la amenaza (25 %)

Depende del tipo de amenaza del inmueble:

| Amenaza | Campo | Cálculo | Ejemplos |
|---|---|---|---|
| Inundación | `distancia_cauce_m` | 1 − distancia / 200 m (mínimo 0) | Al borde del cauce = 1 · a 100 m = 0,5 · a 200 m o más = 0 |
| Deslizamiento | `pendiente_terreno_pct` | (pendiente − 10) / 30, entre 0 y 1 | < 10 % = 0 · 25 % = 0,5 · 40 % o más = 1 |
| Incendio | `distancia_vegetacion_m` | 1 − distancia / 150 m (mínimo 0) | Colindante = 1 · a 75 m = 0,5 · a 150 m o más = 0 |

**De dónde salen los números:**
- **200 m para inundación:** en el sample, los inmuebles en amenaza alta están a menos de 90 m del cauce, los de media entre 91 y 220 m, y los de baja a más de 220 m. A partir de 200 m la cercanía deja de sumar.
- **10 % a 40 % para deslizamiento:** por debajo del 10 % el terreno es casi plano; por encima del 40 % la ladera es muy empinada. En las zonas de deslizamiento del sample la pendiente va de 4 % a 55 %, con mediana de 27 %.
- **150 m para incendio:** el fuego se propaga primero a lo más cercano. En las zonas de incendio la distancia va de 0 a 241 m, con mediana de 122 m.

**Comentario:** la cercanía distingue entre dos casas de la misma zona y el mismo nivel. Sin ella, todas las casas de un polígono "alta" tendrían la misma amenaza.

### 4.3 Emergencias de la zona (15 %)

| Campo | Conteo de `eventos_historicos.csv` por `id_zona` (2015-2026) |
|---|---|
| Cálculo | eventos de la zona / 15 (el máximo, que es ZI-05) |
| Valores por zona | ZI-05: 15 · ZF-01: 14 · ZD-04: 12 · ZI-01, ZI-04, ZD-02, ZD-03: 11 · ZD-01, ZD-05: 10 · ZI-02, ZI-07: 9 · ZI-06: 7 · ZI-03: 5 · ZF-02: 4 |

**Comentarios:**
- El README pone "eventos de la zona" dentro de la amenaza: una zona donde pasan emergencias seguido tiene una amenaza más activa.
- Excluimos **EVT-0133**, que tiene fecha del 13 de diciembre de 2026 (futura). Se controla con `fecha_corte` en `PARAMS`.
- Pesa poco (15 %) porque el dato por zona es ruidoso: las emergencias de 2015-2020 casi no predicen las de 2021-2026 (ver sección 13).
- Es la misma cifra para todos los inmuebles de una zona, así que no distingue entre casas, solo entre zonas.

---

## 5. Vulnerabilidad física (VF)

```
VF = 0,35 × material + 0,30 × estado + 0,10 × informalidad + 0,10 × falta de protección + 0,15 × eventos previos
```

Mide **qué tan frágil es la construcción** frente a la amenaza.

### 5.1 Material (35 %)

| `material_predominante` | Valor | Razonamiento |
|---|---|---|
| Materiales recuperados | 1,0 | Sin ninguna resistencia estructural |
| Bahareque | 0,85 | Tierra y caña: se debilita con el agua |
| Madera | 0,80 | Liviana, arrastrable, combustible |
| Mixto | 0,55 | Punto medio |
| Bloque/concreto | 0,25 | El más resistente del sample, pero no invulnerable |

### 5.2 Estado estructural (30 %)

| `estado_estructural` | Valor |
|---|---|
| Malo | 1,0 |
| Regular | 0,55 |
| Bueno | 0,15 |

**Comentario sobre construcciones nuevas:** a las **39 construcciones de 2026 sin visita técnica válida** se les pone un estado mínimo de "Regular" (0,55). La razón es que su estado nunca fue verificado: el dato del sample es una estimación, no una inspección. Una visita anterior al año de construcción no cuenta como válida, porque evaluó el lote y no la casa actual (corrección 4). Estos inmuebles quedan marcados en `requiere_visita` y alimentan la medida "vigilar y controlar la ocupación" del plan.

**Comentario sobre imputados:** los 15 vacíos en material y los 22 en estado se rellenaron en la limpieza con la moda del barrio y quedan marcados en `dato_imputado`.

### 5.3 Ocupación informal (10 %)

| `tipo_ocupacion` | Valor |
|---|---|
| Informal | 1 |
| Formal | 0 |

Una construcción informal no tuvo licencia ni control técnico, así que es más probable que no cumpla normas de construcción.

**Comentario:** las 41 construcciones de 2026 son todas informales.

### 5.4 Falta de protección (10 %)

| Amenaza | Cálculo |
|---|---|
| Inundación | Sin alcantarillado = 1 · con alcantarillado = 0 |
| Deslizamiento | 0,7 × sin muro de contención + 0,3 × sin alcantarillado |
| Incendio | **No aplica.** Su 10 % se reparte entre las otras cuatro variables |

**Razonamiento:**
- Sin alcantarillado, el agua de una inundación no tiene por dónde salir y permanece más tiempo.
- En ladera, el muro de contención es la protección directa. El alcantarillado también cuenta, porque el agua sin manejo se infiltra y satura el terreno.
- En incendio, ni el muro ni el alcantarillado protegen, por eso no se evalúa. Cuando una variable "no aplica", el código reparte su peso entre las demás en lugar de contarla como cero (función `_prom`).

### 5.5 Eventos previos del inmueble (15 %)

| Campo | `eventos_previos` |
|---|---|
| Cálculo | eventos / 4 (tope 1): 0 eventos = 0 · 2 eventos = 0,5 · 4 o más = 1 |

**Razonamiento:** cada emergencia que el inmueble ya sufrió debilita la estructura (daño acumulado). El README pone esta variable en la vulnerabilidad física, no en la amenaza.

**Comentario:** 30 de las 41 construcciones de 2026 tienen eventos previos con fechas anteriores a su construcción. Eso significa que el dato se refiere al **sitio**, no a la casa actual. Es una inconsistencia menor que conviene mencionar si preguntan.

---

## 6. Vulnerabilidad social (VS)

```
VS = 0,40 × SISBÉN + 0,40 × dependientes + 0,20 × tenencia
```

Mide **qué tan frágiles son las personas** para resistir, evacuar y recuperarse.

### Cómo se pasan los hogares a nivel de inmueble

Hay 1.220 hogares en 887 inmuebles (algunos inmuebles tienen 2 o 3 hogares). Para cada inmueble tomamos el **peor caso** entre sus hogares: el grupo SISBÉN más pobre y la tenencia más precaria. La lógica es que si en una casa vive un hogar en pobreza extrema, ese hogar es el que hay que proteger, aunque el otro hogar tenga más recursos.

Los conteos de personas (menores de 5, adultos mayores, discapacidad, total de personas) vienen ya sumados en `inmuebles.csv` y coinciden con `hogares.csv` (lo verificamos).

### 6.1 Grupo SISBÉN (40 %)

| `grupo_sisben` (el peor del inmueble) | Valor |
|---|---|
| A (pobreza extrema) | 1,0 |
| B (pobreza moderada) | 0,75 |
| Sin encuesta | 0,6 |
| C (vulnerable) | 0,4 |
| D (no pobre ni vulnerable) | 0,1 |

**Comentario sobre "Sin encuesta":** le pusimos 0,6 (entre B y C) porque no saber la situación de un hogar no significa que esté bien. Que no tenga encuesta puede indicar justamente que está por fuera del sistema.

**Inmuebles sin hogares (los 23 comerciales):** se usa el estrato como respaldo: estrato 1 = 0,85 · estrato 2 = 0,475 · estrato 3 = 0,1.

### 6.2 Personas dependientes (40 %)

```
dependientes = menores de 5 + adultos mayores + 2 × personas con discapacidad
valor = dependientes / 3   (tope 1)
```

| Ejemplo | Dependientes | Valor |
|---|---|---|
| Sin menores, mayores ni discapacidad | 0 | 0 |
| 1 niño menor de 5 | 1 | 0,33 |
| 1 persona con discapacidad | 2 | 0,67 |
| 2 niños + 1 adulto mayor | 3 | 1,0 |

**Razonamiento:**
- Son las personas que **no pueden evacuar solas** y que el reto pide considerar explícitamente (criterio de Impacto, 25 %).
- Pesan lo mismo que la pobreza (40 %) porque en una emergencia la dependencia es tan determinante como los recursos.
- La discapacidad **cuenta doble** porque suele implicar movilidad reducida y necesidad de apoyo específico para evacuar.

**Comentario (decisión 6):** 148 hogares tienen jefe de hogar en el rango "60+" pero `adultos_mayores = 0`. Decidimos **no cambiar el campo**: asumimos que el jefe tiene exactamente 60 años y que el campo cuenta "mayores de 60". Está pendiente confirmarlo con la organización. Si cambiara, VS subiría en esos hogares.

**Comentario técnico:** en 8 hogares la suma de menores + mayores + discapacidad es mayor que el total de personas. No es un error: una misma persona puede ser menor de 5 años y tener discapacidad. Puede contarse dos veces, y eso es intencional.

### 6.3 Tenencia (20 %)

| `tenencia` (la peor del inmueble) | Valor | Razonamiento |
|---|---|---|
| Posesión sin título | 1,0 | No puede acceder a subsidios de mejoramiento ni a reubicación formal con facilidad |
| Arriendo | 0,6 | No decide sobre la vivienda y puede perderla |
| Familiar/cedida | 0,5 | Situación intermedia |
| Propia | 0,2 | Mayor capacidad de invertir y recuperarse |

Para inmuebles sin hogares: informal = 1, formal = 0,2.

---

## 7. Exposición (E)

```
E = 0,5 + 0,5 × min(num_personas / 9, 1)
```

| Personas | E |
|---|---|
| 0 (inmueble comercial sin habitantes) | 0,3 (solo hay bienes expuestos) |
| 1 | 0,56 |
| 4 (hogar típico) | 0,72 |
| 5 | 0,78 |
| 9 o más | 1,0 |

**Razonamiento:**
- Más personas = más vidas en riesgo = mayor prioridad.
- El 9 es el percentil 90 del sample: solo el 10 % de los inmuebles tiene más personas. A partir de ahí no seguimos subiendo, para que una casa con 19 personas no aplaste a todas las demás.
- Los 23 inmuebles comerciales no tienen habitantes, pero hay bienes y personas de paso, así que les dejamos 0,3 y no 0.

---

## 8. Niveles de riesgo

| Nivel | Puntaje | Caso que define el corte | Inmuebles | Personas |
|---|---|---|---|---|
| **Crítico** | 50 o más | Amenaza alta (0,85) × vulnerabilidad alta (0,75) × familia de 5 (0,78) ≈ 50 | 93 | 783 |
| **Alto** | 35 a 49 | Amenaza alta (0,85) × vulnerabilidad media (0,55) × familia de 5 ≈ 36 | 178 | 1.091 |
| **Medio** | 20 a 34 | Amenaza media (0,55) × vulnerabilidad media (0,55) × hogar típico (0,72) ≈ 22 | 352 | 1.694 |
| **Bajo** | menos de 20 | El resto | 287 | 992 |

### Por qué los cortes salen de "casos de referencia" y no de porcentajes

Había dos formas de fijar los cortes:

1. **Por porcentajes:** por ejemplo, "el 10 % más alto es crítico". El problema es que siempre habría un 10 % crítico, sin importar cuánto riesgo real haya. Y si el plan de prevención baja el riesgo de todos, el 10 % "más alto" seguiría siendo crítico, así que la meta de reducción nunca se vería.
2. **Por casos de referencia (lo que hicimos):** definimos qué combinación de condiciones consideramos crítica y calculamos qué puntaje da. Así los cortes tienen un significado fijo y, si una medida baja la vulnerabilidad o la amenaza, el inmueble **baja de nivel de verdad**.

**Comprobación de sentido común:** ningún inmueble en amenaza baja llega a Alto o Crítico.

**Distribución por amenaza:** inundación tiene 63 críticos, deslizamiento 29 e incendio 1. Incendio tiene pocos porque solo 16 inmuebles están en amenaza alta de incendio.

---

## 9. Posición en la priorización

La posición ordena los 910 inmuebles de 1 (el más urgente) a 910. El criterio es:

1. **Puntaje**, de mayor a menor.
2. Si hay empate, **más personas vulnerables** (menores + mayores + discapacidad).
3. Si sigue el empate, **más personas en total**.

El desempate por personas vulnerables refuerza el criterio de Impacto del jurado.

---

## 10. Inmuebles con dos amenazas

La ladera **ZD-04** se traslapa con las zonas de inundación **ZI-04** y **ZI-05**. Hay **19 inmuebles** que están dentro de dos zonas de distinto tipo (corrección 3).

**Cómo lo tratamos:**
1. `expandir_amenazas()` crea una segunda fila para cada uno de esos inmuebles, con el tipo, el nivel y la zona de la segunda amenaza.
   - Si la segunda amenaza es inundación, la distancia al cauce se mide sobre el cauce de **esa** zona (con el mapa).
   - Las emergencias de la zona son las de **esa** zona.
   - El muro de contención se toma como inexistente, porque los inmuebles de zonas de inundación no tienen ese dato.
2. Se calcula el riesgo de cada fila.
3. `puntaje_total()` se queda con el **mayor** y guarda el otro en `puntaje_otra_amenaza`.

En **8** de los 19 inmuebles la segunda amenaza resulta mayor que la de su propia zona. El caso más fuerte es INM-00738: con solo su zona (ZD-04, amenaza baja de deslizamiento) tendría 24 puntos (Medio); con la inundación de ZI-05, en amenaza alta, llega a 59 (Crítico).

**Por qué importa para el plan:** una obra de canalización en ZI-05 reduce la inundación, pero no el deslizamiento de ZD-04. Por eso `puntaje_total()` acepta `mult_por_zona`, que aplica una medida solo a la amenaza de esa zona.

---

## 11. Ejemplo completo: INM-00329

Barrio Villa Paraíso, zona **ZI-05** (inundación), 3 hogares, 13 personas. Está en la posición **8** de la priorización.

### Datos del inmueble

| Componente | Dato | Valor 0-1 |
|---|---|---|
| **Amenaza** | Nivel alta | 1,0 |
| | A 32 m del cauce → 1 − 32/200 | 0,84 |
| | ZI-05 tuvo 15 emergencias → 15/15 | 1,0 |
| **Vuln. física** | Material mixto | 0,55 |
| | Estado malo | 1,0 |
| | Ocupación informal | 1,0 |
| | Tiene alcantarillado | 0 |
| | 2 eventos previos → 2/4 | 0,5 |
| **Vuln. social** | Peor SISBÉN: B | 0,75 |
| | 3 adultos mayores → 3/3 | 1,0 |
| | Posesión sin título | 1,0 |
| **Exposición** | 13 personas (más de 9) | 1,0 |

### Cálculo paso a paso

```
A  = 0,60 × 1,0  + 0,25 × 0,84 + 0,15 × 1,0                        = 0,96
VF = 0,35 × 0,55 + 0,30 × 1,0  + 0,10 × 1,0 + 0,10 × 0 + 0,15 × 0,5 = 0,6675
VS = 0,40 × 0,75 + 0,40 × 1,0  + 0,20 × 1,0                        = 0,90
E  = 1,0

Riesgo = 100 × 0,96 × (0,5 × 0,6675 + 0,5 × 0,90) × 1,0
       = 100 × 0,96 × 0,78375
       = 75,2   →   Crítico
```

### Lo que ve el funcionario

> **Variables clave:** nivel de amenaza (+33); número de personas (+21); personas dependientes (+19)
>
> "Riesgo crítico (75/100) porque está en zona de amenaza alta de inundación, viven 13 personas y viven 3 adultos mayores."

### Qué pasaría con cada medida

| Medida | Cómo se simula | Puntaje | Nivel |
|---|---|---|---|
| Ninguna | — | 75,2 | Crítico |
| Mejoramiento de vivienda (VF a la mitad) | `mult_VF = 0,5` | 59,2 | Crítico |
| Obra de control de inundaciones en ZI-05 (A a la mitad) | `mult_por_zona={"ZI-05": {"mult_A": 0.5}}` | 37,6 | Alto |
| Reubicación | `mult_E = 0` | 0 | — |

**Lectura:** en esta casa, mejorar la vivienda no basta para que salga de crítico, porque el peso está en la amenaza y en la cantidad de personas vulnerables. La obra en la zona sí la baja de nivel y, además, beneficia a todos los inmuebles de ZI-05. Este es el tipo de razonamiento que debe salir del plan de D.

*Los multiplicadores (0,5, etc.) son supuestos que D va a definir y justificar en el plan; aquí solo ilustran cómo se usa la función.*

---

## 12. Cómo se explica cada puntaje

### El método: "¿cuánto bajaría si esta variable estuviera en su mejor valor?"

Para cada inmueble y cada variable, recalculamos el puntaje cambiando **solo esa variable** a su mejor valor, y medimos la diferencia:

| Variable | "Mejor valor" que se prueba |
|---|---|
| Nivel de amenaza | baja (0,3) |
| Cercanía a la amenaza | lejos (0) |
| Emergencias en la zona | ninguna (0) |
| Material | bloque/concreto (0,25) |
| Estado estructural | bueno (0,15) |
| Ocupación informal | formal (0) |
| Falta de protección | protegida (0) |
| Eventos previos | ninguno (0) |
| Grupo SISBÉN | D (0,1) |
| Personas dependientes | ninguna (0) |
| Tenencia | propia (0,2) |
| Número de personas | hogar típico de 4 personas (0,72) |

La diferencia son los **puntos que aporta** esa variable. Mostramos las tres que más aportan y armamos una frase en lenguaje sencillo con los datos reales del inmueble.

**Por qué "número de personas" se compara con un hogar típico y no con una persona:** si lo comparáramos con una sola persona, en casi todas las casas aparecería como la variable principal, y eso no ayuda a entender el riesgo. Solo nos interesa resaltarla cuando viven **más** personas de lo normal.

### Ojo: los aportes no suman el puntaje total

En INM-00329 los aportes suman más de 75. Esto pasa porque la fórmula multiplica: cada aporte mide cuánto bajaría el puntaje **si solo esa variable cambiara**, con todas las demás en su valor actual. Como las variables se potencian entre sí, los efectos individuales se traslapan. Es la forma correcta de leerlo: "si mejoráramos solo esto, el puntaje bajaría X puntos".

### Qué variables mueven más el puntaje en promedio

| Variable | Aporte promedio (puntos) |
|---|---|
| Nivel de amenaza | 10,8 |
| Grupo SISBÉN | 6,8 |
| Cercanía a la amenaza | 5,9 |
| Personas dependientes | 5,2 |
| Emergencias en la zona | 4,5 |
| Estado estructural | 3,4 |
| Número de personas | 3,2 |
| Tenencia | 2,3 |
| Material | 2,2 |
| Eventos previos | 1,6 |
| Ocupación informal | 1,1 |
| Falta de protección | 0,9 |

**Lectura:** la amenaza manda, y es lo esperado. Lo social pesa más que lo físico, porque el sample tiene mucha población en SISBÉN A y B (858 de 1.220 hogares) y muchos niños.

---

## 13. Validación: ¿cómo sabemos que el modelo tiene sentido?

Sin datos de "riesgo real" no se puede validar de forma perfecta, pero hicimos tres pruebas.

### 13.1 ¿El modelo señala los lugares donde de verdad hubo emergencias?

**Qué hicimos:** recalculamos el modelo **sin ningún dato de eventos** (ni de la zona ni del inmueble) y lo comparamos con las emergencias que cada inmueble tuvo de verdad (`eventos_previos`). Si el modelo, sin "ver" los eventos, pone más alto a las casas que sí sufrieron emergencias, las demás variables están capturando algo real.

**Resultado:**
- La **amenaza** sola tiene una correlación de Spearman de 0,24 con los eventos reales (p < 10⁻¹²).
- Por quintiles de puntaje (de menor a mayor riesgo), el promedio de emergencias reales es 1,38 · 1,48 · 1,49 · 1,86 · 1,96.

**Cómo leerlo:** la correlación es moderada, no fuerte, y eso es normal: las emergencias tienen mucho de azar. Lo importante es que la dirección es la correcta y el resultado es muy significativo. Las casas que el modelo pone más arriba sí tuvieron más emergencias.

**Lo que no prueba:** que los pesos exactos sean los óptimos. Solo prueba que las variables van en la dirección correcta.

### 13.2 ¿Se puede validar por zona?

**Qué hicimos:** comparamos las emergencias de cada zona en 2015-2020 con las de 2021-2026.

**Resultado:** correlación de 0,14. Las zonas con muchas emergencias en el primer período no son necesariamente las que más tuvieron en el segundo.

**Cómo leerlo:** con 14 zonas y pocos eventos por zona, el conteo es demasiado ruidoso para validar. Por eso no validamos por zona, y por eso las emergencias de la zona pesan solo 15 % de la amenaza.

### 13.3 ¿El resultado depende demasiado de los pesos que elegimos?

**Qué hicimos:** corrimos el modelo 200 veces moviendo **todos los pesos** al azar entre −20 % y +20 %, y medimos cuánto cambiaba el resultado.

**Resultado:**

| Medida | Mediana | Peor 5 % |
|---|---|---|
| Correlación del orden de priorización con el original | 0,997 | 0,993 |
| Coincidencia del top 50 | 94 % | 88 % |
| Coincidencia del grupo de críticos (Jaccard) | 89 % | 82 % |

**Cómo leerlo:** aunque alguien discuta un peso puntual ("¿por qué el material pesa 35 % y no 30 %?"), la lista de prioridades prácticamente no cambia. Es el mejor argumento para responder preguntas sobre los pesos: **el resultado es robusto a esas decisiones**.

---

## 14. Decisiones que tomamos y por qué

| # | Decisión | Alternativa descartada | Por qué |
|---|---|---|---|
| 1 | Multiplicar amenaza × vulnerabilidad × exposición | Sumar todo | Sin amenaza no hay riesgo; así lo pide la Ley 1523 y el reto |
| 2 | Pesos 50/50 entre VF y VS | Darle más peso a una | No hay evidencia para preferir una; es lo más neutral |
| 3 | Cortes por casos de referencia (50/35/20) | Percentiles o 75/50/25 | Los percentiles impiden medir la reducción; 75/50/25 da casi cero críticos |
| 4 | Peor SISBÉN y peor tenencia del inmueble | Promedio de los hogares | Hay que proteger al hogar más vulnerable |
| 5 | Discapacidad cuenta doble | Contarla igual | Implica movilidad reducida para evacuar |
| 6 | Exposición mínima de 0,5 | Empezar en 0 | Una persona sola también importa |
| 7 | Nivel = el mayor entre campo y polígono (7 casos) | Usar solo el campo | Principio de precaución |
| 8 | Calcular las dos amenazas cuando las zonas se traslapan (19 casos) | Solo la de su zona | Un inmueble en dos zonas enfrenta dos peligros |
| 9 | Visita anterior a la construcción no cuenta (39 requieren visita) | Contar cualquier visita | La visita evaluó el lote, no la casa |
| 10 | Construcción sin visita válida → estado mínimo "Regular" | Usar el dato tal cual | El estado no está verificado |
| 11 | Jefe "60+" no cambia `adultos_mayores` (148 hogares) | Contarlo como adulto mayor | Puede tener exactamente 60. **Pendiente confirmar** |
| 12 | Variables agrupadas según el README | Nuestra clasificación anterior | Es la que conoce el jurado |
| 13 | Excluir EVT-0133 (fecha futura) | Incluirlo | Es una emergencia que aún no ha ocurrido |
| 14 | "Sin encuesta" SISBÉN = 0,6 | Tratarlo como D o como vacío | No saber no significa que esté bien |

---

## 15. Limitaciones (para decirlas antes de que las pregunten)

1. **Los pesos son criterio experto, no aprendidos de los datos.** No hay una variable de "riesgo real" con la cual entrenar un modelo. La prueba de sensibilidad muestra que esto no cambia mucho el resultado, pero los pesos deben validarse con expertos (por eso la mentoría).
2. **Los datos son sintéticos.** Algunas relaciones del sample pueden no reflejar la realidad (por ejemplo, la poca estabilidad de las emergencias por zona).
3. **La amenaza viene dada.** No modelamos la hidrología ni la geotecnia; usamos la zonificación del sample y la refinamos con distancia, pendiente y emergencias.
4. **No usamos todas las variables.** Quedaron fuera `num_pisos`, `anio_construccion_aprox` (antigüedad), `area_construida_m2`, `uso`, `jefe_hogar_sexo` y `avaluo_catastral_cop`. Algunas podrían sumar (ver preguntas para el mentor).
5. **Los inmuebles de 2026 tienen eventos previos anteriores a su construcción.** El dato se refiere al sitio y no a la casa, así que en esos 30 casos "eventos previos" mide algo distinto que en el resto.
6. **Las emergencias de la zona son iguales para toda la zona.** Si una zona es grande, ese factor no distingue entre sus partes.

---

## 16. Preguntas para el mentor

**Sobre los pesos y la estructura**
1. ¿Le parece razonable que los dependientes pesen lo mismo que la pobreza (40 % cada uno) en la vulnerabilidad social?
2. ¿Está bien que la discapacidad cuente doble?
3. ¿El 50/50 entre vulnerabilidad física y social es adecuado, o en la práctica una pesa más?
4. ¿Tiene sentido el mínimo de 0,5 en la exposición?

**Sobre los niveles**
5. ¿93 críticos (10 % de los inmuebles, 783 personas) le parece un número creíble para un territorio así?
6. ¿Los casos de referencia que usamos para los cortes corresponden a lo que una oficina de gestión del riesgo llamaría "crítico"?

**Sobre los datos**
7. Cuando el campo `nivel_amenaza` y el polígono no coinciden, ¿es correcto quedarse con el mayor?
8. ¿Cómo interpreta un jefe de hogar "60+" con `adultos_mayores = 0`? ¿Lo contaría como adulto mayor? (decisión 11)
9. Las construcciones de 2026 tienen eventos previos anteriores a su construcción. ¿Lo trataría como historial del sitio?

**Sobre variables que no usamos**
10. ¿Vale la pena agregar `num_pisos` en inundación (una casa de un piso no tiene a dónde subir)?
11. ¿La antigüedad de la construcción aporta algo que no capture ya el estado estructural?
12. ¿La jefatura femenina del hogar se usa como factor de vulnerabilidad en la práctica?

**Pensando en el plan y en el bonus**
13. Para laderas, ¿la alerta temprana debería usar lluvia acumulada en 24-72 horas y no lluvia por hora? En el sample, los deslizamientos de septiembre ocurrieron en días sin lluvia horaria sobre el umbral.
14. ¿Qué reducción esperaría de cada medida (mitigar, mejorar, comunicar) para simular la meta de reducción?

---

## 17. Preguntas frecuentes del equipo

**¿Por qué una casa en amenaza alta puede quedar en nivel Bajo?**
Porque la amenaza es solo una parte. Si la casa es sólida, está en buen estado, la familia es pequeña y tiene recursos, el puntaje baja. Hay 25 inmuebles así. Es justamente lo que el README advierte: "`nivel_amenaza` no es el riesgo".

**¿Por qué no hay casi críticos de incendio?**
Porque solo 16 inmuebles están en amenaza alta de incendio, y las zonas de incendio tienen menos inmuebles. Es coherente con los datos, no un error.

**Si el mentor pide cambiar un peso, ¿cuánto trabajo es?**
Minutos. Todos los pesos y valores están en `PARAMS`, al principio de `modelo_riesgo.py`. Se cambia el número, se corre `python correr_modelo.py` y todas las salidas se regeneran.

**¿Qué archivo debe usar cada uno?**

| Persona | Archivo | Contenido |
|---|---|---|
| B (mapa) | `inmuebles_riesgo.geojson` | Inmuebles con puntaje, nivel, explicación y aportes (vista funcionario) |
| C (interfaz) | `zonas_riesgo.json`, `indicadores.json`, `resultados_riesgo.csv` | Vista pública por zona, panel de indicadores, lista priorizada con filtros |
| D (plan) | `modelo_riesgo.puntaje_total()` | Simular medidas y calcular la meta de reducción |
| Entregable 2 | `MODELO_RIESGO.md` + `resultados_riesgo.csv` | Documentación oficial y archivo de resultados |

**¿Hay datos personales en las salidas?**
No. Las salidas no tienen teléfonos, ni el SISBÉN de cada hogar, ni datos por hogar. El GeoJSON de funcionario tiene conteos por inmueble (cuántos niños, cuántos mayores), y la vista pública (`zonas_riesgo.json`) solo tiene agregados por zona. Esto apunta al criterio de privacidad (Ley 1581).

**¿Qué pasa si llegan datos nuevos?**
Si tienen el mismo formato, se corren los dos scripts y listo. El modelo no "aprende" de los datos, así que no hay que reentrenarlo.

---

## 18. Glosario

| Término | Significado |
|---|---|
| **Amenaza** | Probabilidad e intensidad de un fenómeno peligroso en un lugar |
| **Vulnerabilidad** | Qué tan susceptible es algo o alguien a sufrir daño |
| **Exposición** | Personas y bienes presentes en el lugar de la amenaza |
| **Sub-variable** | Cada ingrediente de un componente, llevado a escala 0-1 |
| **Contrafactual** | "¿Qué pasaría si…?": recalcular cambiando una sola cosa |
| **Spearman** | Correlación entre órdenes (rankings). 1 = mismo orden; 0 = sin relación |
| **Jaccard** | Qué tanto se parecen dos grupos: elementos en común / elementos totales |
| **Quintil** | Cada quinta parte de los datos ordenados (20 % cada una) |
| **Principio de precaución** | Ante la duda, suponer el escenario de más riesgo |
| **Imputar** | Rellenar un dato vacío con un valor estimado |
