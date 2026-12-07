/**
 * gesture-engine.js - Motor PURO de interpretación geométrica de gestos (21 landmarks).
 * Sin dependencias de DOM, red ni MediaPipe: totalmente reutilizable y testeable con Node.js.
 *
 * Referencia anatómica MediaPipe (0..20):
 *  0: Muñeca
 *  1-4: Pulgar (CMC, MCP, IP, TIP)
 *  5-8: Índice (MCP, PIP, DIP, TIP)
 *  9-12: Medio (MCP, PIP, DIP, TIP)
 * 13-16: Anular (MCP, PIP, DIP, TIP)
 * 17-20: Meñique (MCP, PIP, DIP, TIP)
 */

export const DEFAULT_ENGINE_OPTIONS = {
  mirrored: true,
  tiltDeadzoneDeg: 18,
  tiltHysteresisDeg: 4,
  pinchThresholdRatio: 0.34,
  fingerStraightMinDeg: 145,
  fingerCurledMaxDeg: 125,
};

export function dist2D(a, b) {
  return Math.hypot((a.x ?? 0) - (b.x ?? 0), (a.y ?? 0) - (b.y ?? 0));
}

export function angleDeg(a, b, c) {
  const bax = (a.x ?? 0) - (b.x ?? 0);
  const bay = (a.y ?? 0) - (b.y ?? 0);
  const bcx = (c.x ?? 0) - (b.x ?? 0);
  const bcy = (c.y ?? 0) - (b.y ?? 0);
  const mag = Math.hypot(bax, bay) * Math.hypot(bcx, bcy);
  if (mag < 1e-6) return 0;
  const cosVal = Math.max(-1, Math.min(1, (bax * bcx + bay * bcy) / mag));
  return (Math.acos(cosVal) * 180) / Math.PI;
}

/**
 * Calcula vector 0→9 (muñeca a MCP medio) y su inclinación lateral en grados.
 * 0° = vertical hacia arriba; negativo = inclinado a la izquierda; positivo = inclinado a la derecha.
 */
export function computeHandGeometry(landmarks, mirrored = true) {
  if (!Array.isArray(landmarks) || landmarks.length < 21) return null;

  const wrist = landmarks[0];
  const middleMcp = landmarks[9];
  const palmLength = dist2D(wrist, middleMcp);
  if (palmLength < 1e-4) return null;

  // En vista espejo horizontal, invertimos dx para que coincida con la percepción del usuario
  const rawDx = middleMcp.x - wrist.x;
  const dx = mirrored ? -rawDx : rawDx;
  const dy = -(middleMcp.y - wrist.y); // Y hacia arriba es positivo
  const tiltDeg = (Math.atan2(dx, dy) * 180) / Math.PI;

  // Distancia normalizada pulgar (4) a índice (8) dividida entre longitud de palma (0-9)
  const pinchRatio = dist2D(landmarks[4], landmarks[8]) / palmLength;

  // Ángulos PIP y relación de extensión de cada dedo (índice, medio, anular, meñique)
  const fingerDefs = {
    index: [5, 6, 8],
    middle: [9, 10, 12],
    ring: [13, 14, 16],
    pinky: [17, 18, 20],
  };

  const fingerAngles = {};
  const fingersExtended = {};
  const fingersCurled = {};

  for (const [name, [mcp, pip, tip]] of Object.entries(fingerDefs)) {
    const deg = angleDeg(landmarks[mcp], landmarks[pip], landmarks[tip]);
    const tipDist = dist2D(wrist, landmarks[tip]);
    const pipDist = dist2D(wrist, landmarks[pip]);
    fingerAngles[name] = Number(deg.toFixed(1));
    fingersExtended[name] = deg >= 145 && tipDist > pipDist * 1.05;
    fingersCurled[name] = deg <= 125 || tipDist < pipDist * 1.02;
  }

  const extendedCount = Object.values(fingersExtended).filter(Boolean).length;
  const curledCount = Object.values(fingersCurled).filter(Boolean).length;

  // Pulgar arriba 👍: los 4 dedos cerrados y punta del pulgar (4) claramente elevada sobre IP (3), MCP (2) y nudillo índice (5)
  const thumbTip = landmarks[4];
  const thumbIp = landmarks[3];
  const thumbMcp = landmarks[2];
  const indexMcp = landmarks[5];
  const thumbUpDist = dist2D(thumbTip, indexMcp) / palmLength;
  const isThumbsUp =
    curledCount === 4 &&
    extendedCount === 0 &&
    thumbTip.y < thumbIp.y - 0.02 &&
    thumbIp.y < thumbMcp.y &&
    thumbTip.y < indexMcp.y - 0.03 &&
    thumbUpDist >= 0.35;

  const isFist = curledCount === 4 && extendedCount === 0 && !isThumbsUp;
  const isOpenPalm = extendedCount === 4;

  return {
    palmLength: Number(palmLength.toFixed(4)),
    tiltDeg: Number(tiltDeg.toFixed(1)),
    pinchRatio: Number(pinchRatio.toFixed(3)),
    fingerAngles,
    fingersExtended,
    fingersCurled,
    extendedCount,
    curledCount,
    isThumbsUp,
    isFist,
    isOpenPalm,
  };
}

