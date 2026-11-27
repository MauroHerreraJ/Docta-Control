import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import { AppState, DeviceEventEmitter, Linking, Platform } from "react-native";
import { despertarConsulta, ordenCerrarApp } from "./fondo";
import { duranteSalidaExterna } from "./pausaApp";
import { cargarAlarmaConfig, leerAlarmaConfig, patronVibracion } from "./alarmaConfig";
import { callarAlarma, cancelarNotificacionAviso, sonarAlarma } from "./overlay";
import {
  confirmarPushRecibido,
  informarHombreVivo,
  reconocerPush,
  registrarTokenPush,
  restaurarSesion,
} from "./sesion";

export const TAREA_PUSH = "docta5-push";
/** Canal v2: MAX, lockscreen, vibración. Nuevo id = Android aplica config nueva. */
const CANAL_AVISO = "aviso-alarma-v2";
/** Un solo aviso en bandeja: siempre el mismo id (reemplaza, no apila). */
const NOTIF_AVISO_ID = "docta-aviso-unico";

const estado = { listo: false, error: "", sonido: "default" };
const oyentes = new Set();
const avisoOyentes = new Set();
let aviso = { abierto: false, id: 0, hasta: 0, tipo: "", clientId: "", programaId: "" };
const reportados = new Set();
/** Eventos ya reconocidos/cerrados: no se vuelven a abrir por sticky ni al volver a la app. */
const resueltos = new Set();
let bloqueoSinIdTipo = "";
let bloqueoSinIdHasta = 0;
let notifLocalId = null;
let notifEnCurso = null;

/** Espera "Acá estoy". Tope de seguridad 30 s. */
const AVISO_HASTA_ACK = true;
const AVISO_SEGURIDAD_MS = 30 * 1000;

function marcarResuelto(datos) {
  const tipo = String(datos?.tipo || "");
  const id = String(datos?.clientId || "").trim();
  if (id) {
    resueltos.add(`${tipo}:${id}`);
    return;
  }
  // aviso-panel no trae id: bloquear reapertura sticky un rato.
  bloqueoSinIdTipo = tipo;
  bloqueoSinIdHasta = Date.now() + 2 * 1000;
}

function yaResuelto(datos) {
  const tipo = String(datos?.tipo || "");
  const id = String(datos?.clientId || "").trim();
  if (id) return resueltos.has(`${tipo}:${id}`);
  return Boolean(tipo && tipo === bloqueoSinIdTipo && Date.now() < bloqueoSinIdHasta);
}

function publicar(parcial) {
  Object.assign(estado, parcial);
  const copia = { ...estado };
  for (const fn of oyentes) fn(copia);
}

export function leerPush() {
  return { ...estado };
}

export function escucharPush(fn) {
  oyentes.add(fn);
  fn(leerPush());
  return () => oyentes.delete(fn);
}

function emitirAviso() {
  const copia = { ...aviso };
  for (const fn of avisoOyentes) fn(copia);
}

export function escucharAviso(fn) {
  avisoOyentes.add(fn);
  fn({ ...aviso });
  return () => avisoOyentes.delete(fn);
}

function detenerAlarmaCritica() {
  // La repetición es nativa (WakeLock + MediaPlayer). JS solo ordena callar.
  callarAlarma();
}

function iniciarAlarmaCritica() {
  detenerAlarmaCritica();
  const cfg = leerAlarmaConfig();
  estado.sonido = cfg.tipo === "none" ? "none" : "default";
  // Una sola llamada: el servicio nativo mantiene sonido/vibración con pantalla apagada.
  sonarAlarma();
}

export function cerrarAviso() {
  if (!aviso.abierto) return;
  aviso = { ...aviso, abierto: false, hasta: 0 };
  detenerAlarmaCritica();
  emitirAviso();
}

