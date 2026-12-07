/**
 * ui.js - Capa de presentación segura y accesible.
 * Utiliza exclusivamente textContent para cualquier dato remoto (prevención XSS).
 */

import { SystemState } from "./command-controller.js";
import { WsStatus } from "./ws-client.js";

const MAX_CONSOLE_LINES = 60;

export class CvUiManager {
  constructor() {
    this.dom = {
      alertFeedback: document.getElementById("alertFeedback"),
      badgeCamara: document.getElementById("badgeCamara"),
      badgeWs: document.getElementById("badgeWs"),
      badgeApi: document.getElementById("badgeApi"),
      badgeRds: document.getElementById("badgeRds"),
      badgeEstadoSistema: document.getElementById("badgeEstadoSistema"),
      badgeModoOperacion: document.getElementById("badgeModoOperacion"),
      badgeManosDetectadas: document.getElementById("badgeManosDetectadas"),
      badgeFps: document.getElementById("badgeFps"),

      videoStage: document.getElementById("videoStage"),
      videoPlaceholder: document.getElementById("videoPlaceholder"),
      labelManoIzq: document.getElementById("labelManoIzq"),
      labelManoDer: document.getElementById("labelManoDer"),

      btnIniciarCamara: document.getElementById("btnIniciarCamara"),
      btnCerrarCamara: document.getElementById("btnCerrarCamara"),
      btnCalibrar: document.getElementById("btnCalibrar"),
      btnEspejo: document.getElementById("btnEspejo"),
      btnModoLocal: document.getElementById("btnModoLocal"),
      btnArmarEnvio: document.getElementById("btnArmarEnvio"),
      btnDetenerPrioritario: document.getElementById("btnDetenerPrioritario"),
      selectVehiculo: document.getElementById("selectVehiculo"),

      telGesto: document.getElementById("telGesto"),
      telScore: document.getElementById("telScore"),
      telSolicitado: document.getElementById("telSolicitado"),
      telSolicitadoMeta: document.getElementById("telSolicitadoMeta"),
      telHttp: document.getElementById("telHttp"),
      telHttpMeta: document.getElementById("telHttpMeta"),
      telWs: document.getElementById("telWs"),
      telWsMeta: document.getElementById("telWsMeta"),

      txtCalibracion: document.getElementById("txtCalibracion"),
      txtCatalogoEstado: document.getElementById("txtCatalogoEstado"),
      txtNotaSeguridad: document.getElementById("txtNotaSeguridad"),
      inputConfirmMs: document.getElementById("inputConfirmMs"),
      inputLossMs: document.getElementById("inputLossMs"),
      inputDeadzoneDeg: document.getElementById("inputDeadzoneDeg"),

      consoleBox: document.getElementById("consoleBox"),
      btnLimpiarConsola: document.getElementById("btnLimpiarConsola"),

      btnAuthModal: document.getElementById("btnAuthModal"),
      btnAuthLabel: document.getElementById("btnAuthLabel"),
      btnProbarRapido: document.getElementById("btnProbarRapido"),
      btnProbarModal: document.getElementById("btnProbarModal"),
      gestureGuideGrid: document.getElementById("gestureGuideGrid"),
      modalAuthEl: document.getElementById("modalAuth"),
      formAuth: document.getElementById("formAuth"),
      authCorreo: document.getElementById("authCorreo"),
      authPassword: document.getElementById("authPassword"),
      authApiUrl: document.getElementById("authApiUrl"),
      authErrorAlert: document.getElementById("authErrorAlert"),
    };

    this.authModal =
      this.dom.modalAuthEl && window.bootstrap?.Modal
        ? new window.bootstrap.Modal(this.dom.modalAuthEl)
        : null;
  }

  showAlert(message, type = "info") {
    const el = this.dom.alertFeedback;
    if (!el) return;
    el.className = `alert alert-${type} py-2 small mb-3`;
    el.textContent = message;
    el.classList.remove("d-none");
  }

  hideAlert() {
    this.dom.alertFeedback?.classList.add("d-none");
  }