/**
 * Resuelve lateralidad efectiva del usuario considerando si la cámara está en espejo.
 */
export function normalizeHandSide(rawHandedness, mirrored = true) {
  if (rawHandedness !== "Left" && rawHandedness !== "Right") return "Unknown";
  if (!mirrored) return rawHandedness;
  return rawHandedness === "Left" ? "Right" : "Left";
}

/**
 * Calcula calibración neutral a partir de las manos visibles actuales.
 */
export function buildNeutralCalibration(hands, mirrored = true) {
  let neutralTiltDeg = 0;
  let neutralPalmLength = 0.2;
  for (const hand of hands || []) {
    const side = normalizeHandSide(hand.handedness, mirrored);
    const geom = computeHandGeometry(hand.landmarks, mirrored);
    if (geom && side === "Left") {
      neutralTiltDeg = geom.tiltDeg;
      neutralPalmLength = geom.palmLength;
      break;
    }
    if (geom) {
      neutralTiltDeg = geom.tiltDeg;
      neutralPalmLength = geom.palmLength;
    }
  }
  return {
    neutralTiltDeg: Number(neutralTiltDeg.toFixed(1)),
    neutralPalmLength,
    calibratedAt: Date.now(),
  };
}

function classifyLeftHand(geom, calibration, opts, prevGesture) {
  if (geom.isThumbsUp) {
    return { gesture: "LUCES", heuristicScore: 95, detail: "Pulgar arriba 👍 (Mano izquierda)" };
  }

  if (geom.isFist) {
    return { gesture: "DETENER", heuristicScore: 95, detail: "Puño izquierdo cerrado" };
  }

  // Señal V (Índice + Medio extendidos; Anular + Meñique NO extendidos) -> RETROCEDER
  if (
    geom.fingersExtended.index &&
    geom.fingersExtended.middle &&
    !geom.fingersExtended.ring &&
    !geom.fingersExtended.pinky
  ) {
    return { gesture: "RETROCEDER", heuristicScore: 92, detail: "Mano izquierda señal V" };
  }

  // Palma abierta -> dirección por inclinación del vector 0→9 con zona muerta + histéresis
  if (geom.isOpenPalm) {
    const adjustedTilt = geom.tiltDeg - (calibration?.neutralTiltDeg || 0);
    const deadzone = Number(opts.tiltDeadzoneDeg ?? 18);
    const hyst = Number(opts.tiltHysteresisDeg ?? 4);

    const leftEnter = -(deadzone + hyst);
    const leftExit = -(deadzone - hyst);
    const rightEnter = deadzone + hyst;
    const rightExit = deadzone - hyst;

    if (
      adjustedTilt <= leftEnter ||
      (prevGesture === "GIRAR_IZQUIERDA" && adjustedTilt <= leftExit)
    ) {
      return {
        gesture: "GIRAR_IZQUIERDA",
        heuristicScore: Math.min(98, Math.round(70 + Math.abs(adjustedTilt) * 0.6)),
        detail: `Inclinación izq ${adjustedTilt.toFixed(1)}°`,
      };
    }

    if (
      adjustedTilt >= rightEnter ||
      (prevGesture === "GIRAR_DERECHA" && adjustedTilt >= rightExit)
    ) {
      return {
        gesture: "GIRAR_DERECHA",
        heuristicScore: Math.min(98, Math.round(70 + Math.abs(adjustedTilt) * 0.6)),
        detail: `Inclinación der ${adjustedTilt.toFixed(1)}°`,
      };
    }

    return {
      gesture: "AVANZAR",
      heuristicScore: Math.max(75, Math.round(96 - Math.abs(adjustedTilt))),
      detail: `Palma recta (${adjustedTilt.toFixed(1)}°)`,
    };
  }

  return { gesture: "AMBIGUOUS", heuristicScore: 30, detail: "Postura izquierda ambigua" };
}

