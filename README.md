# Anticipa BAQ — Centro de Control Territorial para la prevención del riesgo

**Tether Caribe Hack 2026 · Reto "Barranquilla Previene / Territorio Previene" · Track QVAC**

Anticipa BAQ responde en minutos las dos preguntas del reto:

- **¿Qué zonas atiendo primero, con qué medida y por qué?** → plan de prevención por zona con reglas explícitas (R1–R5) y orden de intervención.
- **¿Cuántos inmuebles críticos bajarían de nivel si se ejecuta el plan?** → **93 de 93** inmuebles críticos bajan de nivel; **783 personas** salen del riesgo crítico (159 menores de 5 años, 97 adultos mayores, 15 personas con discapacidad).

> Todos los datos son el **sample sintético** entregado por el reto. Las notificaciones son **simuladas** con números de prueba.

---

## Qué incluye

| Requisito del reto | Dónde está |
|---|---|
| Limpieza de datos (duplicados, coordenadas invertidas, vacíos, barrios inconsistentes, construcciones 2026) | `notebooks/01_limpieza_datos.ipynb`, `modelo/correcciones.py` |
| Modelo explicable 0–100 y nivel (Crítico/Alto/Medio/Bajo) | `modelo/modelo_riesgo.py`, `modelo/MODELO_RIESGO.md` |
| **Archivo de resultados** (id_inmueble, puntaje, nivel, posición) | `modelo/salidas/resultados_riesgo.csv` |
| Plan de prevención por zona + meta de reducción | `modelo/salidas/plan_por_zona.csv`, `modelo/salidas/meta_reduccion.json`, `modelo/SIMULADOR_PLAN.md` |
| Mapa interactivo 3D, lista priorizada, explicación por inmueble, indicadores | `anticipa-baq/` (React) + `anticipa-baq/public/mapa-web/` (MapLibre) |
| Privacidad: dos roles con accesos distintos | Pantalla de inicio: **ciudadano** (sin cuenta, solo datos por barrio) y **funcionario** (usuario y clave) |
| Bonus: alertas por lluvia, notificaciones, ficha para la familia, costeo, mitigar vs reubicar | Motor `modelo/alertas_lluvia.py`, pestaña *Notificaciones*, asistente IA (ficha PDF), `mitigar_vs_reubicar.csv` |

**Fórmula del riesgo:** `Riesgo = 100 × A × (0,5·VF + 0,5·VS) × E` (amenaza × vulnerabilidad física y social × exposición).
Validación: los inmuebles críticos tienen **3,9×** más eventos reales a menos de 200 m; sensibilidad de pesos con Spearman ≥ 0,99.

---

## IA con QVAC (track Tether)

Toda la inteligencia artificial corre con **QVAC**; no se usa ninguna API de IA en la nube.

| Función | Motor QVAC | Dónde corre |
|---|---|---|
| Asistente ciudadano (chat, respuestas, ficha de riesgo con herramientas) | **Qwen** en el servidor QVAC Fabric del evento | Vía `qvac/puente.js` (el token nunca llega al navegador) |
| Micrófono (voz a texto) | **Whisper** de `@qvac/sdk` | En el equipo que corre el puente |

La IA **no calcula cifras**: usa herramientas (`buscar_vivienda`, `consultar_vivienda`, `generar_ficha`, `consultar_barrio`, `generar_ficha_barrio`) que leen los resultados del modelo; Qwen solo decide qué preguntar y redacta.
En **consulta pública** la IA solo tiene herramientas de datos agregados por barrio: no puede leer datos de una vivienda.
La lectura en voz alta usa el sintetizador de voz local del sistema operativo.

### Arquitectura (ruta de datos e inferencia)

```
Navegador (React + mapa MapLibre)
   │  /data/*.json  (resultados del modelo, sin datos personales en vistas públicas)
   │
   └──► qvac/puente.js  (Node, un solo servicio)
          ├─ /v1/chat/completions ──► Servidor QVAC Fabric (Qwen)  [token en .env / variable secreta]
          ├─ /transcribir         ──► @qvac/sdk Whisper (local)
          ├─ /login, /sesion      ──► SQLite (anticipa.db) · claves con hash scrypt
          ├─ /suscribir           ──► SQLite · celular enmascarado + hash, autorización Ley 1581
          └─ /alertas/enviar, /notificaciones ──► bandeja de WhatsApp/SMS simulados
```

---

## Cómo correrlo en local (demo)

Requisitos: **Node.js 22.21 o más reciente**.

1. Cree `qvac/.env` copiando `qvac/.env.ejemplo` y ponga el token que entrega la organización (`QVAC_TOKEN=...`).
2. **Ventana 1 – puente (IA + cuentas):**
   ```
   cd qvac
   npm install
   npm run puente
   ```
   Espere el mensaje `Whisper listo.` (la primera vez descarga el modelo de voz).
3. **Ventana 2 – página:**
   ```
   cd anticipa-baq
   npm install
   npm run dev
   ```
4. Abra **http://localhost:5173**.

**Usuario de demostración (funcionario):** `funcionario` / `anticipa2026` (se cambia en `FUNCIONARIOS` del `.env`).
**Ciudadano:** entra sin cuenta; para alertas por WhatsApp use un celular de prueba (ej. `3001234567`).

### Guion de demo
1. Navegador normal → **Soy ciudadano** → barrio *La Esperanza (ZI-01)* → activar alertas.
2. Ventana de incógnito → **Inicie sesión** como funcionario → pestaña **Notificaciones** → enviar alerta *Naranja* a ZI-01.
3. En la ventana del ciudadano llega el WhatsApp simulado con la alerta.
4. Pestaña **Asistente IA** → *"Vivo en la calle 24 número 1 97, quiero mi ficha"* → descargar el PDF.

---

## Publicarlo (Render, gratis)

El repositorio trae `render.yaml`. La página y el puente se publican como **un solo servicio**:

- Build: `npm run build` · Start: `npm start`
- Variables de entorno (secretas, se escriben en Render, no en GitHub): `QVAC_TOKEN`, `FUNCIONARIOS`.
- En el plan gratis el servicio se duerme tras 15 min sin uso (tarda ~1 min en despertar) y la base SQLite se reinicia; el micrófono usa `WHISPER_TINY` por la memoria disponible.

---

## Privacidad (Ley 1581 de 2012)

- Vista pública: solo información **agregada por zona o barrio**; el mapa oculta las viviendas y el selector de rol.
- El token de QVAC y las claves viven solo en el servidor (`.env` / variables secretas); `.env` y `anticipa.db` están en `.gitignore`.
- Suscripción a alertas: requiere autorización explícita; del celular solo se guarda el número enmascarado (`300***4567`) y un hash.
- Mensajes dirigidos a hogares: solo a hogares con `acepta_notificaciones = True`.

## Estructura

```
anticipa-baq/   Interfaz React (Vite) + mapa MapLibre en public/mapa-web
qvac/           Puente QVAC: IA, inicio de sesión, suscripciones y notificaciones (SQLite)
modelo/         Modelo de riesgo, plan de prevención, motor de alertas y resultados (salidas/)
notebooks/      Limpieza, modelo y plan en formato Colab
```
