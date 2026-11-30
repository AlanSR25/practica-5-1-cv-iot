/**
 * command-controller.js - Controlador determinista de seguridad, filtro temporal y arbitraje.
 * SIN dependencias de DOM ni de red directa (usa commandAdapter inyectable).
 * Listo para reutilizarse dentro de la aplicación CONTROL (4.1) en etapas posteriores.
 */

export const SystemState = {
  DESARMADO: "DESARMADO",
  LOCAL: "LOCAL",
  ARMADO: "ARMADO",
  ENVIANDO: "ENVIANDO",
  ERROR: "ERROR",
};

export class CommandController {
  constructor({
    confirmHoldMs = 250,
    lossStopMs = 200,
    gestureToCode = {},
    commandAdapter = null,
    onStateChange = null,
    onCommandEvent = null,
  } = {}) {
    this.confirmHoldMs = confirmHoldMs;
    this.lossStopMs = lossStopMs;
    this.gestureToCode = { ...gestureToCode };
    this.commandAdapter = commandAdapter;
    this.onStateChange = onStateChange;
    this.onCommandEvent = onCommandEvent;

    this.state = SystemState.DESARMADO;
    this.running = false;
    this.armed = false; // false = modo local / simulación, true = envío real habilitado
    this.activeCommand = "DETENER";

    // Estado de filtro temporal
    this.candidateGesture = null;
    this.candidateSinceMs = 0;
    this.lossSinceMs = null;

    // Control de concurrencia: cualquier STOP incrementa requestEpoch e invalida respuestas tardías
    this.requestEpoch = 0;
    this.inFlight = false;
    this.enabledCodes = null; // Set<number> opcional sincronizado con catálogo real de RDS
  }

  setThresholds({ confirmHoldMs, lossStopMs } = {}) {
    if (Number.isFinite(confirmHoldMs)) this.confirmHoldMs = Math.max(50, confirmHoldMs);
    if (Number.isFinite(lossStopMs)) this.lossStopMs = Math.max(50, lossStopMs);
  }

  setEnabledCatalogCodes(codes) {
    if (Array.isArray(codes) && codes.length > 0) {
      this.enabledCodes = new Set(codes.map(Number));
    } else {
      this.enabledCodes = null;
    }
  }

  _setState(newState, detail = "") {
    if (this.state !== newState) {
      this.state = newState;
      this.onStateChange?.(newState, detail);
    }
  }

  iniciar({ local = true } = {}) {
    this.running = true;
    this.armed = !local;
    this.candidateGesture = null;
    this.candidateSinceMs = 0;
    this.lossSinceMs = null;
    this._setState(local ? SystemState.LOCAL : SystemState.ARMADO, local ? "Modo simulación local" : "Envío real armado");
  }

  setModoLocal() {
    this.armed = false;
    this.requestEpoch += 1;
    this.candidateGesture = null;
    this.lossSinceMs = null;
    this._setState(this.running ? SystemState.LOCAL : SystemState.DESARMADO, "Cambio a modo local");
  }

  armar() {
    if (!this.running) {
      throw new Error("Inicia la cámara antes de habilitar el envío real.");
    }
    this.armed = true;
    this.candidateGesture = null;
    this.lossSinceMs = null;
    this.activeCommand = "DETENER";
    this._setState(SystemState.ARMADO, "Envío real habilitado");
  }

  async desarmar(motivo = "Desarmado de seguridad", intentarStopRemoto = false) {
    const estabaArmado = this.armed;
    this.armed = false;
    this.requestEpoch += 1; // Invalida cualquier respuesta HTTP tardía
    this.candidateGesture = null;
    this.lossSinceMs = null;
    this.activeCommand = "DETENER";

    if (estabaArmado && intentarStopRemoto && this.commandAdapter) {
      try {
        await this._emitCommand("DETENER", `SAFETY_STOP:${motivo}`, { forceRemote: true, force: true });
      } catch {
        // No prometer éxito si no hay red
      }
    }

    this._setState(SystemState.DESARMADO, motivo);
  }

  async detener(origen = "BOTON_DETENER_PRIORITARIO", { keepMode = true } = {}) {
    this.requestEpoch += 1; // Invalida peticiones previas en vuelo
    this.candidateGesture = null;
    this.lossSinceMs = null;
    await this._emitCommand("DETENER", origen, { force: true });
    if (!keepMode) {
      this.running = false;
      this.armed = false;
      this._setState(SystemState.DESARMADO, origen);
    } else if (this.running) {
      this._setState(this.armed ? SystemState.ARMADO : SystemState.LOCAL, "Detenido por seguridad");
    }
  }

