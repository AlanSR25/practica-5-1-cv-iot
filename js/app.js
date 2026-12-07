/**
 * app.js - Orquestador principal de la Práctica 5.1 (Visión por Computadora para IoT).
 * Integra cámara local, MediaPipe Hand Landmarker, motor geométrico puro, controlador de seguridad,
 * cliente REST y cliente WSS sin modificar la aplicación CONTROL (4.1) ni el backend.
 */

import { CONFIG } from "./config.js";
import { CameraManager } from "./camera.js";
import { HandTracker } from "./hand-tracker.js";
import { buildNeutralCalibration, evaluateHandsGesture } from "./gesture-engine.js";
import { CommandController } from "./command-controller.js";
import { ApiClient, createRestCommandAdapter } from "./api-client.js";
import { WsClient, WsStatus } from "./ws-client.js";
import { CvUiManager } from "./ui.js";

const ui = new CvUiManager();
const api = new ApiClient();
const ws = new WsClient();
const camera = new CameraManager(
  document.getElementById("webcamVideo"),
  document.getElementById("overlayCanvas")
);
const tracker = new HandTracker();

let mirrored = true;
let calibration = null;
let lastHands = [];
let lastEvaluation = null;
let rafId = null;
let lastInferenceMs = 0;
let fpsCounter = 0;
let fpsLastMark = performance.now();
let currentFps = 0;

let apiAvailable = false;
let wsAvailable = false;
let autoArmPending = false;

function getSelectedVehicleId() {
  return Number(ui.dom.selectVehiculo?.value || CONFIG.DEFAULT_VEHICLE_ID);
}

const commandAdapter = createRestCommandAdapter(api, getSelectedVehicleId);
const controller = new CommandController({
  confirmHoldMs: CONFIG.GESTURE_DEFAULTS.confirmHoldMs,
  lossStopMs: CONFIG.GESTURE_DEFAULTS.lossStopMs,
  gestureToCode: CONFIG.GESTURE_TO_CODE,
  commandAdapter,
  onStateChange: (state, detail) => {
    ui.setSystemState(state, controller.armed);
    if (detail) ui.log("ESTADO", `${state} · ${detail}`);
  },
  onCommandEvent: (ev) => {
    if (ev.type === "LOCAL_SIMULATED") {
      ui.updateRequestedCommand(`${ev.commandName} (#${ev.code})`, `Local · ${ev.origen}`);
      ui.updateHttpStatus("Simulación local", "Sin envío HTTP");
      ui.log("LOCAL", `Comando simulado: ${ev.commandName} (#${ev.code}) [${ev.origen}]`, "info");
    } else if (ev.type === "REMOTE_REQUESTED") {
      ui.updateRequestedCommand(`${ev.commandName} (#${ev.code})`, `POST /vehiculos/${getSelectedVehicleId()}/movimiento`);
      ui.updateHttpStatus("Enviando POST...", ev.origen);
      ui.log("REST", `Solicitando ${ev.commandName} (#${ev.code}) a unidad #${getSelectedVehicleId()}...`, "info");
    } else if (ev.type === "REMOTE_ACCEPTED") {
      ui.updateHttpStatus(`HTTP 200 OK`, `${ev.response?.comando || ev.commandName} aceptado`);
      ui.log("REST", `HTTP 200 Aceptado: ${ev.response?.comando || ev.commandName} (#${ev.code})`, "success");
    } else if (ev.type === "REMOTE_ERROR") {
      ui.updateHttpStatus(`Error ${ev.error?.status || "RED"}`, ev.error?.message || "Fallo REST");
      ui.log("ERROR", `Fallo REST (${ev.commandName}): ${ev.error?.message}. Sistema DESARMADO.`, "error");
      ui.showAlert(`Error HTTP al enviar comando: ${ev.error?.message}. Se desarmó el envío por seguridad.`, "danger");
    } else if (ev.type === "CATALOG_BLOCKED") {
      ui.log("CATÁLOGO", ev.message, "warn");
    } else if (ev.type === "STALE_IGNORED") {
      ui.log("SEGURIDAD", ev.message, "warn");
    }
  },
});

