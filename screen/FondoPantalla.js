import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ImageBackground, StyleSheet, Text } from "react-native";

const FONDOS = [
  { nombre: "Ondas", fuente: require("../assets/ondas-fondo.png"), opacidad: 0.55 },
  { nombre: "Liso", fuente: require("../assets/fondo-liso.png"), opacidad: 1 },
  { nombre: "Degradé", fuente: require("../assets/fondo-degrade.png"), opacidad: 1 },
  { nombre: "Bruma", fuente: require("../assets/fondo-bruma.png"), opacidad: 1 },
  { nombre: "Ondas amplias", fuente: require("../assets/fondo-ondas-amplias.png"), opacidad: 1 },
  { nombre: "Gotas", fuente: require("../assets/fondo-gotas.png"), opacidad: 1 },
  { nombre: "Gotas grandes", fuente: require("../assets/fondo-gotas-grandes.png"), opacidad: 1 },
  { nombre: "Logo", fuente: require("../assets/fondo-logo.png"), opacidad: 1 },
];

let indice = 0;
const oyentes = new Set();

function avisar() {
  oyentes.forEach((fn) => fn());
}

export function siguienteFondo() {
  indice = (indice + 1) % FONDOS.length;
  avisar();
}

function usarIndice() {
  return useSyncExternalStore(
    (fn) => {
      oyentes.add(fn);
      return () => oyentes.delete(fn);
    },
    () => indice,
  );
}

/** Fondo de las pantallas. Mantener apretado el título DoctaControl pasa al siguiente. */
export default function FondoPantalla({ children, style, imageStyle }) {
  const actual = usarIndice();
  const fondo = FONDOS[actual];
  const primero = useRef(true);
  const [aviso, setAviso] = useState("");

  useEffect(() => {
    if (primero.current) {
      primero.current = false;
      return undefined;
    }
    setAviso(fondo.nombre);
    const reloj = setTimeout(() => setAviso(""), 1400);
    return () => clearTimeout(reloj);
  }, [actual, fondo.nombre]);

  return (
    <ImageBackground
      source={fondo.fuente}
      style={style}
      imageStyle={[imageStyle, { opacity: fondo.opacidad }]}
      resizeMode="cover"
    >
      {children}
      {aviso ? <Text style={styles.aviso}>{aviso}</Text> : null}
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  aviso: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 28,
    textAlign: "center",
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
  },
});
