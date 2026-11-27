import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, DeviceEventEmitter, ScrollView, StyleSheet, Text, View } from "react-native";
import BotonVolver from "./BotonVolver";
import { useMedida } from "../util/medida";
import { alertasDeLaEmpresa } from "../util/sesion";

function cuando(value) {
  const fecha = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(fecha.getTime())) return "—";
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(fecha);
}

function tipoDe(tipo) {
  return tipo === "panico" ? "Pánico" : "Objetivo";
}

function estadoDe(estado) {
  return estado === "atendida" ? "Atendida" : "Nueva";
}

export default function AlertasEmpresa({ token, empresaId, onVolver }) {
  const { m } = useMedida();
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [filas, setFilas] = useState([]);

  const cargar = useCallback(async () => {
    setError("");
    try {
      const data = await alertasDeLaEmpresa(token, empresaId);
      setFilas(Array.isArray(data?.alertas) ? data.alertas : []);
    } catch (err) {
      setError(err?.message || "No se pudieron cargar las alertas.");
    } finally {
      setCargando(false);
    }
  }, [token, empresaId]);

  useEffect(() => {
    cargar();
    const timer = setInterval(cargar, 8000);
    const sub = DeviceEventEmitter.addListener("alertaEmpresa", () => {
      cargar();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [cargar]);

  return (
    <View style={styles.fondo}>
      <View style={[styles.cabecera, { paddingHorizontal: m(16), paddingTop: m(8) }]}>
        <BotonVolver onPress={onVolver} titulo="Alertas" m={m} />
        <Text style={[styles.bajada, { fontSize: m(13) }]}>Todos los objetivos de la empresa</Text>
      </View>
      {cargando ? (
        <View style={styles.centro}>
          <ActivityIndicator size="large" color="#FFFFFF" />
        </View>
      ) : error ? (
        <Text style={[styles.aviso, { margin: m(16), fontSize: m(15) }]}>{error}</Text>
      ) : filas.length === 0 ? (
        <Text style={[styles.aviso, { margin: m(16), fontSize: m(15) }]}>
          No hay alertas de esta empresa.
        </Text>
      ) : (
        <ScrollView contentContainerStyle={{ padding: m(12), paddingBottom: m(28) }}>
          <ScrollView horizontal showsHorizontalScrollIndicator>
            <View>
              <View style={styles.fila}>
                <Text style={[styles.th, styles.cuando]}>Cuando</Text>
                <Text style={[styles.th, styles.persona]}>Vigilador</Text>
                <Text style={[styles.th, styles.objetivo]}>Objetivo</Text>
                <Text style={[styles.th, styles.tipo]}>Tipo</Text>
                <Text style={[styles.th, styles.estado]}>Estado</Text>
              </View>
              {filas.map((fila) => (
                <View key={fila._id} style={styles.fila}>
                  <Text style={[styles.td, styles.cuando]}>{cuando(fila.at)}</Text>
                  <Text style={[styles.td, styles.persona]} numberOfLines={2}>
                    {fila.vigilador || "—"}
                  </Text>
                  <Text style={[styles.td, styles.objetivo]} numberOfLines={2}>
                    {fila.objetivo || "—"}
                  </Text>
                  <Text style={[styles.td, styles.tipo]}>{tipoDe(fila.tipo)}</Text>
                  <Text
                    style={[
                      styles.td,
                      styles.estado,
                      fila.estado === "atendida" ? styles.atendida : styles.nueva,
                    ]}
                  >
                    {estadoDe(fila.estado)}
                  </Text>
                </View>
              ))}
            </View>
          </ScrollView>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fondo: { flex: 1, backgroundColor: "#445864" },
  cabecera: { paddingBottom: 4 },
  bajada: { color: "#D7E2EC", fontWeight: "600", marginTop: 6 },
  centro: { flex: 1, alignItems: "center", justifyContent: "center" },
  aviso: { color: "#FFFFFF", fontWeight: "600" },
  fila: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.18)" },
  th: { color: "#D7E2EC", fontWeight: "800", fontSize: 12, paddingVertical: 8, paddingHorizontal: 8 },
  td: { color: "#FFFFFF", fontSize: 13, paddingVertical: 10, paddingHorizontal: 8 },
  cuando: { width: 108 },
  persona: { width: 130 },
  objetivo: { width: 150 },
  tipo: { width: 84 },
  estado: { width: 88 },
  nueva: { color: "#FFD0D0", fontWeight: "700" },
  atendida: { color: "#B7E4C7" },
});