function getEngineOptions() {
  return {
    mirrored,
    tiltDeadzoneDeg: Number(ui.dom.inputDeadzoneDeg?.value || CONFIG.GESTURE_DEFAULTS.tiltDeadzoneDeg),
    tiltHysteresisDeg: CONFIG.GESTURE_DEFAULTS.tiltHysteresisDeg,
    pinchThresholdRatio: CONFIG.GESTURE_DEFAULTS.pinchThresholdRatio,
  };
}

// =========================================================================
// CICLO PRINCIPAL DE VISIÓN POR COMPUTADORA (requestAnimationFrame)
// =========================================================================
function processLoop(nowMs) {
  if (!camera.active) return;
  rafId = requestAnimationFrame(processLoop);

  const minInterval = 1000 / CONFIG.GESTURE_DEFAULTS.maxInferenceFps;
  if (nowMs - lastInferenceMs < minInterval) return;
  lastInferenceMs = nowMs;

  camera.syncCanvasSize();
  const result = tracker.detectFrame(camera.video, nowMs);
  if (!result) return;

  lastHands = result.hands;
  tracker.drawLandmarks(camera.canvas, lastHands, mirrored);

  const prevGesture = lastEvaluation?.gesture || "NEUTRAL";
  const evaluation = evaluateHandsGesture(lastHands, calibration, getEngineOptions(), prevGesture);
  lastEvaluation = evaluation;

  fpsCounter += 1;
  if (nowMs - fpsLastMark >= 1000) {
    currentFps = fpsCounter;
    fpsCounter = 0;
    fpsLastMark = nowMs;
  }

  ui.updateHandsDisplay(evaluation, lastHands.length, currentFps);
  controller.actualizar(evaluation, nowMs);
}

async function iniciarCamaraYModelo() {
  try {
    ui.hideAlert();
    ui.setCameraStatus(false, "Cámara: Cargando MediaPipe...");
    ui.log("CV", `Inicializando MediaPipe Hand Landmarker v${CONFIG.MEDIAPIPE.VERSION} (numHands: 2)...`);
    await tracker.init();

    ui.log("CÁMARA", "Solicitando permiso de video local (sin audio)...");
    await camera.start();
    ui.setCameraStatus(true, "Cámara: Activa (Local)");
    controller.iniciar({ local: true });
    ui.log("CV", "Detección de 21 puntos por mano iniciada en MODO LOCAL.", "success");

    if (autoArmPending && apiAvailable && wsAvailable && api.getToken()) {
      autoArmPending = false;
      controller.armar();
      ui.showAlert(`Modo Probar listo: envío real ARMADO automáticamente hacia Unidad #${getSelectedVehicleId()}.`, "success");
    }

    lastInferenceMs = 0;
    fpsLastMark = performance.now();
    fpsCounter = 0;
    rafId = requestAnimationFrame(processLoop);
  } catch (err) {
    camera.stop();
    ui.setCameraStatus(false, "Cámara: Error");
    ui.showAlert(`No se pudo iniciar la cámara o MediaPipe: ${err.message}`, "danger");
    ui.log("ERROR", `Fallo de cámara/CV: ${err.message}`, "error");
  }
}

async function cerrarCamara(motivo = "Cámara cerrada por usuario") {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  const estabaArmado = controller.armed;
  await controller.desarmar(motivo, estabaArmado && apiAvailable);
  controller.running = false;
  camera.stop();
  lastHands = [];
  lastEvaluation = null;
  ui.setCameraStatus(false, "Cámara: Inactiva");
  ui.updateHandsDisplay({ gesture: "NO_HAND", heuristicScore: 0, reason: "Cámara detenida" }, 0, 0);
  ui.log("CÁMARA", `${motivo}. Tracks liberados.`, "warn");
}

