import { createAudioPlayer, setAudioModeAsync } from "expo-audio";
import { NativeModules, Platform, Vibration } from "react-native";

const nativo = NativeModules.DoctaOverlay;
let pulso = null;
let reproductor = null;

function alarmaIphone() {
  if (pulso) return;
  if (!reproductor) {
    reproductor = createAudioPlayer(require("../assets/alarma-hombre-vivo.wav"));
    reproductor.loop = true;
  }
  setAudioModeAsync({
    playsInSilentMode: true,
    interruptionMode: "doNotMix",
  }).catch(() => {});
  reproductor.seekTo(0).catch(() => {});
  reproductor.play();
  Vibration.vibrate();
  pulso = setInterval(() => Vibration.vibrate(), 1000);
}

export async function puedeSobreOtrasApps() {
  if (Platform.OS !== "android" || !nativo?.puede) return false;
  return Boolean(await nativo.puede().catch(() => false));
}

/** Lo abre el vigilador. No se muestra solo al iniciar. */
export function pedirSobreOtrasApps() {
  if (Platform.OS !== "android" || !nativo?.abrirAjustes) return;
  nativo.abrirAjustes();
}

/** Android 14+: permiso de notificación a pantalla completa. */
export async function puedePantallaCompleta() {
  if (Platform.OS !== "android") return false;
  if (!nativo?.puedePantallaCompleta) return true;
  return Boolean(await nativo.puedePantallaCompleta().catch(() => false));
}

/** Deja la app en segundo plano sin cerrar la sesión ni el escritorio. */
export function minimizarApp() {
  if (Platform.OS !== "android" || !nativo?.minimizar) return;
  nativo.minimizar();
}

export function pedirPantallaCompleta() {
  if (Platform.OS !== "android" || !nativo?.pedirPantallaCompleta) return;
  nativo.pedirPantallaCompleta();
}

/**
 * Alarma continua nativa (Foreground Service + WakeLock + MediaPlayer).
 * No usa setInterval de JS: sigue con la pantalla apagada.
 */
export function sonarAlarma() {
  if (Platform.OS === "ios") {
    alarmaIphone();
    return;
  }
  if (Platform.OS === "android" && nativo?.sonar) {
    nativo.sonar();
  }
}

export function callarAlarma() {
  if (nativo?.callar) nativo.callar();
  Vibration.cancel();
  if (pulso) {
    clearInterval(pulso);
    pulso = null;
  }
  if (reproductor) reproductor.pause();
}

export function cancelarNotificacionAviso() {
  if (nativo?.cancelarAviso) nativo.cancelarAviso();
}
