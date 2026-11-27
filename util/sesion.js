import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { cuerpoDeEquipo } from "./equipo";

const API_PUBLICA = "https://doctacontrol-e7803a4382c9.herokuapp.com";

function apiDe() {
  return process.env.EXPO_PUBLIC_API_URL || API_PUBLICA;
}
const CLIENT = "5-doctacontrol vigicontrol-app";
const CLAVE_SESION = "@docta5_sesion";
const CLAVE_DEVICE = "@docta5_device";

let sesionEnMemoria = null;

export function sesionGuardadaAhora() {
  return sesionEnMemoria;
}

function mensajeDe(data, respaldo) {
  const raw = data?.message;
  if (Array.isArray(raw) && raw[0]) return String(raw[0]);
  if (typeof raw === "string" && raw.trim()) return raw;
  return respaldo;
}

const HEX = "0123456789ABCDEF";

function entero(max) {
  if (globalThis.crypto?.getRandomValues) {
    const buf = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    return buf[0] % max;
  }
  return Math.floor(Math.random() * max);
}

/** 6 hex mayúsculas, como en el panel (ej. 453A18). */
function codigoNuevo() {
  let codigo = "";
  for (let i = 0; i < 6; i += 1) codigo += HEX[entero(16)];
  return codigo;
}

function esCodigoCorto(valor) {
  return /^[0-9A-F]{6}$/.test(String(valor || ""));
}

