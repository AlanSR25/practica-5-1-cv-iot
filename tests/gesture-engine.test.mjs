/**
 * gesture-engine.test.mjs - Pruebas unitarias de geometría (21 landmarks sintéticos)
 * y máquina de estados/seguridad de CommandController.
 * Ejecutar con: node tests/gesture-engine.test.mjs
 */

import assert from "node:assert/strict";
import {
  buildNeutralCalibration,
  computeHandGeometry,
  evaluateHandsGesture,
} from "../js/gesture-engine.js";
import { CommandController, SystemState } from "../js/command-controller.js";
import { CONFIG } from "../js/config.js";

/**
 * Generador de mano sintética de 21 landmarks con control por dedo y rotación (tiltDeg).
 * tiltDeg > 0 inclina hacia la derecha del usuario (en modo mirrored=true, dx negativo en imagen).
 */
function makeSyntheticHand({
  extended = { index: true, middle: true, ring: true, pinky: true },
  tiltDeg = 0,
  pinch = false,
  thumbsUp = false,
  mirrored = true,
} = {}) {
  const rad = (tiltDeg * Math.PI) / 180;
  const wrist = { x: 0.5, y: 0.8, z: 0 };

  const rotate = (lx, ly) => {
    // lx positivo = derecha en espacio del usuario; si mirrored=true, invertir X en imagen
    const rx = lx * Math.cos(rad) + ly * Math.sin(rad);
    const ry = -lx * Math.sin(rad) + ly * Math.cos(rad);
    return {
      x: wrist.x + (mirrored ? -rx : rx),
      y: wrist.y - ry,
      z: 0,
    };
  };

  const pts = new Array(21);
  pts[0] = wrist;

  // Pulgar (1..4)
  pts[1] = rotate(-0.05, 0.05);
  pts[2] = rotate(-0.09, 0.11);
  pts[3] = thumbsUp ? rotate(-0.10, 0.22) : rotate(-0.11, 0.16);
  pts[4] = thumbsUp
    ? rotate(-0.10, 0.32)
    : pinch
    ? rotate(-0.05, 0.25)
    : rotate(-0.12, 0.15);

  const fingers = [
    { name: "index", base: 5, xOff: -0.06, mcpY: 0.18 },
    { name: "middle", base: 9, xOff: 0.0, mcpY: 0.20 },
    { name: "ring", base: 13, xOff: 0.05, mcpY: 0.19 },
    { name: "pinky", base: 17, xOff: 0.10, mcpY: 0.16 },
  ];

  for (const f of fingers) {
    pts[f.base] = rotate(f.xOff, f.mcpY); // MCP
    if (pinch && f.name === "index") {
      pts[f.base + 1] = rotate(f.xOff, f.mcpY + 0.06);
      pts[f.base + 2] = rotate(f.xOff + 0.01, f.mcpY + 0.08);
      pts[f.base + 3] = rotate(-0.04, 0.26); // Cerca de punta pulgar (4)
    } else if (extended[f.name]) {
      pts[f.base + 1] = rotate(f.xOff, f.mcpY + 0.08); // PIP
      pts[f.base + 2] = rotate(f.xOff, f.mcpY + 0.14); // DIP
      pts[f.base + 3] = rotate(f.xOff, f.mcpY + 0.20); // TIP recto (~180°)
    } else {
      // Dedo doblado hacia la palma (ángulo agudo y punta más cerca de la muñeca)
      pts[f.base + 1] = rotate(f.xOff, f.mcpY + 0.05); // PIP
      pts[f.base + 2] = rotate(f.xOff, f.mcpY - 0.02); // DIP
      pts[f.base + 3] = rotate(f.xOff, f.mcpY - 0.06); // TIP doblado
    }
  }

  return pts;
}

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

// --- PRUEBAS DE GEOMETRÍA Y GESTOS ---
test("G01: Mano izquierda palma recta -> AVANZAR", () => {
  const left = { landmarks: makeSyntheticHand({ tiltDeg: 0 }), handedness: "Right", handednessScore: 0.99 }; // Right en cámara espejada = Left del usuario
  const res = evaluateHandsGesture([left], null, { mirrored: true });
  assert.equal(res.gesture, "AVANZAR");
  assert.equal(res.immediateStop, false);
});