  /**
   * Evalúa el resultado del motor puro de gestos en el instante nowMs.
   * Aplica: prioridad inmediata de STOP, conflicto -> STOP, pérdida/ambigüedad 200ms -> STOP,
   * estabilidad 250ms y bloqueo de envíos duplicados.
   */
  actualizar(evaluation, nowMs = Date.now()) {
    if (!this.running || !evaluation) return null;

    const { gesture, immediateStop, conflict, reason } = evaluation;

    // 1. Prioridad inmediata: ambos puños o conflicto simultáneo -> DETENER sin esperar
    if (immediateStop || conflict) {
      this.candidateGesture = null;
      this.lossSinceMs = null;
      if (this.activeCommand !== "DETENER") {
        this._emitCommand("DETENER", conflict ? "CV_CONFLICTO_MANOS" : "CV_AMBOS_PUNOS", { force: true });
        return { action: "IMMEDIATE_STOP", command: "DETENER", reason };
      }
      return { action: "HOLD_STOP", command: "DETENER", reason };
    }

    // 2. Pérdida de seguimiento, neutral o gesto ambiguo -> esperar lossStopMs (200 ms) y emitir DETENER
    if (gesture === "NO_HAND" || gesture === "AMBIGUOUS" || gesture === "NEUTRAL") {
      this.candidateGesture = null;
      if (this.activeCommand !== "DETENER") {
        if (this.lossSinceMs === null) {
          this.lossSinceMs = nowMs;
        } else if (nowMs - this.lossSinceMs >= this.lossStopMs) {
          this.lossSinceMs = null;
          this._emitCommand("DETENER", `CV_${gesture}_TIMEOUT`, { force: true });
          return { action: "LOSS_STOP", command: "DETENER", reason };
        }
      }
      return { action: "WAITING_LOSS", command: this.activeCommand, reason };
    }

    // 3. Gesto válido: resetear temporizador de pérdida y aplicar filtro de estabilidad (250 ms)
    this.lossSinceMs = null;
    if (gesture !== this.candidateGesture) {
      this.candidateGesture = gesture;
      this.candidateSinceMs = nowMs;
      return { action: "DEBOUNCING", candidate: gesture, elapsedMs: 0 };
    }

    const elapsedMs = nowMs - this.candidateSinceMs;
    if (elapsedMs < this.confirmHoldMs) {
      return { action: "DEBOUNCING", candidate: gesture, elapsedMs };
    }

    // 4. Transición estable confirmada: bloquear duplicados si ya es el comando activo
    if (gesture === this.activeCommand) {
      return { action: "DUPLICATE_BLOCKED", command: gesture };
    }

    this._emitCommand(gesture, `CV_GESTO_${gesture}`);
    return { action: "TRANSITION_EMITTED", command: gesture };
  }

  async _emitCommand(commandName, origen, { force = false, forceRemote = false } = {}) {
    const code = this.gestureToCode[commandName];
    if (!code) return;

    // Validar contra catálogo real habilitado en RDS (excepto DETENER 9 que siempre es válido)
    if (code !== 9 && this.enabledCodes && !this.enabledCodes.has(code)) {
      this.onCommandEvent?.({
        type: "CATALOG_BLOCKED",
        commandName,
        code,
        origen,
        message: `Comando ${commandName} (#${code}) no está habilitado en el catálogo de esta unidad.`,
      });
      return;
    }

    if (!force && commandName === this.activeCommand) return;
    this.activeCommand = commandName;

    // Modo LOCAL (simulación sin enviar HTTP)
    const shouldSendRemote = forceRemote || this.armed;
    if (!shouldSendRemote || !this.commandAdapter) {
      this.onCommandEvent?.({
        type: "LOCAL_SIMULATED",
        commandName,
        code,
        origen,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    // Envío remoto vía adaptador REST (sin ráfagas; guarda epoch para ignorar tardías tras STOP)
    const epochAtSend = this.requestEpoch;
    this.inFlight = true;
    this._setState(SystemState.ENVIANDO, `Enviando ${commandName} (#${code})`);

    this.onCommandEvent?.({
      type: "REMOTE_REQUESTED",
      commandName,
      code,
      origen,
      timestamp: new Date().toISOString(),
    });

    try {
      const response = await this.commandAdapter.sendCommand(code, origen);
      // Si ocurrió un STOP o desarme mientras viajaba la petición, ignorar respuesta tardía
      if (epochAtSend !== this.requestEpoch) {
        this.onCommandEvent?.({
          type: "STALE_IGNORED",
          commandName,
          code,
          origen,
          message: "Respuesta HTTP tardía ignorada tras DETENER/desarme.",
        });
        return;
      }

      this.onCommandEvent?.({
        type: "REMOTE_ACCEPTED",
        commandName,
        code,
        origen,
        response,
        timestamp: new Date().toISOString(),
      });

      if (this.armed) {
        this._setState(SystemState.ARMADO, `HTTP 200 (${commandName})`);
      }
    } catch (err) {
      if (epochAtSend !== this.requestEpoch) return;
      // Ante fallo HTTP en modo armado: desarmar inmediatamente y exigir rearme manual
      this.armed = false;
      this.activeCommand = "DETENER";
      this._setState(SystemState.ERROR, err?.message || "Error HTTP");
      this.onCommandEvent?.({
        type: "REMOTE_ERROR",
        commandName,
        code,
        origen,
        error: err,
        timestamp: new Date().toISOString(),
      });
    } finally {
      this.inFlight = false;
    }
  }
}