  log(category, message, level = "info") {
    const box = this.dom.consoleBox;
    if (!box) return;
    const now = new Date();
    const hhmmss = now.toTimeString().slice(0, 8);

    const line = document.createElement("div");
    line.className = "console-line";

    const colorClass =
      level === "error"
        ? "text-danger"
        : level === "warn"
        ? "text-warning"
        : level === "success"
        ? "text-success"
        : "text-info";

    const timeSpan = document.createElement("span");
    timeSpan.className = "text-secondary me-2";
    timeSpan.textContent = `[${hhmmss}]`;

    const catSpan = document.createElement("span");
    catSpan.className = `${colorClass} fw-bold me-2`;
    catSpan.textContent = `[${category}]`;

    const msgSpan = document.createElement("span");
    msgSpan.className = "text-light";
    msgSpan.textContent = String(message);

    line.append(timeSpan, catSpan, msgSpan);
    box.prepend(line);

    while (box.children.length > MAX_CONSOLE_LINES) {
      box.removeChild(box.lastElementChild);
    }
  }

  clearConsole() {
    if (this.dom.consoleBox) this.dom.consoleBox.textContent = "";
  }

  setCameraStatus(active, label = "") {
    if (this.dom.badgeCamara) {
      this.dom.badgeCamara.className = active ? "badge bg-success" : "badge bg-secondary";
      this.dom.badgeCamara.textContent = label || (active ? "Cámara: Activa" : "Cámara: Inactiva");
    }
    this.dom.videoPlaceholder?.classList.toggle("d-none", active);
    if (this.dom.btnIniciarCamara) this.dom.btnIniciarCamara.disabled = active;
    if (this.dom.btnCerrarCamara) this.dom.btnCerrarCamara.disabled = !active;
    if (this.dom.btnCalibrar) this.dom.btnCalibrar.disabled = !active;
  }

  setApiAndRdsStatus({ apiOk, rdsStatus }) {
    if (this.dom.badgeApi) {
      this.dom.badgeApi.className = apiOk ? "badge bg-success" : "badge bg-danger";
      this.dom.badgeApi.textContent = apiOk ? "API AWS: Disponible" : "API AWS: No disponible";
    }
    if (this.dom.badgeRds) {
      if (rdsStatus === "ok") {
        this.dom.badgeRds.className = "badge bg-success";
        this.dom.badgeRds.textContent = "RDS: Disponible";
      } else if (rdsStatus === "error") {
        this.dom.badgeRds.className = "badge bg-danger";
        this.dom.badgeRds.textContent = "RDS: No disponible";
      } else {
        this.dom.badgeRds.className = "badge bg-secondary";
        this.dom.badgeRds.textContent = "RDS: Sin verificar";
      }
    }
  }

  setWsStatus(status) {
    if (!this.dom.badgeWs) return;
    if (status === WsStatus.ONLINE) {
      this.dom.badgeWs.className = "badge bg-success";
      this.dom.badgeWs.textContent = "WSS: Conectado";
    } else if (status === WsStatus.CONNECTING) {
      this.dom.badgeWs.className = "badge bg-warning text-dark";
      this.dom.badgeWs.textContent = "WSS: Reconectando";
    } else if (status === WsStatus.ERROR) {
      this.dom.badgeWs.className = "badge bg-danger";
      this.dom.badgeWs.textContent = "WSS: Error";
    } else {
      this.dom.badgeWs.className = "badge bg-secondary";
      this.dom.badgeWs.textContent = "WSS: Desconectado";
    }
  }

  setSystemState(state, armed) {
    if (this.dom.badgeEstadoSistema) {
      const map = {
        [SystemState.DESARMADO]: "state-pill bg-secondary text-white",
        [SystemState.LOCAL]: "state-pill bg-info text-dark",
        [SystemState.ARMADO]: "state-pill bg-success text-white",
        [SystemState.ENVIANDO]: "state-pill bg-primary text-white",
        [SystemState.ERROR]: "state-pill bg-danger text-white",
      };
      this.dom.badgeEstadoSistema.className = map[state] || "state-pill bg-secondary text-white";
      this.dom.badgeEstadoSistema.textContent = state;
    }

    if (this.dom.badgeModoOperacion) {
      this.dom.badgeModoOperacion.className = armed ? "badge bg-danger" : "badge bg-info text-dark";
      this.dom.badgeModoOperacion.textContent = armed ? "ENVÍO REAL ARMADO (AWS)" : "MODO LOCAL (Simulación)";
    }

    if (this.dom.btnModoLocal && this.dom.btnArmarEnvio) {
      this.dom.btnModoLocal.className = armed ? "btn btn-sm btn-outline-info w-100" : "btn btn-sm btn-info w-100 fw-semibold";
      this.dom.btnArmarEnvio.className = armed
        ? "btn btn-sm btn-success w-100 fw-semibold"
        : "btn btn-sm btn-outline-success w-100 fw-semibold";
      this.dom.btnArmarEnvio.textContent = armed ? "Envío Armado (Desarmar)" : "Habilitar Envío";
    }
  }