test("G02: Mano izquierda inclinada -35° -> GIRAR_IZQUIERDA", () => {
  const left = { landmarks: makeSyntheticHand({ tiltDeg: -35 }), handedness: "Right", handednessScore: 0.99 };
  const res = evaluateHandsGesture([left], null, { mirrored: true });
  assert.equal(res.gesture, "GIRAR_IZQUIERDA");
});

test("G03: Mano izquierda inclinada +35° -> GIRAR_DERECHA", () => {
  const left = { landmarks: makeSyntheticHand({ tiltDeg: 35 }), handedness: "Right", handednessScore: 0.99 };
  const res = evaluateHandsGesture([left], null, { mirrored: true });
  assert.equal(res.gesture, "GIRAR_DERECHA");
});

test("G04: Mano izquierda señal V -> RETROCEDER", () => {
  const left = {
    landmarks: makeSyntheticHand({ extended: { index: true, middle: true, ring: false, pinky: false } }),
    handedness: "Right",
    handednessScore: 0.98,
  };
  const res = evaluateHandsGesture([left], null, { mirrored: true });
  assert.equal(res.gesture, "RETROCEDER");
});

test("G05: Mano derecha índice arriba -> SUBIR_BRAZO", () => {
  const right = {
    landmarks: makeSyntheticHand({ extended: { index: true, middle: false, ring: false, pinky: false } }),
    handedness: "Left", // Left en cámara espejada = Right del usuario
    handednessScore: 0.98,
  };
  const res = evaluateHandsGesture([right], null, { mirrored: true });
  assert.equal(res.gesture, "SUBIR_BRAZO");
});

test("G06: Mano derecha dos dedos -> BAJAR_BRAZO", () => {
  const right = {
    landmarks: makeSyntheticHand({ extended: { index: true, middle: true, ring: false, pinky: false } }),
    handedness: "Left",
    handednessScore: 0.97,
  };
  const res = evaluateHandsGesture([right], null, { mirrored: true });
  assert.equal(res.gesture, "BAJAR_BRAZO");
});

test("G07: Mano izquierda pulgar arriba 👍 (puño + pulgar levantado) -> LUCES", () => {
  const left = {
    landmarks: makeSyntheticHand({
      extended: { index: false, middle: false, ring: false, pinky: false },
      thumbsUp: true,
    }),
    handedness: "Right", // Right en cámara espejada = Left del usuario
    handednessScore: 0.98,
  };
  const geom = computeHandGeometry(left.landmarks, true);
  assert.equal(geom.isThumbsUp, true);
  const res = evaluateHandsGesture([left], null, { mirrored: true });
  assert.equal(res.gesture, "LUCES");
});

test("G08: Mano derecha tres dedos -> GRABAR_SECUENCIA", () => {
  const right = {
    landmarks: makeSyntheticHand({ extended: { index: true, middle: true, ring: true, pinky: false } }),
    handedness: "Left",
    handednessScore: 0.96,
  };
  const res = evaluateHandsGesture([right], null, { mirrored: true });
  assert.equal(res.gesture, "GRABAR_SECUENCIA");
});

test("G09: Ambos puños cerrados -> DETENER inmediato (prioridad absoluta)", () => {
  const fist = { index: false, middle: false, ring: false, pinky: false };
  const left = { landmarks: makeSyntheticHand({ extended: fist }), handedness: "Right", handednessScore: 0.99 };
  const right = { landmarks: makeSyntheticHand({ extended: fist }), handedness: "Left", handednessScore: 0.99 };
  const res = evaluateHandsGesture([left, right], null, { mirrored: true });
  assert.equal(res.gesture, "DETENER");
  assert.equal(res.immediateStop, true);
});

test("G10: Conflicto simultáneo (Izq AVANZAR + Der SUBIR_BRAZO) -> CONFLICT / immediateStop", () => {
  const left = { landmarks: makeSyntheticHand({ tiltDeg: 0 }), handedness: "Right", handednessScore: 0.99 };
  const right = {
    landmarks: makeSyntheticHand({ extended: { index: true, middle: false, ring: false, pinky: false } }),
    handedness: "Left",
    handednessScore: 0.99,
  };
  const res = evaluateHandsGesture([left, right], null, { mirrored: true });
  assert.equal(res.gesture, "CONFLICT");
  assert.equal(res.conflict, true);
  assert.equal(res.immediateStop, true);
});