async function codigoEstaLibre(codigo) {
  try {
    const res = await fetch(`${apiDe()}/api/dispositivos/codigo-libre`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "X-Client-Info": CLIENT,
        "X-Device-Id": codigo,
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return true;
    return data?.libre !== false;
  } catch {
    return true;
  }
}

function codigoDe(valor) {
  return String(valor || "")
    .replace(/^5-doctacontrol:/, "")
    .trim()
    .toUpperCase();
}

/** Una sola generación aunque la pantalla y el login lo pidan juntos. */
let idDeEsteCelularPendiente = null;

async function crearCodigoCortoLibre() {
  let id = "";
  for (let i = 0; i < 8 && !id; i += 1) {
    const candidato = codigoNuevo();
    if (await codigoEstaLibre(candidato)) id = candidato;
  }
  if (!id) id = codigoNuevo();
  await AsyncStorage.setItem(CLAVE_DEVICE, id).catch(() => {});
  return id;
}

async function resolverIdDeEsteCelular() {
  const guardado = codigoDe(await AsyncStorage.getItem(CLAVE_DEVICE).catch(() => ""));
  // Códigos largos viejos (ej. dmvihltu4k2pegy9a) se descartan y se genera uno corto.
  if (guardado && esCodigoCorto(guardado)) {
    await AsyncStorage.setItem(CLAVE_DEVICE, guardado).catch(() => {});
    return guardado;
  }
  if (guardado) {
    await AsyncStorage.removeItem(CLAVE_DEVICE).catch(() => {});
  }
  return crearCodigoCortoLibre();
}

/** Nombre de la empresa si este celular ya está autorizado. Si no, vacío. */
export async function empresaDeEsteCelular() {
  const data = await pedir("/api/dispositivos/estado", { method: "GET", timeoutMs: 8000 });
  if (!data?.registrado) return "";
  return String(data.empresa || "").trim();
}

export function idDeEsteCelular() {
  if (!idDeEsteCelularPendiente) {
    idDeEsteCelularPendiente = resolverIdDeEsteCelular().catch((error) => {
      idDeEsteCelularPendiente = null;
      throw error;
    });
  }
  return idDeEsteCelularPendiente;
}

export async function restaurarSesion() {
  try {
    const raw = await AsyncStorage.getItem(CLAVE_SESION);
    const data = raw ? JSON.parse(raw) : null;
    sesionEnMemoria = data?.token ? data : null;
    return sesionEnMemoria;
  } catch {
    sesionEnMemoria = null;
    return null;
  }
}

export async function olvidarSesion() {
  sesionEnMemoria = null;
  await AsyncStorage.removeItem(CLAVE_SESION).catch(() => {});
}

/** Deja el teléfono como una instalación nueva. */
export async function borrarTodoDelTelefono() {
  sesionEnMemoria = null;
  idDeEsteCelularPendiente = null;
  await AsyncStorage.clear();
}

async function pedir(path, { method, body, token, timeoutMs = 20000, signal }) {
  const deviceId = await idDeEsteCelular();
  const control = new AbortController();
  let vencio = false;
  const alCorte = () => control.abort();
  if (signal?.aborted) alCorte();
  else signal?.addEventListener("abort", alCorte);
  const tope = setTimeout(() => {
    vencio = true;
    control.abort();
  }, timeoutMs);
  let res;
  try {
    res = await fetch(`${apiDe()}${path}`, {
      method,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Auth-Mode": "bearer",
        "X-Client-Info": CLIENT,
        "X-Device-Id": deviceId,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: control.signal,
    });
  } catch (error) {
    const cancelada = Boolean(signal?.aborted) && !vencio;
    const fallo = new Error(
      cancelada
        ? "Consulta cancelada."
        : error?.name === "AbortError"
          ? "El servidor no contestó."
          : "No se pudo conectar con el servidor.",
    );
    fallo.status = 0;
    fallo.cancelada = cancelada;
    throw fallo;
  } finally {
    clearTimeout(tope);
    signal?.removeEventListener("abort", alCorte);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(mensajeDe(data, "No se pudo completar."));
    error.status = res.status;
    throw error;
  }
  if (data && typeof data === "object" && !Array.isArray(data)) data.http = res.status;
  return data;
}

async function pedirForm(path, form, token, onProgress) {
  const deviceId = await idDeEsteCelular();
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${apiDe()}${path}`);
    xhr.setRequestHeader("Accept", "application/json");
    xhr.setRequestHeader("X-Auth-Mode", "bearer");
    xhr.setRequestHeader("X-Client-Info", CLIENT);
    xhr.setRequestHeader("X-Device-Id", deviceId);
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.timeout = 90000;
    if (typeof onProgress === "function" && xhr.upload) {
      xhr.upload.onprogress = (evento) => {
        if (!evento.lengthComputable || !evento.total) return;
        const pct = Math.max(0, Math.min(100, Math.round((evento.loaded / evento.total) * 100)));
        onProgress(pct);
      };
    }
    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText || "{}");
      } catch {
        data = {};
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        if (typeof onProgress === "function") onProgress(100);
        resolve(data);
        return;
      }
      const error = new Error(mensajeDe(data, "No se pudo completar."));
      error.status = xhr.status;
      reject(error);
    };
    xhr.onerror = () => {
      const error = new Error("No se pudo conectar con el servidor.");
      error.status = 0;
      reject(error);
    };
    xhr.ontimeout = () => {
      const error = new Error("La subida tardó demasiado. Probá de nuevo.");
      error.status = 0;
      reject(error);
    };
    xhr.send(form);
  });
}

export function entraEnLaApp(role) {
  const rol = String(role || "").trim().toLowerCase();
  return rol === "vigilador" || rol === "admi_vigilador";
}

/** Login contra el server. Entran vigilador y admi vigilador. */
export async function ingresarVigilador(usuario, clave) {
  const login = String(usuario || "").trim();
  const password = String(clave || "");
  const deviceId = await idDeEsteCelular();
  const data = await pedir("/api/login", {
    method: "POST",
    body: await cuerpoDeEquipo({
      login,
      username: login,
      password,
      app: "vigicontrol",
      deviceId,
      source: "5-doctacontrol",
    }),
  });
  if (!entraEnLaApp(data?.role)) {
    if (data?.token) {
      await pedir("/api/logout", { method: "POST", token: data.token }).catch(() => {});
    }
    throw new Error("Solo puede ingresar un vigilador o un admi vigilador.");
  }
  if (!data?.token) {
    throw new Error("El servidor no devolvió la sesión.");
  }
  sesionEnMemoria = data;
  await AsyncStorage.setItem(CLAVE_SESION, JSON.stringify(data));
  return data;
}

export async function verificarSesion(token) {
  return pedir("/api/verify", { method: "GET", token });
}

export async function cambiarClave(token, actual, nueva) {
  return pedir("/api/profile/password", {
    method: "PUT",
    token,
    body: { currentPassword: actual, newPassword: nueva },
  });
}

/** Perfil del vigilador logueado, incluida la foto del servidor. */
export async function perfilDelVigilador(token) {
  if (!token) return null;
  return pedir("/api/vigiladores/me", { method: "GET", token });
}

export async function mantenerSesion(token, signal) {
  const deviceId = await idDeEsteCelular();
  return pedir("/api/geo/keepalive", {
    method: "POST",
    token,
    signal,
    body: await cuerpoDeEquipo({ deviceId }),
  });
}

/** Guarda el token push (FCM en Android, APNs en iPhone). */
export async function registrarTokenPush(tokenSesion, pushToken) {
  const limpio = String(pushToken || "").trim();
  if (!tokenSesion || !limpio) return null;
  const body = { token: limpio, deviceId: await idDeEsteCelular() };
  if (Platform.OS === "ios") body.platform = "ios";
  return pedir("/api/push/token", {
    method: "POST",
    token: tokenSesion,
    body,
  });
}

/** El celular pregunta si el servidor tiene una solicitud. No manda la posición. */
export async function consultarSolicitud(token, signal) {
  return mantenerSesion(token, signal);
}

/** Confirma la solicitud del servidor con la posición. */
export async function responderSolicitud(token, punto, signal) {
  return responderConGeo(token, punto, signal);
}

/** Respuesta al pedido del server: la posición para el mapa. */
export async function responderConGeo(token, punto, signal) {
  const lat = Number(punto?.lat);
  const lng = Number(punto?.lng);
  if (!token || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const deviceId = await idDeEsteCelular();
  const accuracy = Number(punto?.accuracy);
  return pedir("/api/geo/ping", {
    method: "POST",
    token,
    signal,
    body: await cuerpoDeEquipo({
      deviceId,
      source: "5-doctacontrol",
      lat,
      lng,
      ...(Number.isFinite(accuracy) && accuracy >= 0 ? { accuracy: Math.round(accuracy) } : {}),
    }),
  });
}

/** El cartel de hombre vivo: cumplido si tocó Acá estoy, no cumplido si se cerró solo. */
export async function informarHombreVivo(token, { clientId, programaId, cumplio, punto }) {
  if (!token) return null;
  const id = String(clientId || "").trim();
  const body = {
    respondio: Boolean(cumplio),
  };
  if (id) body.clientId = id;
  if (programaId) body.programaId = String(programaId);
  const lat = Number(punto?.lat);
  const lng = Number(punto?.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    body.lat = lat;
    body.lng = lng;
    const accuracy = Number(punto?.accuracy);
    if (Number.isFinite(accuracy) && accuracy >= 0) body.accuracy = Math.round(accuracy);
  }
  return pedir("/api/hombre-vivo/mias", { method: "POST", token, body });
}

/** Alertas de todos los celulares de la empresa del admi vigilador. */
export async function alertasDeLaEmpresa(token, empresaId) {
  if (!token) return null;
  const id = String(empresaId || "").trim();
  try {
    return await pedir("/api/alertas/empresa", { method: "GET", token });
  } catch (error) {
    if (Number(error?.status) !== 404 || !id) throw error;
    return pedir(`/api/alertas?empresaId=${encodeURIComponent(id)}`, { method: "GET", token });
  }
}

/** El vigilador avisa un alerta del objetivo donde está en turno. */
export async function enviarAlertaObjetivo(token) {
  if (!token) return null;
  return pedir("/api/alertas/mias", { method: "POST", token, body: { tipo: "objetivo" } });
}

/** Pánico del objetivo en turno. La empresa lo recibe como alarma fuerte. */
export async function enviarPanico(token) {
  if (!token) return null;
  return pedir("/api/alertas/mias", { method: "POST", token, body: { tipo: "panico" } });
}

/** App detectó posible caída: el servidor crea el aviso pendiente del turno. */
export async function solicitarHombreVivoPorCaida(token) {
  if (!token) return null;
  return pedir("/api/hombre-vivo/mias/caida", { method: "POST", token, body: {} });
}

/** Turno en curso del vigilador: objetivo, horario y estado. */
export async function turnoActual(token) {
  if (!token) return null;
  return pedir(`/api/asignaciones/mias?_t=${Date.now()}`, { method: "GET", token });
}

function nombreObjetivo(cuenta) {
  return String(cuenta?.nombrefantasia || cuenta?.nombre || "").trim();
}

function empresaDeCuenta(cuenta) {
  const empresa = cuenta?.empresaId;
  if (!empresa) return "";
  if (typeof empresa === "object") return String(empresa._id || empresa.id || "").trim();
  return String(empresa).trim();
}

/** Objetivos de la empresa del admi vigilador. */
export async function objetivosDeLaEmpresa(token, empresaId) {
  if (!token) return [];
  const data = await pedir("/api/cuentas", { method: "GET", token });
  const lista = Array.isArray(data) ? data : [];
  const empresa = String(empresaId || "").trim();
  const propios = empresa ? lista.filter((cuenta) => empresaDeCuenta(cuenta) === empresa) : lista;
  return propios
    .map((cuenta) => ({
      id: String(cuenta?._id || "").trim(),
      nombre: nombreObjetivo(cuenta) || "Objetivo",
    }))
    .filter((cuenta) => cuenta.id)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

/** Cobertura de un objetivo elegido, no del turno propio. */
export async function coberturaDeObjetivo(token, cuentaId, desdeIso, hastaIso) {
  const id = String(cuentaId || "").trim();
  if (!token || !id) {
    return { objetivo: "", vigiladorId: "", calendarios: null, asignaciones: [] };
  }
  const [ficha, lista] = await Promise.all([
    pedir(`/api/cuentas/${encodeURIComponent(id)}`, { method: "GET", token }),
    pedir(
      `/api/asignaciones?cuentaId=${encodeURIComponent(id)}&desde=${encodeURIComponent(desdeIso)}&hasta=${encodeURIComponent(hastaIso)}`,
      { method: "GET", token },
    ),
  ]);
  return {
    objetivo: nombreObjetivo(ficha) || "Objetivo",
    vigiladorId: "",
    calendarios: ficha?.calendarios || null,
    asignaciones: Array.isArray(lista) ? lista : [],
  };
}

/** Cobertura semanal del objetivo donde está el vigilador. */
export async function coberturaDelTurno(token, desdeIso, hastaIso) {
  if (!token) return null;
  const mio = await turnoActual(token);
  const cuenta = mio?.activa?.cuentaId;
  const cuentaId = String(cuenta?._id || "").trim();
  const objetivo = String(cuenta?.nombrefantasia || cuenta?.nombre || "").trim();
  if (!cuentaId) {
    return {
      objetivo: "",
      vigiladorId: String(mio?.vigiladorId || ""),
      calendarios: null,
      asignaciones: [],
    };
  }
  const [ficha, lista] = await Promise.all([
    pedir(`/api/cuentas/${encodeURIComponent(cuentaId)}`, { method: "GET", token }),
    pedir(
      `/api/asignaciones?cuentaId=${encodeURIComponent(cuentaId)}&desde=${encodeURIComponent(desdeIso)}&hasta=${encodeURIComponent(hastaIso)}`,
      { method: "GET", token },
    ),
  ]);
  return {
    objetivo: String(ficha?.nombrefantasia || ficha?.nombre || objetivo).trim(),
    vigiladorId: String(mio?.vigiladorId || ""),
    calendarios: ficha?.calendarios || null,
    asignaciones: Array.isArray(lista) ? lista : [],
  };
}

/** Rondas del turno, con puntos y marcas. */
export async function rondasDelTurno(token) {
  if (!token) return null;
  return pedir(`/api/rondas/mias?_t=${Date.now()}`, { method: "GET", token });
}

export async function iniciarRonda(token, rondaId) {
  const id = String(rondaId || "").trim();
  if (!token || !id) return null;
  return pedir(`/api/rondas/mias/${encodeURIComponent(id)}/iniciar`, { method: "POST", token, body: {} });
}

export async function marcarPuntoRonda(token, rondaId, body) {
  const id = String(rondaId || "").trim();
  if (!token || !id) return null;
  return pedir(`/api/rondas/mias/${encodeURIComponent(id)}/marcar`, {
    method: "POST",
    token,
    body: body || {},
  });
}

export async function cerrarRonda(token, rondaId) {
  const id = String(rondaId || "").trim();
  if (!token || !id) return null;
  return pedir(`/api/rondas/mias/${encodeURIComponent(id)}/cerrar`, { method: "POST", token, body: {} });
}

/** Ingresos registrados hoy en el objetivo del turno. */
export async function accesosDelTurno(token) {
  if (!token) return null;
  return pedir(`/api/accesos/mias?_t=${Date.now()}`, { method: "GET", token });
}

export async function crearAcceso(token, body) {
  if (!token) return null;
  return pedir("/api/accesos/mias", { method: "POST", token, body: body || {} });
}

/** El admi vigilador anota en el objetivo elegido. */
export async function crearNovedadEnObjetivo(token, cuentaId, texto) {
  const id = String(cuentaId || "").trim();
  if (!token || !id) return null;
  return pedir("/api/novedades/objetivo", {
    method: "POST",
    token,
    body: { cuentaId: id, texto: String(texto || "").trim() },
  });
}

/** Libro de novedades del objetivo elegido, solo lectura. */
export async function novedadesDelObjetivo(token, cuentaId) {
  const id = String(cuentaId || "").trim();
  if (!token || !id) return null;
  return pedir(`/api/novedades?cuentaId=${encodeURIComponent(id)}`, { method: "GET", token });
}

/** Libro de novedades del turno del vigilador. */
export async function novedadesDelTurno(token) {
  if (!token) return null;
  return pedir(`/api/novedades/mias?_t=${Date.now()}`, { method: "GET", token });
}

export async function crearNovedad(
  token,
  { texto, at, clientId, alertaId, fotos = [], audio, video, onProgress } = {},
) {
  if (!token) return null;
  const fotosOk = (fotos || []).filter((foto) => foto?.uri).slice(0, 3);
  const hayArchivos = fotosOk.length > 0 || Boolean(audio?.uri) || Boolean(video?.uri);
  if (!hayArchivos) {
    return pedir("/api/novedades/mias", {
      method: "POST",
      token,
      body: { texto, at, clientId, alertaId },
    });
  }
  const form = new FormData();
  form.append("texto", String(texto || ""));
  if (at) form.append("at", at);
  if (clientId) form.append("clientId", clientId);
  if (alertaId) form.append("alertaId", String(alertaId));
  fotosOk.forEach((foto, index) => {
    form.append("fotos", {
      uri: foto.uri,
      name: foto.name || `foto-${index}.jpg`,
      type: foto.type || "image/jpeg",
    });
  });
  if (audio?.uri) {
    form.append("audio", {
      uri: audio.uri,
      name: audio.name || "novedad.m4a",
      type: audio.type || "audio/mp4",
    });
  }
  if (video?.uri) {
    form.append("video", {
      uri: video.uri,
      name: video.name || "novedad.mp4",
      type: video.type || "video/mp4",
    });
  }
  if (typeof onProgress === "function") onProgress(0);
  return pedirForm("/api/novedades/mias", form, token, onProgress);
}

/** Tareas que el panel le mandó a este vigilador en el día. */
export async function tareasDeHoy(token) {
  if (!token) return null;
  return pedir("/api/despachos/mios", { method: "GET", token });
}

export async function tareaPorId(token, id) {
  const tareaId = String(id || "").trim();
  if (!token || !tareaId) return null;
  return pedir(`/api/despachos/${encodeURIComponent(tareaId)}`, { method: "GET", token });
}

/** aceptar, llegada, partida o finalizar. */
export async function avanzarTarea(token, id, paso) {
  const tareaId = String(id || "").trim();
  const accion = String(paso || "").trim();
  if (!token || !tareaId || !accion) return null;
  return pedir(`/api/despachos/${encodeURIComponent(tareaId)}/${accion}`, {
    method: "POST",
    token,
    body: {},
  });
}

/** Avisa al panel que en el celular tocaron Acá estoy, para cerrar ese push. */
export async function reconocerPush(token) {
  if (!token) return null;
  return pedir("/api/push/visto", { method: "POST", token, body: {} });
}

/** Confirma al server que el push llegó (trazabilidad iPhone/Android). */
export async function confirmarPushRecibido(tokenSesion, { pushId, tipo, foreground } = {}) {
  if (!tokenSesion) return null;
  return pedir("/api/push/recibido", {
    method: "POST",
    token: tokenSesion,
    body: {
      pushId: String(pushId || ""),
      tipo: String(tipo || ""),
      foreground: Boolean(foreground),
      deviceId: await idDeEsteCelular(),
    },
  }).catch(() => null);
}

export async function salirVigilador(token) {
  if (token) {
    await pedir("/api/logout", { method: "POST", token }).catch(() => {});
  }
  await olvidarSesion();
}

export function nombreDe(usuario) {
  const nombre = [usuario?.nombre, usuario?.apellido].filter(Boolean).join(" ").trim();
  return nombre || usuario?.username || "Vigilador";
}