  setAuthUser(user) {
    if (!this.dom.btnAuthLabel || !this.dom.btnAuthModal) return;
    if (user) {
      this.dom.btnAuthLabel.textContent = `Salir (${user.rol})`;
      this.dom.btnAuthModal.className = "btn btn-sm btn-outline-danger";
    } else {
      this.dom.btnAuthLabel.textContent = "Iniciar Sesión";
      this.dom.btnAuthModal.className = "btn btn-sm btn-outline-info";
    }
  }

  setVehiclesOptions(unidades, selectedId) {
    const sel = this.dom.selectVehiculo;
    if (!sel || !Array.isArray(unidades) || unidades.length === 0) return;
    sel.textContent = "";
    unidades.forEach((u) => {
      const opt = document.createElement("option");
      opt.value = String(u.id_vehiculo);
      opt.textContent = `Unidad #${u.id_vehiculo} · ${u.nombre} (${u.estado_comercial || "Activa"})`;
      if (Number(u.id_vehiculo) === Number(selectedId)) opt.selected = true;
      sel.appendChild(opt);
    });
  }

  updateHandsDisplay(evaluation, handsCount, fps) {
    if (this.dom.badgeManosDetectadas) {
      this.dom.badgeManosDetectadas.textContent = `Manos: ${handsCount} / 2`;
    }
    if (this.dom.badgeFps) {
      this.dom.badgeFps.textContent = `${fps} FPS`;
    }
    if (this.dom.labelManoIzq) {
      this.dom.labelManoIzq.textContent = evaluation?.left
        ? `Izquierda: ${evaluation.left.gesture} (${evaluation.left.geometry.tiltDeg}°)`
        : "Izquierda: —";
    }
    if (this.dom.labelManoDer) {
      this.dom.labelManoDer.textContent = evaluation?.right
        ? `Derecha: ${evaluation.right.gesture} (pinza ${evaluation.right.geometry.pinchRatio})`
        : "Derecha: —";
    }
    if (this.dom.telGesto) {
      this.dom.telGesto.textContent = evaluation?.gesture || "NO_HAND";
    }
    if (this.dom.telScore) {
      this.dom.telScore.textContent = `Score heurístico: ${evaluation?.heuristicScore ?? 0}% · ${evaluation?.reason || ""}`;
    }
    if (this.dom.gestureGuideGrid) {
      const activeGesture = evaluation?.gesture || "";
      this.dom.gestureGuideGrid.querySelectorAll(".gesture-card").forEach((card) => {
        const g = card.dataset.gesture;
        card.classList.toggle("active", g === activeGesture && activeGesture !== "DETENER");
        card.classList.toggle("active-stop", g === "DETENER" && (activeGesture === "DETENER" || activeGesture === "CONFLICT"));
      });
    }
  }

  updateRequestedCommand(text, meta) {
    if (this.dom.telSolicitado) this.dom.telSolicitado.textContent = text;
    if (this.dom.telSolicitadoMeta) this.dom.telSolicitadoMeta.textContent = meta;
  }

  updateHttpStatus(text, meta) {
    if (this.dom.telHttp) this.dom.telHttp.textContent = text;
    if (this.dom.telHttpMeta) this.dom.telHttpMeta.textContent = meta;
  }

  updateWsEvent(text, meta) {
    if (this.dom.telWs) this.dom.telWs.textContent = text;
    if (this.dom.telWsMeta) this.dom.telWsMeta.textContent = meta;
  }
}