// =========================================================================
// SALUD API AWS / RDS, CATÁLOGO REAL Y WEBSOCKET WSS
// =========================================================================
async function checkHealth() {
  try {
    const data = await api.getHealth();
    apiAvailable = data?.api === "ok";
    const rdsStatus = data?.base_de_datos === "ok" ? "ok" : data?.base_de_datos ? "error" : "unverified";
    ui.setApiAndRdsStatus({ apiOk: apiAvailable, rdsStatus });
  } catch {
    apiAvailable = false;
    ui.setApiAndRdsStatus({ apiOk: false, rdsStatus: "unverified" });
    if (controller.armed) {
      await controller.desarmar("API AWS no disponible", false);
      ui.showAlert("Se perdió comunicación con la API AWS. Envío desarmado automáticamente.", "danger");
    }
  }
}

async function sincronizarCatalogoYVehiculos() {
  if (!api.getToken()) return;
  try {
    const unidades = await api.getMisVehiculos();
    if (Array.isArray(unidades) && unidades.length > 0) {
      const currentId = getSelectedVehicleId();
      const exists = unidades.some((u) => Number(u.id_vehiculo) === currentId);
      const targetId = exists ? currentId : unidades[0].id_vehiculo;
      ui.setVehiclesOptions(unidades, targetId);
    }
  } catch (err) {
    ui.log("REST", `No se pudo listar Mis Vehículos: ${err.message}`, "warn");
  }

  await sincronizarCatalogoUnidad(getSelectedVehicleId());
}

async function sincronizarCatalogoUnidad(vehicleId) {
  if (!api.getToken()) return;
  try {
    const cmds = await api.getComandos(vehicleId);
    const activos = (cmds || []).filter((c) => c.activo).map((c) => Number(c.codigo));
    controller.setEnabledCatalogCodes(activos);
    if (ui.dom.txtCatalogoEstado) {
      ui.dom.txtCatalogoEstado.textContent = `Catálogo real RDS Unidad #${vehicleId}: códigos [${activos.join(", ")}]`;
    }
    ui.log("CATÁLOGO", `Sincronizado catálogo real de unidad #${vehicleId}: [${activos.join(", ")}]`, "success");
  } catch (err) {
    controller.setEnabledCatalogCodes(null);
    ui.log("CATÁLOGO", `Error al consultar catálogo unidad #${vehicleId}: ${err.message}`, "warn");
  }
}

function conectarWssUnidad() {
  const token = api.getToken();
  if (!token) {
    ws.disconnect("Sin sesión");
    return;
  }
  ws.connect({
    wsBaseUrl: api.getWsBaseUrl(),
    vehicleId: getSelectedVehicleId(),
    token,
  });
}

