/**
 * config.js - Configuración centralizada de contratos reales AWS (Práctica 5.1)
 * Sin secretos, contraseñas ni tokens hardcodeados.
 */

const DEFAULT_API_HOST = "thomson-genetics-breaking-blond.trycloudflare.com";

export const CONFIG = {
  // Endpoints reales del backend Python/FastAPI en AWS EC2 (vía Cloudflare HTTPS/WSS)
  API_BASE_URL: `https://${DEFAULT_API_HOST}`,
  WS_BASE_URL: `wss://${DEFAULT_API_HOST}/ws/vehiculo`,
  SWAGGER_URL: `https://${DEFAULT_API_HOST}/docs`,
  DEFAULT_VEHICLE_ID: 2,

  // Contratos REST verificados en Swagger /docs (21 APIs + Auth 4.3)
  ENDPOINTS: {
    HEALTH: "/health",
    LOGIN: "/auth/login",
    LOGOUT: "/auth/logout",
    ME: "/auth/me",
    MIS_VEHICULOS: "/mis-vehiculos",
    VEHICULO: (id) => `/vehiculos/${id}`,
    COMANDOS: (id) => `/comandos/vehiculo/${id}`,
    ESTADO: (id) => `/vehiculos/${id}/estado`,
    MOVIMIENTO: (id) => `/vehiculos/${id}/movimiento`,
  },

  // MediaPipe Tasks Vision - versión fija compatible entre JS, WASM y modelo oficial
  MEDIAPIPE: {
    VERSION: "0.10.18",
    ESM_URL: "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs",
    WASM_URL: "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm",
    MODEL_ASSET_PATH:
      "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
    NUM_HANDS: 2,
    MIN_HAND_DETECTION_CONFIDENCE: 0.6,
    MIN_HAND_PRESENCE_CONFIDENCE: 0.6,
    MIN_TRACKING_CONFIDENCE: 0.6,
  },

  // Parámetros de red y seguridad
  NETWORK: {
    REQUEST_TIMEOUT_MS: 8000,
    HEALTH_POLL_MS: 10000,
    WS_PING_MS: 12000,
    WS_RECONNECT_BASE_MS: 1200,
    WS_RECONNECT_MAX_MS: 15000,
    WS_MAX_RETRIES: 6,
  },

  // Umbrales iniciales ajustables del motor de gestos y controlador de seguridad
  GESTURE_DEFAULTS: {
    confirmHoldMs: 250,         // Estabilidad requerida antes de emitir transición
    lossStopMs: 200,            // Pérdida/ambigüedad antes de emitir DETENER
    tiltDeadzoneDeg: 18,        // Zona muerta de inclinación de muñeca→MCP medio (0→9)
    tiltHysteresisDeg: 4,       // Histéresis para evitar rebotes en el borde
    tiltActivateDeg: 22,        // Inclinación mínima para izquierda/derecha
    pitchForwardDelta: 0.08,    // Inclinación vertical para avanzar/retroceder (relativa a calibración)
    pinchThresholdRatio: 0.34,  // Distancia 4-8 / longitud de palma 0-9 para pinza
    maxInferenceFps: 24,        // Límite de inferencias por segundo para proteger la UI
  },

  // Mapa simbólico gesto -> código real del catálogo en Amazon RDS
  GESTURE_TO_CODE: {
    AVANZAR: 1,
    RETROCEDER: 2,
    GIRAR_IZQUIERDA: 3,
    GIRAR_DERECHA: 4,
    SUBIR_BRAZO: 5,
    BAJAR_BRAZO: 6,
    LUCES: 7,
    GRABAR_SECUENCIA: 8,
    DETENER: 9,
  },
};
