# Práctica 5.1 · Visión por Computadora para IoT (MediaPipe + AWS REST/WSS)

**Tecnológico Nacional de México campus Pachuca**  
**Ingeniería en Sistemas Computacionales · Implementación de soluciones IoT**  
**Docente:** M.C. Víctor Manuel Pinedo Fernández  
**Alumno:** Alan Santiago Rodríguez (Matrícula: 22200767) · 2026  

---

## 1. Objetivo y Alcance
Aplicación web **independiente** de visión por computadora (HTML5, CSS3, Bootstrap 5 y JavaScript ES6+ modular) que detecta **21 puntos anatómicos por mano** con **MediaPipe Tasks Vision Hand Landmarker** (`numHands: 2`), interpreta gestos de ambas manos mediante geometría pura y valida el envío de comandos contra las 21 APIs existentes en AWS (`FastAPI` + `Amazon RDS` + `WebSocket WSS`).

> **Límite de seguridad de la Práctica 5.1:** Esta aplicación es un laboratorio CV separado. **No modifica** el repositorio de CONTROL (4.1), **no altera** el backend ni RDS y **no conecta hardware físico** (ESP32/motores). La validación concluye en el evento WSS recibido por el navegador y por un cliente WSS independiente (Postman).

---

## 2. Arquitectura y Árbol de Archivos

```text
practica-5-1-cv-iot/
├── index.html                      # Interfaz responsiva, video+Canvas, telemetría y accesibilidad
├── css/
│   └── styles.css                  # Estilos oscuros Mobile First, foco visible y botón DETENER
├── assets/
│   └── icons/
│       └── favicon.svg             # Favicon temático CV IoT
├── js/
│   ├── config.js                   # Contratos reales AWS, versión fija MediaPipe y umbrales
│   ├── camera.js                   # Gestión local de getUserMedia y sincronización de Canvas
│   ├── hand-tracker.js             # MediaPipe Hand Landmarker (VIDEO, 2 manos, dibujo 21 pts)
│   ├── gesture-engine.js           # Motor geométrico PURO (sin DOM ni red)
│   ├── command-controller.js       # Máquina de estados, filtro 250ms, pérdida 200ms y seguridad
│   ├── api-client.js               # Cliente REST Fetch async/await, timeout y adaptador
│   ├── ws-client.js                # Cliente WSS con reconexión exponencial y keep-alive
│   ├── ui.js                       # Renderizado seguro con textContent (prevención XSS)
│   └── app.js                      # Orquestador principal
├── tests/
│   └── gesture-engine.test.mjs     # 15 pruebas unitarias con landmarks sintéticos (Node.js)
├── GUIA_INTEGRACION_CONTROL.md     # Guía para integrar CV en CONTROL 4.1 con selector exclusivo
├── .gitignore
└── README.md
```

---

## 3. Contratos Reales Consumidos (AWS FastAPI)

| Recurso | Método y Ruta | Descripción |
|---|---|---|
| **Salud y RDS** | `GET /health` | Verifica `api: "ok"` y `base_de_datos: "ok"` (si falta muestra `Sin verificar`). |
| **Autenticación** | `POST /auth/login` · `POST /auth/logout` · `GET /auth/me` | Emite/revoca JWT HS256 (almacenado solo en `sessionStorage`, sin secretos en el repo). |
| **Unidades** | `GET /mis-vehiculos` | Lista las unidades autorizadas para el usuario autenticado. |
| **Catálogo** | `GET /comandos/vehiculo/{id}` | Consulta comandos habilitados en Amazon RDS (códigos `1` a `9`). |
| **Envío Comando** | `POST /vehiculos/{id}/movimiento` | Body JSON: `{"comando": 1..9, "origen": "CV-MEDIAPIPE"}` (nunca por GET). |
| **Eventos WSS** | `WSS /ws/vehiculo/{id}?token={jwt}` | Recibe `CONEXION_ESTABLECIDA` y `MOVIMIENTO_INDIVIDUAL` en tiempo real. |

