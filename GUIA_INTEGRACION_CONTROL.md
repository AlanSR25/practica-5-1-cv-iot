# Guía de Integración Futura: Módulo CV en CONTROL (Práctica 4.1)

Esta guía documenta cómo trasladar los módulos de visión por computadora desarrollados en la **Práctica 5.1** hacia la aplicación principal **CONTROL (4.1–4.3)** sin duplicar contratos REST/WSS ni lógica de negocio.

---

## 1. Módulos Reutilizables Sin Cambios
Gracias a la separación estricta de responsabilidades, los siguientes archivos pueden copiarse directamente a `assets/js/cv/` dentro del proyecto principal:

1. **`js/gesture-engine.js`** (100% puro, sin DOM ni red): interpreta los 21 landmarks de ambas manos y devuelve `{ gesture, immediateStop, conflict, heuristicScore, reason }`.
2. **`js/command-controller.js`** (sin DOM): aplica el filtro temporal de `250 ms`, pérdida `200 ms`, bloqueo de duplicados, prioridad de `DETENER (9)` y desarme ante fallos.
3. **`js/camera.js`** y **`js/hand-tracker.js`**: encapsulan `getUserMedia`, Canvas y MediaPipe Hand Landmarker (`@mediapipe/tasks-vision@0.10.18`).

---

## 2. Reutilización del Cliente REST de CONTROL (Sin Duplicar Contratos)
En lugar de importar `api-client.js`, en `CONTROL` se inyecta un adaptador que delega al `apiService` existente:

```js
import { apiService } from "./services/apiService.js";
import { CommandController } from "./cv/command-controller.js";

const controlAdapter = {
  async sendCommand(code, origen) {
    return apiService.enviarMovimiento(code, activeVehicleId, origen);
  },
};

const cvController = new CommandController({
  confirmHoldMs: 250,
  lossStopMs: 200,
  gestureToCode: COMANDO_MAP,
  commandAdapter: controlAdapter,
});
```

---

## 3. Selección Exclusiva de Fuente de Control (Joystick vs. Cámara CV)
Para evitar que el joystick táctil y la cámara envíen comandos contradictorios al mismo vehículo:

1. Agregar un selector exclusivo en la vista **CONTROL**: `Fuente de Control: [Joystick Táctil] | [Visión por Computadora (CV)]`.
2. **Regla obligatoria al cambiar de fuente:**
   - Emitir inmediatamente `DETENER (9)` con prioridad máxima antes de activar la nueva fuente.
   - Si se cambia de **CV → Joystick**: llamar a `cvController.desarmar("Cambio a Joystick", true)` y detener el ciclo `requestAnimationFrame` + liberar cámara.
   - Si se cambia de **Joystick → CV**: deshabilitar temporalmente los eventos de `VirtualJoystick`, iniciar cámara en modo `LOCAL` y exigir armado explícito del usuario.
3. **Botón `DETENER TODO (9)` global:** siempre activo en ambos modos; cancela cualquier demo, desarma CV y envía `9` por REST.
4. **Requisito futuro para hardware físico:** antes de conectar motores reales a CV, implementar un *watchdog* de seguridad en el firmware del ESP32 (p. ej. parada automática si pasan más de 1.5 s sin recibir latido de control activo).
