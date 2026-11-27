import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import BotonVolver from "./BotonVolver";
import { useMedida } from "../util/medida";
import { crearNovedadEnObjetivo } from "../util/sesion";

export default function GenerarNovedades({ token, cuentaId, objetivo, onVolver }) {
  const { m } = useMedida();
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);

  const enviar = async () => {
    const nota = texto.trim();
    if (!nota || enviando) return;
    if (!cuentaId) {
      Alert.alert("Objetivo", "Elegí un objetivo para cargar la novedad.");
      return;
    }
    setEnviando(true);
    try {
      await crearNovedadEnObjetivo(token, cuentaId, nota);
      setTexto("");
      Alert.alert("Lista", "La novedad quedó en el objetivo.");
    } catch (error) {
      Alert.alert("No se guardó", error?.message || "No se pudo cargar la novedad.");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.fondo} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={[styles.cabecera, { paddingHorizontal: m(16), paddingTop: m(8) }]}>
        <BotonVolver onPress={onVolver} titulo="Generar Novedades" m={m} />
        <Text style={[styles.objetivo, { fontSize: m(15) }]} numberOfLines={1}>
          {objetivo || "Objetivo"}
        </Text>
      </View>
      <View style={{ padding: m(16), gap: m(12) }}>
        <TextInput
          value={texto}
          onChangeText={setTexto}
          placeholder="Escribí la novedad"
          placeholderTextColor="#94A3B8"
          multiline
          maxLength={2000}
          style={[styles.caja, { minHeight: m(140), fontSize: m(16) }]}
        />
        <Pressable
          onPress={enviar}
          disabled={enviando || !texto.trim()}
          style={[styles.boton, (enviando || !texto.trim()) && styles.botonOff]}
        >
          {enviando ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.botonTexto}>Guardar novedad</Text>
          )}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fondo: { flex: 1, backgroundColor: "#445864" },
  cabecera: { paddingBottom: 8 },
  objetivo: { color: "#FFFFFF", fontWeight: "700", marginTop: 8 },
  caja: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    padding: 14,
    color: "#0F172A",
    textAlignVertical: "top",
  },
  boton: {
    backgroundColor: "#7048E8",
    borderRadius: 12,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  botonOff: { opacity: 0.55 },
  botonTexto: { color: "#FFFFFF", fontSize: 16, fontWeight: "800" },
});
