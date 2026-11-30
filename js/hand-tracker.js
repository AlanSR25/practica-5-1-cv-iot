/**
 * hand-tracker.js - Envoltorio modular de MediaPipe Tasks Vision (Hand Landmarker).
 * - Modo VIDEO con numHands: 2.
 * - Tiempo monotónico estricto y omisión de fotogramas repetidos.
 * - Dibujo de 21 puntos anatómicos y conexiones por mano sobre Canvas.
 */

import { CONFIG } from "./config.js";

// Conexiones oficiales de los 21 landmarks de MediaPipe Hand Landmarker
export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],       // Pulgar
  [0, 5], [5, 6], [6, 7], [7, 8],       // Índice
  [5, 9], [9, 10], [10, 11], [11, 12],  // Medio
  [9, 13], [13, 14], [14, 15], [15, 16],// Anular
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20], // Meñique y palma
];

export class HandTracker {
  constructor() {
    this.handLandmarker = null;
    this.ready = false;
    this.lastVideoTime = -1;
    this.lastTimestampMs = 0;
  }

  async init() {
    if (this.ready && this.handLandmarker) return;

    const visionModule = await import(CONFIG.MEDIAPIPE.ESM_URL);
    const { FilesetResolver, HandLandmarker } = visionModule;

    const filesetResolver = await FilesetResolver.forVisionTasks(CONFIG.MEDIAPIPE.WASM_URL);
    this.handLandmarker = await HandLandmarker.createFromOptions(filesetResolver, {
      baseOptions: {
        modelAssetPath: CONFIG.MEDIAPIPE.MODEL_ASSET_PATH,
        delegate: "GPU",
      },
      runningMode: "VIDEO",
      numHands: CONFIG.MEDIAPIPE.NUM_HANDS,
      minHandDetectionConfidence: CONFIG.MEDIAPIPE.MIN_HAND_DETECTION_CONFIDENCE,
      minHandPresenceConfidence: CONFIG.MEDIAPIPE.MIN_HAND_PRESENCE_CONFIDENCE,
      minTrackingConfidence: CONFIG.MEDIAPIPE.MIN_TRACKING_CONFIDENCE,
    });

    this.ready = true;
  }

  /**
   * Procesa un fotograma nuevo con marca de tiempo estrictamente monotónica.
   * Devuelve null si el fotograma ya fue procesado o el modelo no está listo.
   */
  detectFrame(videoEl, nowMs = performance.now()) {
    if (!this.ready || !this.handLandmarker || !videoEl || videoEl.readyState < 2) {
      return null;
    }

    if (videoEl.currentTime === this.lastVideoTime) {
      return null; // Evita inferencias duplicadas sobre el mismo fotograma
    }
    this.lastVideoTime = videoEl.currentTime;

    const monotonicMs = Math.max(Math.round(nowMs), this.lastTimestampMs + 1);
    this.lastTimestampMs = monotonicMs;

    const raw = this.handLandmarker.detectForVideo(videoEl, monotonicMs);
    const landmarksList = raw?.landmarks || [];
    const handednessList = raw?.handednesses || [];

    const hands = landmarksList.map((landmarks, idx) => {
      const cat = handednessList[idx]?.[0];
      return {
        landmarks,
        handedness: cat?.categoryName || "Unknown", // "Left" | "Right"
        handednessScore: Number(cat?.score ?? 0),
      };
    });

    return {
      timestampMs: monotonicMs,
      hands,
    };
  }

  /**
   * Dibuja los 21 puntos y conexiones sobre el Canvas.
   * Nota: cuando el contenedor tiene transform: scaleX(-1), las coordenadas normalizadas
   * [0..1] se alinean exactamente con el video espejado sin deformar los landmarks.
   */
  drawLandmarks(canvasEl, hands, mirrored = true) {
    const ctx = canvasEl?.getContext("2d");
    if (!ctx) return;

    const w = canvasEl.width;
    const h = canvasEl.height;
    ctx.clearRect(0, 0, w, h);

    if (!hands || hands.length === 0) return;

    hands.forEach((hand) => {
      const pts = hand.landmarks;
      if (!pts || pts.length < 21) return;

      // En vista espejo de cámara frontal, "Left" de MediaPipe corresponde a la mano derecha del usuario
      const visualSide = mirrored
        ? hand.handedness === "Left"
          ? "Right"
          : hand.handedness === "Right"
          ? "Left"
          : "Unknown"
        : hand.handedness;

      const isLeft = visualSide === "Left";
      const lineColor = isLeft ? "#38bdf8" : "#f59e0b";
      const dotColor = isLeft ? "#22c55e" : "#fbbf24";

      // 1. Conexiones anatómicas
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = Math.max(2, w / 260);
      ctx.beginPath();
      for (const [a, b] of HAND_CONNECTIONS) {
        const pa = pts[a];
        const pb = pts[b];
        ctx.moveTo(pa.x * w, pa.y * h);
        ctx.lineTo(pb.x * w, pb.y * h);
      }
      ctx.stroke();

      // 2. Vector destacado 0 → 9 (muñeca a MCP medio, base de inclinación)
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = Math.max(2.5, w / 220);
      ctx.beginPath();
      ctx.moveTo(pts[0].x * w, pts[0].y * h);
      ctx.lineTo(pts[9].x * w, pts[9].y * h);
      ctx.stroke();

      // 3. Los 21 puntos anatómicos
      const radius = Math.max(3, w / 190);
      for (let i = 0; i < 21; i++) {
        const p = pts[i];
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, i === 0 || i === 4 || i === 8 || i === 9 ? radius * 1.45 : radius, 0, Math.PI * 2);
        ctx.fillStyle = i === 0 || i === 9 ? "#ffffff" : i === 4 || i === 8 ? "#f43f5e" : dotColor;
        ctx.fill();
        ctx.strokeStyle = "#020617";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    });
  }

  close() {
    this.ready = false;
    this.lastVideoTime = -1;
    if (this.handLandmarker) {
      try {
        this.handLandmarker.close();
      } catch {
        // ignore
      }
      this.handLandmarker = null;
    }
  }
}