test("G11: Calibración neutral desplaza zona muerta correctamente", () => {
  const tiltedHand = { landmarks: makeSyntheticHand({ tiltDeg: 20 }), handedness: "Right", handednessScore: 0.99 };
  const cal = buildNeutralCalibration([tiltedHand], true);
  const res = evaluateHandsGesture([tiltedHand], cal, { mirrored: true });
  assert.equal(res.gesture, "AVANZAR");
});

test("G12: Modo sin espejo (mirrored=false) respeta lateralidad nativa", () => {
  const leftNative = { landmarks: makeSyntheticHand({ tiltDeg: -35, mirrored: false }), handedness: "Left", handednessScore: 0.99 };
  const res = evaluateHandsGesture([leftNative], null, { mirrored: false });
  assert.equal(res.gesture, "GIRAR_IZQUIERDA");
});

// --- PRUEBAS DE CONTROLADOR TEMPORAL Y SEGURIDAD ---
test("C01: Filtro 250ms evita ráfagas, emite 1 vez y bloquea duplicados", () => {
  const emitted = [];
  const ctrl = new CommandController({
    confirmHoldMs: 250,
    lossStopMs: 200,
    gestureToCode: CONFIG.GESTURE_TO_CODE,
    onCommandEvent: (e) => emitted.push(e),
  });
  ctrl.iniciar({ local: true });

  const evAvanzar = { gesture: "AVANZAR", immediateStop: false, conflict: false, reason: "test" };
  ctrl.actualizar(evAvanzar, 1000);
  ctrl.actualizar(evAvanzar, 1200);
  assert.equal(emitted.length, 0, "No debe emitir antes de 250ms");

  ctrl.actualizar(evAvanzar, 1260);
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].commandName, "AVANZAR");

  // Repeticiones posteriores no deben generar ráfagas
  ctrl.actualizar(evAvanzar, 1400);
  ctrl.actualizar(evAvanzar, 1600);
  assert.equal(emitted.length, 1);
});

test("C02: Pérdida de mano durante 200ms emite DETENER automático", () => {
  const emitted = [];
  const ctrl = new CommandController({
    confirmHoldMs: 250,
    lossStopMs: 200,
    gestureToCode: CONFIG.GESTURE_TO_CODE,
    onCommandEvent: (e) => emitted.push(e),
  });
  ctrl.iniciar({ local: true });

  const evAvanzar = { gesture: "AVANZAR", immediateStop: false, conflict: false, reason: "test" };
  ctrl.actualizar(evAvanzar, 1000);
  ctrl.actualizar(evAvanzar, 1300);
  assert.equal(emitted[emitted.length - 1].commandName, "AVANZAR");

  const evNoHand = { gesture: "NO_HAND", immediateStop: false, conflict: false, reason: "sin manos" };
  ctrl.actualizar(evNoHand, 1400);
  ctrl.actualizar(evNoHand, 1550);
  assert.equal(emitted.length, 1, "No debe detener antes de 200ms");

  ctrl.actualizar(evNoHand, 1610);
  assert.equal(emitted.length, 2);
  assert.equal(emitted[1].commandName, "DETENER");
});

test("C03: Fallo HTTP en modo armado desarma automáticamente y exige rearme manual", async () => {
  const states = [];
  const ctrl = new CommandController({
    confirmHoldMs: 250,
    lossStopMs: 200,
    gestureToCode: CONFIG.GESTURE_TO_CODE,
    commandAdapter: {
      async sendCommand() {
        throw new Error("HTTP 503 Servicio no disponible");
      },
    },
    onStateChange: (st) => states.push(st),
  });
  ctrl.iniciar({ local: true });
  ctrl.armar();
  assert.equal(ctrl.armed, true);

  await ctrl._emitCommand("AVANZAR", "TEST_HTTP_FAIL");
  assert.equal(ctrl.armed, false, "Debe desarmar ante fallo HTTP");
  assert.equal(ctrl.state, SystemState.ERROR);
  assert.ok(states.includes(SystemState.ERROR));
});

let passed = 0;
for (const t of tests) {
  try {
    await t.fn();
    console.log(`[PASS] ${t.name}`);
    passed += 1;
  } catch (err) {
    console.error(`[FAIL] ${t.name}:`, err.message);
    process.exitCode = 1;
  }
}

console.log(`\nResumen: ${passed}/${tests.length} pruebas unitarias aprobadas.`);