// =========================================================================
// EVENTOS DE INTERFAZ, SEGURIDAD Y TECLADO
// =========================================================================
function bindEvents() {
  ui.dom.btnIniciarCamara?.addEventListener("click", iniciarCamaraYModelo);
  ui.dom.btnCerrarCamara?.addEventListener("click", () => cerrarCamara("Cámara cerrada por usuario"));

  ui.dom.btnCalibrar?.addEventListener("click", () => {
    if (!lastHands.length) {
      ui.showAlert("Muestra tu mano neutral frente a la cámara para calibrar.", "warning");
      return;
    }
    calibration = buildNeutralCalibration(lastHands, mirrored);
    if (ui.dom.txtCalibracion) {
      ui.dom.txtCalibracion.textContent = `Calibrado: inclinación base ${calibration.neutralTiltDeg}°`;
    }
    ui.log("CALIBRACIÓN", `Centro neutral fijado en ${calibration.neutralTiltDeg}° (palma ${calibration.neutralPalmLength}).`, "success");
  });

  ui.dom.btnEspejo?.addEventListener("click", () => {
    mirrored = !mirrored;
    ui.dom.videoStage?.classList.toggle("mirrored", mirrored);
    ui.dom.btnEspejo.setAttribute("aria-pressed", String(mirrored));
    ui.dom.btnEspejo.textContent = mirrored ? "Espejo: Sí" : "Espejo: No";
    ui.log("CV", `Vista espejo ${mirrored ? "activada" : "desactivada"}.`);
  });

  ui.dom.btnModoLocal?.addEventListener("click", () => {
    controller.setModoLocal();
    ui.showAlert("Modo LOCAL activo: los gestos se simulan sin enviar órdenes a AWS.", "info");
  });

  ui.dom.btnArmarEnvio?.addEventListener("click", async () => {
    if (controller.armed) {
      await controller.desarmar("Desarmado manual por usuario", apiAvailable);
      return;
    }
    if (!camera.active) {
      ui.showAlert("Primero inicia la cámara para poder habilitar el envío.", "warning");
      return;
    }
    if (!api.getToken()) {
      ui.showAlert("Inicia sesión con tu cuenta de AWS antes de habilitar el envío real.", "warning");
      ui.authModal?.show();
      return;
    }
    if (!apiAvailable || !wsAvailable) {
      ui.showAlert("No se puede armar el envío real mientras API AWS o WSS no estén disponibles.", "danger");
      return;
    }
    controller.armar();
    ui.showAlert(`Envío real ARMADO hacia Unidad #${getSelectedVehicleId()} (sin hardware físico conectado).`, "success");
  });

  ui.dom.btnDetenerPrioritario?.addEventListener("click", () => {
    controller.detener("BOTON_DETENER_PRIORITARIO");
  });

  ui.dom.selectVehiculo?.addEventListener("change", async () => {
    const id = getSelectedVehicleId();
    if (controller.armed) {
      await controller.desarmar("Cambio de vehículo", apiAvailable);
    }
    await sincronizarCatalogoUnidad(id);
    conectarWssUnidad();
    ui.log("UNIDAD", `Vehículo seleccionado: Unidad #${id}.`);
  });

  ui.dom.inputConfirmMs?.addEventListener("change", () => {
    controller.setThresholds({ confirmHoldMs: Number(ui.dom.inputConfirmMs.value) });
  });

  ui.dom.inputLossMs?.addEventListener("change", () => {
    controller.setThresholds({ lossStopMs: Number(ui.dom.inputLossMs.value) });
  });

  ui.dom.btnLimpiarConsola?.addEventListener("click", () => ui.clearConsole());

  // Atajo de teclado para DETENER prioritario (Espacio o Escape)
  window.addEventListener("keydown", (e) => {
    const tag = e.target?.tagName?.toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.code === "Space" || e.code === "Escape") {
      e.preventDefault();
      controller.detener(`TECLADO_${e.code.toUpperCase()}`);
    }
  });

  // Seguridad al ocultar pestaña: desarmar e intentar STOP si hay canal REST
  document.addEventListener("visibilitychange", async () => {
    if (document.hidden && controller.armed) {
      await controller.desarmar("Pestaña oculta (seguridad)", apiAvailable);
      ui.showAlert("La pestaña se ocultó: el envío se desarmó automáticamente por seguridad.", "warning");
    }
  });

  // Autenticación AWS
  ui.dom.btnAuthModal?.addEventListener("click", async () => {
    if (api.getToken()) {
      await controller.desarmar("Cierre de sesión", apiAvailable);
      ws.disconnect("Logout");
      await api.logout();
      ui.setAuthUser(null);
      ui.log("AUTH", "Sesión cerrada y canal WSS desconectado.", "warn");
    } else {
      if (ui.dom.authApiUrl) ui.dom.authApiUrl.value = api.baseUrl;
      ui.dom.authErrorAlert?.classList.add("d-none");
      ui.authModal?.show();
    }
  });

  ui.dom.formAuth?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const correo = ui.dom.authCorreo?.value.trim();
    const password = ui.dom.authPassword?.value;
    const apiUrl = ui.dom.authApiUrl?.value.trim();
    if (apiUrl) api.setBaseUrl(apiUrl);

    try {
      ui.dom.authErrorAlert?.classList.add("d-none");
      const res = await api.login(correo, password);
      ui.authModal?.hide();
      ui.dom.formAuth.reset();
      ui.setAuthUser(res.usuario);
      ui.log("AUTH", `Autenticado como ${res.usuario.correo} (${res.usuario.rol}).`, "success");
      await checkHealth();
      await sincronizarCatalogoYVehiculos();
      conectarWssUnidad();
    } catch (err) {
      if (ui.dom.authErrorAlert) {
        ui.dom.authErrorAlert.textContent = err.message;
        ui.dom.authErrorAlert.classList.remove("d-none");
      }
      ui.log("AUTH", `Error de login: ${err.message}`, "error");
    }
  });

  // Botón rápido "Probar": inicia sesión de demostración, conecta WSS, prende cámara y arma envío automático
  const ejecutarPruebaRapida = async () => {
    try {
      ui.hideAlert();
      ui.authModal?.hide();
      autoArmPending = true;

      if (!api.getToken()) {
        const res = await api.login("cliente1@gmail.com", "Cliente123!");
        ui.setAuthUser(res.usuario);
        ui.log("PROBAR", `Sesión rápida iniciada (${res.usuario.correo}).`, "success");
      }

      await checkHealth();
      await sincronizarCatalogoYVehiculos();
      conectarWssUnidad();

      if (!camera.active) {
        await iniciarCamaraYModelo();
      } else if (apiAvailable && wsAvailable) {
        autoArmPending = false;
        controller.armar();
        ui.showAlert(`Modo Probar listo: envío real ARMADO hacia Unidad #${getSelectedVehicleId()}.`, "success");
      }
    } catch (err) {
      autoArmPending = false;
      ui.showAlert(`Error en acceso rápido Probar: ${err.message}`, "danger");
      ui.log("ERROR", `Probar falló: ${err.message}`, "error");
    }
  };

  ui.dom.btnProbarRapido?.addEventListener("click", ejecutarPruebaRapida);
  ui.dom.btnProbarModal?.addEventListener("click", ejecutarPruebaRapida);

  // Eventos WSS
  ws.onStatusChange(async (status, detail) => {
    wsAvailable = status === WsStatus.ONLINE;
    ui.setWsStatus(status);
    if (detail) ui.log("WSS", `${status}: ${detail}`, status === WsStatus.ONLINE ? "success" : "warn");

    if (status === WsStatus.ONLINE && autoArmPending && camera.active && apiAvailable) {
      autoArmPending = false;
      controller.armar();
      ui.showAlert(`Modo Probar listo: envío real ARMADO automáticamente hacia Unidad #${getSelectedVehicleId()}.`, "success");
    }

    if (status !== WsStatus.ONLINE && controller.armed) {
      await controller.desarmar("Desconexión WSS", apiAvailable);
      ui.showAlert("Canal WSS desconectado: se desarmó el envío real y se exige rearme manual.", "danger");
    }
  });

  ws.onMessage((msg) => {
    const evento = msg.evento || "EVENTO_WSS";
    const comando = msg.comando || msg.estado?.comando || "—";
    const codigo = msg.codigo ?? msg.estado?.codigo ?? "—";
    const hora = msg.timestamp ? new Date(msg.timestamp).toLocaleTimeString() : new Date().toLocaleTimeString();

    ui.updateWsEvent(
      `${evento}: ${comando} (#${codigo})`,
      `Unidad #${msg.id_vehiculo} · ${hora} (evento servidor ≠ físico)`
    );
    ui.log("WSS", `Recibido ${evento} · Unidad #${msg.id_vehiculo} · ${comando} (#${codigo}) [${msg.origen || "AWS"}]`, "success");
  });
}

// =========================================================================
// ARRANQUE INICIAL (SIEMPRE DESARMADO Y EN MODO LOCAL)
// =========================================================================
async function bootstrap() {
  bindEvents();
  ui.setSystemState(controller.state, false);
  ui.log("SISTEMA", "Laboratorio CV IoT iniciado en modo DESARMADO / LOCAL.", "info");

  await checkHealth();
  setInterval(checkHealth, CONFIG.NETWORK.HEALTH_POLL_MS);

  const storedUser = api.getStoredUser();
  if (api.getToken() && storedUser) {
    try {
      const me = await api.getMe();
      ui.setAuthUser(me);
      await sincronizarCatalogoYVehiculos();
      conectarWssUnidad();
    } catch {
      api.clearSession();
      ui.setAuthUser(null);
    }
  }
}

bootstrap();
