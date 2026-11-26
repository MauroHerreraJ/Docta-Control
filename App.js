import { useEffect, useRef, useState } from "react";
import * as ScreenOrientation from "expo-screen-orientation";
import {
  ActivityIndicator,
  AppState,
  Dimensions,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { useMarco } from "./util/medida";
import AvisoPush from "./screen/AvisoPush";
import Configuracion from "./screen/Configuracion";
import Login from "./screen/Login";
import Terminos, { terminosYaAceptados } from "./screen/Terminos";
import Accesos from "./screen/Accesos";
import Asignaciones from "./screen/Asignaciones";
import Calendario from "./screen/Calendario";
import Novedades from "./screen/Novedades";
import Principal, { MenuInferior } from "./screen/Principal";
import RondaRecorrido from "./screen/RondaRecorrido";
import Rondas from "./screen/Rondas";
import { confirmarPresencia, estadoBiometria } from "./util/biometria";
import { conexionCerrada, iniciarConexion, pararConexion, suscribirDiagnostico } from "./util/fondo";
import { salidaPausada } from "./util/pausaApp";
import { minimizarApp } from "./util/overlay";
import { iniciarDeteccionCaida, pararDeteccionCaida } from "./util/caida";
import { activarPush, cerrarAviso, olvidarPush } from "./util/push";
import {
  borrarTodoDelTelefono,
  restaurarSesion,
  salirVigilador,
  verificarSesion,
} from "./util/sesion";

function altoDelTeclado(evento) {
  const alto = Number(evento?.endCoordinates?.height);
  const techo = Number(evento?.endCoordinates?.screenY);
  const pantalla = Dimensions.get("screen").height;
  const porTecho = Number.isFinite(techo) ? pantalla - techo : 0;
  const porAlto = Number.isFinite(alto) ? alto : 0;
  return Math.max(0, Math.round(Math.max(porAlto, porTecho)));
}

export default function App() {
  const { arriba, abajo } = useMarco();
  const [teclado, setTeclado] = useState(0);
  const [usuario, setUsuario] = useState(null);
  const [lista, setLista] = useState(true);
  const [saliendo, setSaliendo] = useState(false);
  const [enFondo, setEnFondo] = useState(false);
  const [diag, setDiag] = useState(null);
  const [pagina, setPagina] = useState("principal");
  const [alertaNovedad, setAlertaNovedad] = useState("");
  const [rondaId, setRondaId] = useState(null);
  const [terminosOk, setTerminosOk] = useState(null);
  const [candado, setCandado] = useState(false);
  const [pidiendoBio, setPidiendoBio] = useState(false);
  const sesionViva = useRef(false);
  const usuarioRef = useRef(null);
  const salirRef = useRef(async () => {});
  const salirEnCurso = useRef(false);
  const pidiendoBioRef = useRef(false);
  const dejoLaApp = useRef(false);
  const marcaSalida = useRef(0);
  const recienConfirmo = useRef(0);
  const confirmarRef = useRef(async () => {});

  useEffect(() => {
    const traba =
      pagina === "calendario"
        ? ScreenOrientation.OrientationLock.LANDSCAPE
        : ScreenOrientation.OrientationLock.PORTRAIT_UP;
    ScreenOrientation.lockAsync(traba).catch(() => {});
  }, [pagina]);

  useEffect(() => {
    let vivo = true;
    terminosYaAceptados().then((ok) => {
      if (vivo) setTerminosOk(ok);
    });
    return () => {
      vivo = false;
    };
  }, []);

  useEffect(() => {
    let vivo = true;
    restaurarSesion().then(async (data) => {
      if (!vivo) return;
      if (!data?.token) {
        setLista(false);
        return;
      }
      try {
        const perfil = await verificarSesion(data.token);
        if (!vivo) return;
        if (String(perfil?.role || "").toLowerCase() !== "vigilador") {
          await salirVigilador(data.token);
          setUsuario(null);
        } else {
          setUsuario({ ...data, ...perfil, token: data.token });
        }
      } catch {
        setUsuario(data);
      } finally {
        if (vivo) setLista(false);
      }
    });
    return () => {
      vivo = false;
    };
  }, []);

  useEffect(() => {
    const mostrar = (evento) => setTeclado(altoDelTeclado(evento));
    const ocultar = () => setTeclado(0);
    const alAbrir = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", mostrar);
    const alCerrar = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", ocultar);
    return () => {
      alAbrir.remove();
      alCerrar.remove();
    };
  }, []);

  useEffect(() => {
    const token = usuario?.token;
    if (!token || !terminosOk) return undefined;
    sesionViva.current = true;
    let vivo = true;
    iniciarConexion(token)
      .then((ok) => {
        if (vivo) setEnFondo(Boolean(ok));
      })
      .catch(() => {
        if (vivo) setEnFondo(false);
      });
    activarPush(token).catch(() => {});
    iniciarDeteccionCaida(token).catch(() => {});
    const off = suscribirDiagnostico((dato) => {
      if (!vivo) return;
      setDiag(dato);
      setEnFondo(dato.servicio === "activo");
    });
    const estado = AppState.addEventListener("change", (siguiente) => {
      if (siguiente === "active" && sesionViva.current) {
        iniciarConexion(token).catch(() => {});
      }
    });
    return () => {
      vivo = false;
      sesionViva.current = false;
      pararDeteccionCaida();
      off();
      estado.remove();
    };
  }, [usuario?.token, terminosOk]);

  const reiniciar = async () => {
    if (saliendo || salirEnCurso.current) return;
    salirEnCurso.current = true;
    setCandado(false);
    setSaliendo(true);
    sesionViva.current = false;
    setPagina("principal");
    setRondaId(null);
    cerrarAviso();
    olvidarPush();
    pararDeteccionCaida();
    await pararConexion();
    await borrarTodoDelTelefono();
    setUsuario(null);
    setTerminosOk(false);
    setSaliendo(false);
    salirEnCurso.current = false;
  };

  const salir = async () => {
    if (saliendo || salirEnCurso.current) return;
    salirEnCurso.current = true;
    setCandado(false);
    setSaliendo(true);
    sesionViva.current = false;
    setPagina("principal");
    setRondaId(null);
    cerrarAviso();
    olvidarPush();
    pararDeteccionCaida();
    const token = usuario?.token;
    setUsuario(null);
    try {
      await Promise.race([
        pararConexion(),
        new Promise((resolver) => setTimeout(resolver, 4000)),
      ]);
      await salirVigilador(token);
    } finally {
      setSaliendo(false);
      salirEnCurso.current = false;
    }
  };

  usuarioRef.current = usuario;
  salirRef.current = salir;

  const confirmarAlVolver = async () => {
    if (pidiendoBioRef.current || salirEnCurso.current) return;
    if (!usuarioRef.current?.token) return;
    pidiendoBioRef.current = true;
    setPidiendoBio(true);
    setCandado(true);
    try {
      const estado = await estadoBiometria();
      if (!usuarioRef.current?.token || salirEnCurso.current) return;
      if (!estado.disponible) {
        await salirRef.current();
        return;
      }
      const res = await confirmarPresencia();
      if (!usuarioRef.current?.token || salirEnCurso.current) return;
      if (res.ok) {
        recienConfirmo.current = Date.now();
        setCandado(false);
        return;
      }
      if (res.motivo === "reintento") return;
      await salirRef.current();
    } finally {
      pidiendoBioRef.current = false;
      setPidiendoBio(false);
    }
  };

  confirmarRef.current = confirmarAlVolver;

  useEffect(() => {
    const sub = AppState.addEventListener("change", (siguiente) => {
      if (!usuarioRef.current?.token) return;
      if (pidiendoBioRef.current || salirEnCurso.current) return;
      if (salidaPausada() || conexionCerrada()) return;
      if (Date.now() - recienConfirmo.current < 1500) return;
      if (siguiente === "background") {
        dejoLaApp.current = true;
        setCandado(true);
        const marca = ++marcaSalida.current;
        estadoBiometria()
          .then((estado) => {
            if (marca !== marcaSalida.current) return;
            if (!dejoLaApp.current) return;
            if (AppState.currentState === "active") return;
            if (!usuarioRef.current?.token || salirEnCurso.current || pidiendoBioRef.current) return;
            if (salidaPausada() || conexionCerrada()) return;
            if (!estado.disponible) {
              dejoLaApp.current = false;
              salirRef.current();
            }
          })
          .catch(() => {});
        return;
      }
      if (siguiente === "active" && dejoLaApp.current) {
        dejoLaApp.current = false;
        marcaSalida.current += 1;
        setCandado(true);
        confirmarRef.current();
      }
    });
    return () => sub.remove();
  }, []);

  return (
    <View
      style={{
        flex: 1,
        overflow: "hidden",
        backgroundColor: terminosOk ? "#445864" : "#FFFFFF",
        paddingTop: arriba,
        paddingBottom: teclado > 0 ? teclado : abajo,
      }}
    >
      <StatusBar style={terminosOk ? "light" : "dark"} />
      {lista || terminosOk === null ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator size="large" color="#0F76C4" />
        </View>
      ) : !terminosOk ? (
        <Terminos onAceptar={() => setTerminosOk(true)} />
      ) : usuario ? (
        <View style={{ flex: 1 }}>
          {pagina === "configuracion" ? (
            <Configuracion
              usuario={usuario}
              onSalir={salir}
              saliendo={saliendo}
              enFondo={enFondo}
              diag={diag}
              onVolver={() => setPagina("principal")}
              onReiniciar={reiniciar}
            />
          ) : pagina === "calendario" ? (
            <Calendario token={usuario.token} onVolver={() => setPagina("principal")} />
          ) : pagina === "asignaciones" ? (
            <Asignaciones token={usuario.token} onVolver={() => setPagina("principal")} />
          ) : pagina === "accesos" ? (
            <Accesos token={usuario.token} onVolver={() => setPagina("principal")} />
          ) : pagina === "novedades" ? (
            <Novedades
              token={usuario.token}
              alertaId={alertaNovedad}
              onVolver={() => {
                setAlertaNovedad("");
                setPagina("principal");
              }}
              onAlertaUsada={() => setAlertaNovedad("")}
            />
          ) : pagina === "rondas" && rondaId ? (
            <RondaRecorrido
              token={usuario.token}
              rondaId={rondaId}
              onVolver={() => setRondaId(null)}
            />
          ) : pagina === "rondas" ? (
            <Rondas
              token={usuario.token}
              onVolver={() => setPagina("principal")}
              onAbrir={(id) => setRondaId(id)}
            />
          ) : (
            <Principal
              usuario={usuario}
              onSalir={salir}
              saliendo={saliendo}
              onAbrirRondas={() => {
                setRondaId(null);
                setPagina("rondas");
              }}
              onAbrirAsignaciones={() => setPagina("asignaciones")}
              onAbrirAccesos={() => setPagina("accesos")}
              onAbrirCalendario={() => setPagina("calendario")}
              onAbrirNovedades={(alertaId) => {
                setAlertaNovedad(String(alertaId || ""));
                setPagina("novedades");
              }}
            />
          )}
          {pagina === "principal" || pagina === "configuracion" ? (
            <MenuInferior
              activo={pagina === "configuracion" ? "configuracion" : "home"}
              onHome={() => {
                setRondaId(null);
                setPagina("principal");
              }}
              onConfiguracion={() => setPagina("configuracion")}
              onMinimizar={pagina === "principal" ? minimizarApp : undefined}
            />
          ) : null}
          <AvisoPush />
          {candado ? (
            <View style={styles.candado}>
              <View style={styles.candadoTarjeta}>
                <Text allowFontScaling={false} style={styles.candadoTitulo}>
                  Confirmá que sos vos
                </Text>
                <Text allowFontScaling={false} style={styles.candadoTexto}>
                  Para seguir hace falta tu huella o tu cara. Si cancelás, se cierra la sesión.
                </Text>
                {pidiendoBio ? (
                  <ActivityIndicator color="#0F76C4" style={styles.candadoEspera} />
                ) : (
                  <Pressable onPress={confirmarAlVolver} style={styles.candadoBoton}>
                    <Text allowFontScaling={false} style={styles.candadoBotonTexto}>
                      Confirmar
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>
          ) : null}
        </View>
      ) : (
        <Login onIngresar={setUsuario} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  candado: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 8000,
    backgroundColor: "#445864",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  candadoTarjeta: {
    width: "100%",
    maxWidth: 360,
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    paddingHorizontal: 22,
    paddingVertical: 24,
  },
  candadoTitulo: {
    color: "#0F172A",
    fontSize: 20,
    fontWeight: "800",
  },
  candadoTexto: {
    marginTop: 8,
    color: "#475569",
    fontSize: 15,
    lineHeight: 21,
  },
  candadoEspera: {
    marginTop: 18,
    alignSelf: "flex-start",
  },
  candadoBoton: {
    marginTop: 18,
    alignSelf: "flex-start",
    backgroundColor: "#0F76C4",
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  candadoBotonTexto: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "800",
  },
});
