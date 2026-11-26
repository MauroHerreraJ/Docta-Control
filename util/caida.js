// Import directo: el barrel de expo-sensors carga Pedometer y exige el nativo.
import Accelerometer from "expo-sensors/build/Accelerometer";
import { AppState, Platform } from "react-native";
import { duranteSalidaExterna } from "./pausaApp";
import { avisoEstaAbierto, dispararHombreVivoPorCaida } from "./push";

/** Muestreo ~20 Hz (bajo el tope de Android 12). */
const INTERVALO_MS = 50;
/** Caída libre: magnitud en g. */
const G_LIBRE = 0.4;
/** Impacto tras la caída libre. */
const G_IMPACTO = 2.8;
const LIBRE_MIN_MS = 80;
const IMPACTO_VENTANA_MS = 700;
/** Evita disparar de nuevo seguido. */
const COOLDOWN_MS = 2 * 60 * 1000;

let sub = null;
let appSub = null;
let tokenSesion = "";
let ultimoDisparo = 0;
let disparando = false;
let libreDesde = 0;
let esperandoImpactoHasta = 0;

function magnitud(x, y, z) {
  return Math.sqrt(x * x + y * y + z * z);
}

function resetVentana() {
  libreDesde = 0;
  esperandoImpactoHasta = 0;
}

async function onCaida() {
  if (disparando) return;
  if (avisoEstaAbierto()) return;
  const ahora = Date.now();
  if (ahora - ultimoDisparo < COOLDOWN_MS) return;
  ultimoDisparo = ahora;
  disparando = true;
  resetVentana();
  try {
    await dispararHombreVivoPorCaida(tokenSesion);
  } catch (err) {
    console.log(`[caida] ${err?.message || err}`);
  } finally {
    disparando = false;
  }
}

function onSample({ x, y, z }) {
  if (!tokenSesion || disparando || avisoEstaAbierto()) return;
  const g = magnitud(Number(x) || 0, Number(y) || 0, Number(z) || 0);
  const ahora = Date.now();

  if (esperandoImpactoHasta && ahora <= esperandoImpactoHasta) {
    if (g >= G_IMPACTO) {
      esperandoImpactoHasta = 0;
      onCaida();
    }
    return;
  }
  if (esperandoImpactoHasta && ahora > esperandoImpactoHasta) {
    resetVentana();
  }

  if (g < G_LIBRE) {
    if (!libreDesde) libreDesde = ahora;
    else if (ahora - libreDesde >= LIBRE_MIN_MS) {
      esperandoImpactoHasta = ahora + IMPACTO_VENTANA_MS;
      libreDesde = 0;
    }
    return;
  }
  libreDesde = 0;
}

async function suscribirSensor() {
  if (sub) return;
  const ok = await Accelerometer.isAvailableAsync().catch(() => false);
  if (!ok) {
    console.log("[caida] acelerómetro no disponible");
    return;
  }
  if (Platform.OS === "ios") {
    const perm = await duranteSalidaExterna(() =>
      Accelerometer.requestPermissionsAsync().catch(() => null),
    );
    if (perm && perm.granted === false) {
      console.log("[caida] sin permiso de movimiento");
      return;
    }
  }
  Accelerometer.setUpdateInterval(INTERVALO_MS);
  sub = Accelerometer.addListener(onSample);
}

function soltarSensor() {
  if (sub) {
    sub.remove();
    sub = null;
  }
  resetVentana();
}

/**
 * Arranca la detección mientras hay sesión de vigilador.
 * Solo dispara si hay turno en curso (lo valida el servidor).
 */
export async function iniciarDeteccionCaida(token) {
  const sesion = String(token || "").trim();
  if (!sesion) return;
  tokenSesion = sesion;
  if (!appSub) {
    appSub = AppState.addEventListener("change", (estado) => {
      if (!tokenSesion) return;
      if (estado === "active") suscribirSensor().catch(() => {});
      else soltarSensor();
    });
  }
  if (AppState.currentState === "active") {
    await suscribirSensor();
  }
}

export function pararDeteccionCaida() {
  tokenSesion = "";
  disparando = false;
  ultimoDisparo = 0;
  soltarSensor();
  if (appSub) {
    appSub.remove();
    appSub = null;
  }
}