function classifyRightHand(geom, opts) {
  if (geom.isFist) {
    return { gesture: "DETENER", heuristicScore: 95, detail: "Puño derecho cerrado" };
  }

  // Solo índice extendido -> SUBIR_BRAZO
  if (
    geom.fingersExtended.index &&
    !geom.fingersExtended.middle &&
    !geom.fingersExtended.ring &&
    !geom.fingersExtended.pinky
  ) {
    return { gesture: "SUBIR_BRAZO", heuristicScore: 92, detail: "Índice derecho arriba" };
  }

  // Índice + Medio extendidos -> BAJAR_BRAZO
  if (
    geom.fingersExtended.index &&
    geom.fingersExtended.middle &&
    !geom.fingersExtended.ring &&
    !geom.fingersExtended.pinky
  ) {
    return { gesture: "BAJAR_BRAZO", heuristicScore: 90, detail: "Dos dedos derechos" };
  }

  // Índice + Medio + Anular extendidos -> GRABAR_SECUENCIA
  if (
    geom.fingersExtended.index &&
    geom.fingersExtended.middle &&
    geom.fingersExtended.ring &&
    !geom.fingersExtended.pinky
  ) {
    return { gesture: "GRABAR_SECUENCIA", heuristicScore: 88, detail: "Tres dedos derechos" };
  }

  // Palma abierta derecha se trata como descanso/neutral para no interferir con mano izquierda
  if (geom.isOpenPalm) {
    return { gesture: "NEUTRAL", heuristicScore: 85, detail: "Mano derecha en reposo" };
  }

  return { gesture: "AMBIGUOUS", heuristicScore: 30, detail: "Postura derecha ambigua" };
}

/**
 * Función pura principal: evalúa hasta 2 manos y devuelve el gesto candidato,
 * su prioridad de seguridad, métricas geométricas y detalle por mano.
 */
export function evaluateHandsGesture(hands = [], calibration = null, options = {}, prevGesture = "NEUTRAL") {
  const opts = { ...DEFAULT_ENGINE_OPTIONS, ...options };

  if (!Array.isArray(hands) || hands.length === 0) {
    return {
      gesture: "NO_HAND",
      immediateStop: false,
      conflict: false,
      heuristicScore: 0,
      reason: "Sin manos detectadas",
      left: null,
      right: null,
    };
  }

  let leftHand = null;
  let rightHand = null;

  for (const h of hands) {
    const geom = computeHandGeometry(h.landmarks, opts.mirrored);
    if (!geom) continue;
    const side = normalizeHandSide(h.handedness, opts.mirrored);
    const info = {
      side,
      handednessScore: Number(h.handednessScore ?? 0),
      geometry: geom,
    };
    if (side === "Left" && !leftHand) {
      leftHand = { ...info, ...classifyLeftHand(geom, calibration, opts, prevGesture) };
    } else if (side === "Right" && !rightHand) {
      rightHand = { ...info, ...classifyRightHand(geom, opts) };
    }
  }

  // 1. PRIORIDAD INMEDIATA: Ambos puños cerrados -> DETENER sin esperar 250ms
  if (leftHand?.geometry?.isFist && rightHand?.geometry?.isFist) {
    return {
      gesture: "DETENER",
      immediateStop: true,
      conflict: false,
      heuristicScore: 100,
      reason: "Parada de emergencia: ambos puños cerrados",
      left: leftHand,
      right: rightHand,
    };
  }

  const leftActive =
    leftHand && !["NEUTRAL", "AMBIGUOUS", "DETENER"].includes(leftHand.gesture) ? leftHand : null;
  const rightActive =
    rightHand && !["NEUTRAL", "AMBIGUOUS", "DETENER"].includes(rightHand.gesture) ? rightHand : null;

  // 2. CONFLICTO: Ambas manos emiten comandos activos simultáneamente -> DETENER
  if (leftActive && rightActive) {
    return {
      gesture: "CONFLICT",
      immediateStop: true,
      conflict: true,
      heuristicScore: 0,
      reason: `Conflicto simultáneo (${leftActive.gesture} + ${rightActive.gesture}) → DETENER`,
      left: leftHand,
      right: rightHand,
    };
  }

  // 3. Un solo puño explícito cuando la otra mano no está activa -> DETENER
  if (leftHand?.gesture === "DETENER" || rightHand?.gesture === "DETENER") {
    return {
      gesture: "DETENER",
      immediateStop: false,
      conflict: false,
      heuristicScore: 95,
      reason: leftHand?.gesture === "DETENER" ? leftHand.detail : rightHand.detail,
      left: leftHand,
      right: rightHand,
    };
  }

  // 4. Un único movimiento activo (izquierda o derecha)
  if (leftActive) {
    return {
      gesture: leftActive.gesture,
      immediateStop: false,
      conflict: false,
      heuristicScore: leftActive.heuristicScore,
      reason: leftActive.detail,
      left: leftHand,
      right: rightHand,
    };
  }

  if (rightActive) {
    return {
      gesture: rightActive.gesture,
      immediateStop: false,
      conflict: false,
      heuristicScore: rightActive.heuristicScore,
      reason: rightActive.detail,
      left: leftHand,
      right: rightHand,
    };
  }

  // 5. Ambas neutrales o ambiguas
  const isAmbiguous = leftHand?.gesture === "AMBIGUOUS" || rightHand?.gesture === "AMBIGUOUS";
  return {
    gesture: isAmbiguous ? "AMBIGUOUS" : "NEUTRAL",
    immediateStop: false,
    conflict: false,
    heuristicScore: isAmbiguous ? 30 : 85,
    reason: isAmbiguous ? "Gesto ambiguo o en transición" : "Manos en reposo",
    left: leftHand,
    right: rightHand,
  };
}