---

## 4. Tabla de Gestos y Umbrales Ajustables

| Mano | Gesto | Geometría (21 Landmarks) | Comando | Código |
|---|---|---|---|---|
| **Ambas** | Ambos puños cerrados | 4 dedos doblados en ambas manos | **DETENER (Inmediato)** | `9` |
| **Izquierda** | Palma abierta recta | 4 dedos extendidos, vector `0→9` en zona muerta (`±18°`) | `AVANZAR` | `1` |
| **Izquierda** | Señal V (Índice + Medio) | Índice y medio extendidos; anular y meñique cerrados | `RETROCEDER` | `2` |
| **Izquierda** | Palma inclinada izquierda | Vector `0→9 < -(zona muerta + histéresis 4°)` | `GIRAR_IZQUIERDA` | `3` |
| **Izquierda** | Palma inclinada derecha | Vector `0→9 > +(zona muerta + histéresis 4°)` | `GIRAR_DERECHA` | `4` |
| **Derecha** | Índice arriba | Solo índice extendido (`≥145°`) | `SUBIR_BRAZO` | `5` |
| **Derecha** | Dos dedos | Índice y medio extendidos | `BAJAR_BRAZO` | `6` |
| **Derecha** | Pinza Pulgar–Índice (OK) | `dist(4, 8) / dist(0, 9) ≤ 0.34` con medio y anular abiertos | `LUZ` | `7` |
| **Derecha** | Tres dedos | Índice, medio y anular extendidos | `GRABAR_SECUENCIA` | `8` |
| **Cualquiera** | Puño / Pérdida / Conflicto | Pérdida/ambigüedad `≥ 200 ms` o conflicto simultáneo | `DETENER` | `9` |

---

## 5. Ejecución Local y Pruebas

### 5.1 Pruebas Unitarias (Landmarks Sintéticos)
```bash
node tests/gesture-engine.test.mjs
```
Valida los 12 escenarios geométricos (todos los gestos, calibración, espejo, ambos puños y conflictos) y los 3 escenarios del controlador temporal (`250 ms`, pérdida `200 ms`, desarme ante fallo HTTP).

### 5.2 Servidor Local (HTTPS / localhost para cámara)
```bash
npx serve .
# o con Python:
python -m http.server 5501
```
Abre `http://localhost:5501` en Chrome/Edge, permite acceso a la cámara y verifica los 21 puntos por mano en **Modo Local**.

---

## 6. Despliegue en Vercel
1. Sube esta carpeta a un repositorio nuevo en GitHub (ej. `practica-5-1-cv-iot`).
2. En [Vercel](https://vercel.com), selecciona **Add New Project** → importa el repositorio.
3. Framework Preset: **Other** (sitio estático sin comando de build, directorio raíz `./`).
4. Pulsa **Deploy** y abre la URL `https://<tu-proyecto>.vercel.app`.
5. Autoriza cámara, inicia sesión con tu cuenta de AWS, conecta Postman a `WSS /ws/vehiculo/{id}?token={jwt}` y valida cada gesto.

---

## 7. Checklist de Seguridad
- [x] Inicia siempre en estado `DESARMADO` y `MODO LOCAL` (simulación).
- [x] Procesamiento de video 100% local en navegador; nunca se graban ni transmiten imágenes.
- [x] Sin contraseñas, claves AWS, RDS ni tokens hardcodeados en el código fuente.
- [x] Renderizado seguro con `textContent` para todo dato remoto (sin `innerHTML`).
- [x] Desarme automático y solicitud de `DETENER` ante cierre de cámara, pestaña oculta, fallo HTTP o caída WSS.
- [x] Distinción explícita entre *gesto*, *solicitud REST*, *aceptación HTTP*, *evento WSS* y *ejecución física no confirmada*.