async function puntoRapido() {
  try {
    const loc = await Promise.race([
      Location.getLastKnownPositionAsync(),
      new Promise((resolve) => setTimeout(() => resolve(null), 1500)),
    ]);
    const lat = Number(loc?.coords?.latitude);
    const lng = Number(loc?.coords?.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const accuracy = Number(loc?.coords?.accuracy);
    return {
      lat,
      lng,
      ...(Number.isFinite(accuracy) && accuracy >= 0 ? { accuracy: Math.round(accuracy) } : {}),
    };
  } catch {
    return null;
  }
}

function cerrarPushEnBandeja() {
  const id = notifLocalId || NOTIF_AVISO_ID;
  notifLocalId = null;
  Notifications.dismissNotificationAsync(id).catch(() => {});
  Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
  if (id !== NOTIF_AVISO_ID) {
    Notifications.dismissNotificationAsync(NOTIF_AVISO_ID).catch(() => {});
    Notifications.cancelScheduledNotificationAsync(NOTIF_AVISO_ID).catch(() => {});
  }
  cancelarNotificacionAviso();
  Notifications.dismissAllNotificationsAsync?.().catch(() => {});
}

/** Acá estoy = cumplido. El evento no se reabre. */
export function resolverAviso(cumplio) {
  const actual = { ...aviso };
  if (!actual.abierto) return;
  marcarResuelto(actual);
  cerrarAviso();
  cerrarPushEnBandeja();
  const clientId = String(actual.clientId || "");
  const esHombre = actual.tipo === "hombre_vivo" || actual.tipo === "caida";
  if (esHombre && clientId && reportados.has(clientId)) return;
  if (esHombre && clientId) reportados.add(clientId);
  if (!cumplio && !esHombre) return;
  restaurarSesion()
    .then(async (sesion) => {
      const tareas = [];
      if (cumplio) tareas.push(reconocerPush(sesion?.token).catch(() => {}));
      if (esHombre) {
        const punto = await puntoRapido();
        tareas.push(
          informarHombreVivo(sesion?.token, {
            clientId,
            programaId: actual.programaId,
            cumplio,
            punto,
          }),
        );
      }
      await Promise.all(tareas);
    })
    .catch((err) => console.log(`[hombre-vivo] ${err?.message || err}`));
}

function fechaDe(notification) {
  const n = Number(notification?.date);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n < 1e12 ? n * 1000 : n;
}

function tipoVisible(tipo) {
  return tipo === "aviso-panel" || tipo === "hombre_vivo" || tipo === "caida";
}

function inferirTipo(tipo, titulo, cuerpo) {
  const limpio = String(tipo || "").trim();
  if (tipoVisible(limpio)) return limpio;
  const texto = `${titulo || ""} ${cuerpo || ""}`.toLowerCase();
  if (texto.includes("caída") || texto.includes("caida")) return "caida";
  if (texto.includes("hombre vivo")) return "hombre_vivo";
  return limpio;
}

export function avisoEstaAbierto() {
  return Boolean(aviso.abierto);
}

/** El push deja la app atrás un instante (heads-up / full-screen). No es una salida. */
let graciaAlertaHasta = 0;

export function marcarAlertaRecibida() {
  graciaAlertaHasta = Date.now() + 45000;
}

export function alertaRecienRecibida() {
  return Date.now() < graciaAlertaHasta;
}

/** Solo el panel con "Cerrar" manda esto; el resto no debe cortar el login. */
function esCierreForzado(tipo) {
  return String(tipo || "").trim() === "cerrar-app";
}

function graciaPorPush(tipo) {
  if (esCierreForzado(tipo)) return;
  marcarAlertaRecibida();
}

/**
 * Tras detectar una caída: crea el evento en el servidor (si hay turno)
 * y abre el mismo cartel de confirmación.
 */
export async function dispararHombreVivoPorCaida(tokenSesion) {
  if (aviso.abierto) return null;
  const { solicitarHombreVivoPorCaida } = await import("./sesion");
  const token = String(tokenSesion || "").trim();
  let clientId = "";
  let programaId = "";
  if (token) {
    try {
      const res = await solicitarHombreVivoPorCaida(token);
      clientId = String(res?.clientId || "").trim();
      programaId = String(res?.programaId || "").trim();
    } catch (err) {
      console.log(`[caida] servidor: ${err?.message || err}`);
    }
  }
  if (!clientId) {
    clientId = `caida-local-${Date.now()}`;
  }
  abrirCartel(
    {
      tipo: "caida",
      clientId,
      programaId,
      title: "Posible caída",
      message: "Confirmá que estás bien",
      pushId: "",
    },
    Date.now(),
  );
  return clientId;
}

function datosDe(origen) {
  const content = origen?.request?.content || origen?.notification?.request?.content;
  const trigger = origen?.request?.trigger || origen?.notification?.request?.trigger;
  let data = {
    ...(typeof origen?.data === "object" && origen.data ? origen.data : {}),
    ...(typeof content?.data === "object" && content.data ? content.data : {}),
  };
  // iOS / APNs: a veces el custom payload viene en el trigger, no en content.data.
  const payload =
    trigger?.payload ||
    trigger?.remoteMessage?.data ||
    trigger?.remoteMessage?.notification ||
    null;
  if (payload && typeof payload === "object") {
    data = { ...payload, ...data };
  }
  const crudo = data?.dataString || data?.body;
  if (typeof crudo === "string" && crudo.trim().startsWith("{")) {
    try {
      data = { ...data, ...JSON.parse(crudo) };
    } catch {
      /* sigue */
    }
  }
  const plano = origen && typeof origen === "object" ? origen : {};
  const title = String(
    data?.title || plano.title || content?.title || "DoctaControl",
  );
  const message = String(
    data?.message ||
      data?.body ||
      plano.message ||
      plano.body ||
      content?.body ||
      "Confirmá que estás en el puesto.",
  );
  const tipo = inferirTipo(data?.tipo || plano.tipo, title, message);
  return {
    tipo,
    clientId: String(data?.id || data?.clientId || plano.id || plano.clientId || ""),
    programaId: String(data?.programaId || plano.programaId || ""),
    pushId: String(data?.pushId || data?.apnsId || ""),
    title,
    message,
  };
}

function avisarServerRecibido(datos) {
  const token = String(sesionPush || "").trim();
  if (!token) return;
  confirmarPushRecibido(token, {
    pushId: datos.pushId,
    tipo: datos.tipo,
    foreground: AppState.currentState === "active",
  }).catch(() => {});
}

/** Nivel 1: el cartel queda hasta Acá estoy (o tope de seguridad). */
function abrirCartel(datos, _cuando, publicarBandeja = true) {
  graciaPorPush(datos.tipo);
  if (!tipoVisible(datos.tipo)) return;
  if (yaResuelto(datos)) return;
  const hasta = AVISO_HASTA_ACK
    ? Date.now() + AVISO_SEGURIDAD_MS
    : Date.now() + 10 * 1000;
  // Mismo aviso (también si no trae id): no publicar otra notificación ni reiniciar la alarma.
  if (aviso.abierto && String(aviso.clientId || "") === String(datos.clientId || "")) {
    return;
  }
  if (
    aviso.abierto &&
    aviso.tipo === "hombre_vivo" &&
    aviso.clientId &&
    datos.clientId &&
    aviso.clientId !== datos.clientId
  ) {
    resolverAviso(false);
  }
  if (yaResuelto(datos)) return;
  aviso = {
    abierto: true,
    id: aviso.id + 1,
    hasta,
    tipo: datos.tipo,
    clientId: datos.clientId,
    programaId: datos.programaId,
  };
  iniciarAlarmaCritica();
  emitirAviso();
  if (publicarBandeja) mostrarNotificacionCritica(datos).catch(() => {});
}

async function mostrarNotificacionCritica(datos) {
  if (Platform.OS !== "android") return;
  if (yaResuelto(datos)) return;
  if (notifEnCurso) {
    await notifEnCurso.catch(() => {});
  }
  notifEnCurso = (async () => {
    // Quita nativa (7041) + cualquier residual para no apilar.
    cancelarNotificacionAviso();
    await Notifications.dismissAllNotificationsAsync?.().catch(() => {});
    await Notifications.dismissNotificationAsync(NOTIF_AVISO_ID).catch(() => {});
    await Notifications.cancelScheduledNotificationAsync(NOTIF_AVISO_ID).catch(() => {});
    if (notifLocalId && notifLocalId !== NOTIF_AVISO_ID) {
      await Notifications.dismissNotificationAsync(notifLocalId).catch(() => {});
      await Notifications.cancelScheduledNotificationAsync(notifLocalId).catch(() => {});
    }
    notifLocalId = await Notifications.scheduleNotificationAsync({
      identifier: NOTIF_AVISO_ID,
      content: {
        title: datos.title || "DoctaControl",
        body: datos.message || "Confirmá que estás en el puesto.",
        sound: leerAlarmaConfig().tipo === "none" ? false : "default",
        priority: Notifications.AndroidNotificationPriority.MAX,
        sticky: true,
        autoDismiss: false,
        data: {
          tipo: datos.tipo,
          id: datos.clientId,
          programaId: datos.programaId,
          channelId: CANAL_AVISO,
          tag: NOTIF_AVISO_ID,
        },
        channelId: CANAL_AVISO,
        vibrate: patronVibracion(leerAlarmaConfig().vibracion) || [0],
      },
      trigger: null,
    });
  })();
  try {
    await notifEnCurso;
  } finally {
    notifEnCurso = null;
  }
}

/** El push visible abre el cartel. Ya no caduca a los 10 s de llegada. */
function abrirAviso(notification) {
  const datos = datosDe(notification);
  if (!tipoVisible(datos.tipo)) return;
  const bandeja = Platform.OS === "android" ? AppState.currentState !== "active" : true;
  abrirCartel(datos, fechaDe(notification) || Date.now(), bandeja);
}

function datosDeUrl(url) {
  const texto = String(url || "");
  if (!texto.includes("aca-estoy")) return null;
  const query = texto.split("?")[1] || "";
  const params = {};
  for (const parte of query.split("&")) {
    if (!parte) continue;
    const [clave, valor] = parte.split("=");
    params[decodeURIComponent(clave)] = decodeURIComponent(valor || "");
  }
  // El intent queda en la activity. Sin un push recién llegado, maximizar no abre el cartel.
  const marca = Number(params.t);
  if (!Number.isFinite(marca) || Date.now() - marca > 45 * 1000) return null;
  return {
    tipo: params.tipo || "hombre_vivo",
    clientId: params.id || "",
    programaId: params.programaId || "",
    title: "Hombre vivo",
    message: "Confirmá que estás en el puesto.",
  };
}

function abrirPorEnlace(url) {
  const datos = datosDeUrl(url);
  if (!datos || !tipoVisible(datos.tipo)) return;
  graciaPorPush(datos.tipo);
  // En Android la bandeja ya la publicó el servicio nativo.
  abrirCartel(datos, Date.now(), Platform.OS !== "android");
}

Linking.getInitialURL().then(abrirPorEnlace).catch(() => {});
Linking.addEventListener("url", (evento) => abrirPorEnlace(evento?.url));
DeviceEventEmitter.addListener("avisoEnPantalla", (evento) => {
  const datos = datosDe(evento);
  graciaPorPush(datos.tipo);
  if (!tipoVisible(datos.tipo)) return;
  abrirCartel(datos, Date.now(), Platform.OS !== "android");
});

/** Solo el toque que abrió la app en frío. No se repite al maximizar. */
let respuestaYaAbierta = "";

function claveRespuesta(respuesta) {
  const notification = respuesta?.notification;
  const datos = datosDe(notification);
  const id = String(notification?.request?.identifier || datos.pushId || datos.clientId || "");
  return `${datos.tipo}:${id}:${fechaDe(notification)}`;
}

export async function revisarAvisoAlVolver() {
  const ultima = await Notifications.getLastNotificationResponseAsync().catch(() => null);
  if (!ultima?.notification) return;
  const clave = claveRespuesta(ultima);
  if (!clave || clave === respuestaYaAbierta) return;
  respuestaYaAbierta = clave;
  const datos = datosDe(ultima.notification);
  if (tipoVisible(datos.tipo) && !yaResuelto(datos)) abrirAviso(ultima.notification);
  await Notifications.clearLastNotificationResponseAsync?.().catch(() => {});
}

function tipoDe(data) {
  const crudo = data?.data?.dataString || data?.dataString;
  if (typeof crudo === "string" && crudo.trim()) {
    try {
      return String(JSON.parse(crudo)?.tipo || "");
    } catch {
      /* sigue con el objeto */
    }
  }
  const avisoData = data?.data || data?.notification?.data || data || {};
  return String(avisoData?.tipo || "");
}

TaskManager.defineTask(TAREA_PUSH, async ({ data }) => {
  const tipo = tipoDe(data);
  if (esCierreForzado(tipo)) {
    ordenCerrarApp();
    return;
  }
  graciaPorPush(tipo);
  if (tipo === "hombre_vivo" || tipo === "aviso-panel") {
    DeviceEventEmitter.emit("avisoEnPantalla", data?.data || data);
    return;
  }
  if (tipo !== "keepalive") return;
  await despertarConsulta();
});

function asegurarTarea() {
  return Notifications.registerTaskAsync(TAREA_PUSH).catch((err) => {
    console.log(`[push] tarea ${err?.message || err}`);
  });
}

asegurarTarea();

Notifications.setNotificationHandler({
  handleNotification: async (avisoNotif) => {
    const datos = datosDe(avisoNotif);
    graciaPorPush(datos.tipo);
    const visible = tipoVisible(datos.tipo);
    // iPhone en primer plano: abrir Acá estoy al llegar el push.
    if (visible) {
      setTimeout(() => abrirCartel(datos, Date.now(), Platform.OS !== "android"), 0);
    }
    // Android: una sola en bandeja (nativa o schedule con id fijo).
    // Si Expo también lista el remoto, se apilan.
    const mostrarEnSistema = visible && Platform.OS !== "android";
    return {
      shouldShowBanner: mostrarEnSistema,
      shouldShowList: mostrarEnSistema,
      shouldPlaySound: visible && leerAlarmaConfig().tipo !== "none" && Platform.OS !== "android",
      shouldSetBadge: false,
      priority: Notifications.AndroidNotificationPriority.MAX,
    };
  },
});

/** Compat: tipo none | default según config Nivel 3. */
export async function sonidoAlarmaActual() {
  const cfg = await cargarAlarmaConfig();
  const valor = cfg.tipo === "none" ? "none" : "default";
  estado.sonido = valor;
  return valor;
}

/** Compat: "default" | "none". */
export async function guardarSonidoAlarma(valor) {
  const { guardarAlarmaConfig } = await import("./alarmaConfig");
  const cfg = await guardarAlarmaConfig({ tipo: valor === "none" ? "none" : "alarm" });
  const limpio = cfg.tipo === "none" ? "none" : "default";
  estado.sonido = limpio;
  publicar({ sonido: limpio });
  await prepararCanal();
  return limpio;
}

async function prepararCanal() {
  if (Platform.OS !== "android") return;
  const cfg = leerAlarmaConfig();
  const patron = patronVibracion(cfg.vibracion) || [0, 700, 180, 700, 180, 1100];

  await Notifications.setNotificationChannelAsync(CANAL_AVISO, {
    name: "Avisos críticos DoctaControl",
    description: "Alertas de Hombre Vivo y avisos del panel",
    importance: Notifications.AndroidImportance.MAX,
    enableVibrate: cfg.vibracion !== "off",
    vibrationPattern: patron,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    audioAttributes: {
      usage: Notifications.AndroidAudioUsage.ALARM,
      contentType: Notifications.AndroidAudioContentType.SONIFICATION,
    },
    // No colocar sound: "default"
  }).catch(() => {});
}

let sesionPush = "";
let tokenGuardado = "";

function textoDe(err) {
  const msg = String(err?.message || err || "").trim();
  if (/installations service is unavailable|FIS_|API key/i.test(msg)) {
    return "Firebase rechazó el token de este celular.";
  }
  return msg || "No se pudo registrar el push.";
}

/** El logout borra el token en el servidor. Hay que volver a mandarlo al entrar. */
export function olvidarPush() {
  sesionPush = "";
  tokenGuardado = "";
  detenerAlarmaCritica();
  publicar({ listo: false, error: "" });
}

/** Pide el token FCM y lo guarda en el mismo canal que Hombre vivo. */
export async function activarPush(tokenSesion) {
  const sesion = String(tokenSesion || "").trim();
  if (!sesion) return false;
  const sesionNueva = sesionPush !== sesion;
  sesionPush = sesion;
  await asegurarTarea();
  await cargarAlarmaConfig().catch(() => {});
  await prepararCanal();
  const actual = await Notifications.getPermissionsAsync();
  if (actual.status !== "granted") {
    await duranteSalidaExterna(() => Notifications.requestPermissionsAsync().catch(() => {}));
  }
  let fcm = "";
  try {
    const device = await Notifications.getDevicePushTokenAsync();
    fcm = String(device?.data || "").trim();
  } catch (err) {
    publicar({ listo: false, error: textoDe(err) });
    console.log(`[push] ${textoDe(err)}`);
    return false;
  }
  if (!fcm) {
    publicar({ listo: false, error: "El celular no entregó el token." });
    return false;
  }
  if (!sesionNueva && fcm === tokenGuardado) {
    publicar({ listo: true, error: "" });
    return true;
  }
  try {
    await registrarTokenPush(sesion, fcm, Platform.OS);
  } catch (err) {
    publicar({ listo: false, error: textoDe(err) });
    console.log(`[push] ${textoDe(err)}`);
    return false;
  }
  tokenGuardado = fcm;
  publicar({ listo: true, error: "" });
  console.log("[push] token registrado");
  return true;
}

Notifications.addNotificationReceivedListener((avisoRecibido) => {
  const datos = datosDe(avisoRecibido);
  graciaPorPush(datos.tipo);
  console.log(`[push] recibido foreground/background · tipo=${datos.tipo} · pushId=${datos.pushId || "-"}`);
  avisarServerRecibido(datos);
  if (datos.tipo === "alerta_objetivo" || datos.tipo === "alerta_panico") {
    DeviceEventEmitter.emit("alertaEmpresa", datos);
    return;
  }
  if (esCierreForzado(datos.tipo)) {
    ordenCerrarApp();
    return;
  }
  abrirAviso(avisoRecibido);
});

Notifications.addNotificationResponseReceivedListener((respuesta) => {
  const datos = datosDe(respuesta?.notification);
  graciaPorPush(datos.tipo);
  console.log(`[push] tocado · tipo=${datos.tipo} · pushId=${datos.pushId || "-"}`);
  avisarServerRecibido(datos);
  if (datos.tipo === "alerta_objetivo" || datos.tipo === "alerta_panico") {
    DeviceEventEmitter.emit("alertaEmpresa", datos);
    return;
  }
  if (esCierreForzado(datos.tipo)) {
    ordenCerrarApp();
    return;
  }
  abrirAviso(respuesta?.notification);
});

Notifications.addPushTokenListener((device) => {
  const fcm = String(device?.data || "").trim();
  if (!sesionPush || !fcm || fcm === tokenGuardado) return;
  registrarTokenPush(sesionPush, fcm, Platform.OS)
    .then(() => {
      tokenGuardado = fcm;
      publicar({ listo: true, error: "" });
    })
    .catch((err) => publicar({ listo: false, error: textoDe(err) }));
});
