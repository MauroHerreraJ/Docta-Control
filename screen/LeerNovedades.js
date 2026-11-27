import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { createAudioPlayer, setAudioModeAsync } from "expo-audio";
import BotonVolver from "./BotonVolver";
import { useMedida } from "../util/medida";
import { novedadesDelObjetivo } from "../util/sesion";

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

function turnoDe(grupo) {
  if (!grupo?.inicio) return "";
  const fin = grupo.fin ? cuando(grupo.fin) : "";
  return fin ? `${cuando(grupo.inicio)} – ${fin}` : cuando(grupo.inicio);
}

function ymdBA(value) {
  const fecha = new Date(value);
  if (Number.isNaN(fecha.getTime())) return "";
  return fecha.toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
}

function soloHoy(grupos) {
  const hoy = ymdBA(new Date());
  return (grupos || [])
    .map((grupo) => ({
      ...grupo,
      novedades: (grupo.novedades || []).filter((novedad) => ymdBA(novedad.at) === hoy),
    }))
    .filter((grupo) => grupo.novedades.length);
}

function audioParaReproducir(url) {
  const value = String(url || "");
  if (!value.includes("res.cloudinary.com/") || !value.includes("/video/upload/")) return value;
  const withFormat = value.includes("/f_mp3/") ? value : value.replace("/video/upload/", "/video/upload/f_mp3/");
  if (/\.mp3(?=($|\?))/i.test(withFormat)) return withFormat;
  if (/\.[a-z0-9]{2,4}(?=($|\?))/i.test(withFormat)) {
    return withFormat.replace(/\.[a-z0-9]{2,4}(?=($|\?))/i, ".mp3");
  }
  return `${withFormat}.mp3`;
}

export default function LeerNovedades({ token, cuentaId, objetivo, onVolver }) {
  const { m } = useMedida();
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [grupos, setGrupos] = useState([]);
  const [fotoAbierta, setFotoAbierta] = useState("");
  const [audioActivo, setAudioActivo] = useState("");
  const playerRef = useRef(null);

  const soltarAudio = useCallback(() => {
    const player = playerRef.current;
    playerRef.current = null;
    setAudioActivo("");
    if (!player) return;
    try {
      player.pause();
    } catch {
      /* ya cerrado */
    }
    player.remove?.();
  }, []);

  const tocarAudio = useCallback(
    async (url) => {
      const src = audioParaReproducir(url);
      if (!src) return;
      if (audioActivo === src) {
        soltarAudio();
        return;
      }
      soltarAudio();
      await setAudioModeAsync({ playsInSilentMode: true, interruptionMode: "mixWithOthers" }).catch(() => {});
      const player = createAudioPlayer(src);
      playerRef.current = player;
      setAudioActivo(src);
      player.play();
    },
    [audioActivo, soltarAudio],
  );

  useEffect(() => () => soltarAudio(), [soltarAudio]);

  const cargar = useCallback(async () => {
    setError("");
    try {
      const data = await novedadesDelObjetivo(token, cuentaId);
      setGrupos(soloHoy(Array.isArray(data?.grupos) ? data.grupos : []));
    } catch (err) {
      setError(err?.message || "No se pudieron leer las novedades.");
    } finally {
      setCargando(false);
    }
  }, [token, cuentaId]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  return (
    <View style={styles.fondo}>
      <View style={[styles.cabecera, { paddingHorizontal: m(16), paddingTop: m(8) }]}>
        <BotonVolver onPress={onVolver} titulo="Leer Novedades" m={m} />
        <Text style={[styles.objetivo, { fontSize: m(15) }]} numberOfLines={1}>
          {objetivo || "Objetivo"}
        </Text>
      </View>
      {cargando ? (
        <View style={styles.centro}>
          <ActivityIndicator size="large" color="#FFFFFF" />
        </View>
      ) : error ? (
        <Text style={[styles.aviso, { margin: m(16), fontSize: m(15) }]}>{error}</Text>
      ) : grupos.length === 0 ? (
        <Text style={[styles.aviso, { margin: m(16), fontSize: m(15) }]}>
          Hoy no hay novedades en este objetivo.
        </Text>
      ) : (
        <ScrollView contentContainerStyle={{ padding: m(16), paddingBottom: m(28) }}>
          {grupos.map((grupo) => (
            <View key={`${grupo.asignacionId}-${grupo.vigiladorId}`} style={styles.grupo}>
              <Text style={styles.vigilador}>{grupo.vigilador || "Vigilador"}</Text>
              {turnoDe(grupo) ? <Text style={styles.turno}>{turnoDe(grupo)}</Text> : null}
              {(grupo.novedades || []).map((novedad) => (
                <View key={novedad._id} style={styles.nota}>
                  <Text style={styles.hora}>{cuando(novedad.at)}</Text>
                  {novedad.texto ? <Text style={styles.texto}>{novedad.texto}</Text> : null}
                  <Adjuntos
                    items={novedad.adjuntos}
                    audioActivo={audioActivo}
                    onFoto={setFotoAbierta}
                    onAudio={tocarAudio}
                  />
                </View>
              ))}
            </View>
          ))}
        </ScrollView>
      )}
      <Modal visible={Boolean(fotoAbierta)} transparent animationType="fade" onRequestClose={() => setFotoAbierta("")}>
        <Pressable style={styles.velo} onPress={() => setFotoAbierta("")}>
          <Image source={{ uri: fotoAbierta }} style={styles.grande} resizeMode="contain" />
          <Text style={styles.cerrar}>Cerrar</Text>
        </Pressable>
      </Modal>
    </View>
  );
}

function Adjuntos({ items, audioActivo, onFoto, onAudio }) {
  const lista = Array.isArray(items) ? items : [];
  const fotos = lista.filter((item) => item?.tipo === "foto" && item.url);
  const audios = lista.filter((item) => item?.tipo === "audio" && item.url);
  if (!fotos.length && !audios.length) return null;
  return (
    <View style={styles.adjuntos}>
      {fotos.length ? (
        <View style={styles.fotos}>
          {fotos.map((foto) => (
            <Pressable key={foto.url} onPress={() => onFoto(foto.url)}>
              <Image source={{ uri: foto.url }} style={styles.foto} />
            </Pressable>
          ))}
        </View>
      ) : null}
      {audios.map((audio) => {
        const src = audioParaReproducir(audio.url);
        const sonando = audioActivo === src;
        return (
          <Pressable key={audio.url} onPress={() => onAudio(audio.url)} style={styles.audio}>
            <Text style={styles.audioTexto}>{sonando ? "Pausar audio" : "Escuchar audio"}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  fondo: { flex: 1, backgroundColor: "#445864" },
  cabecera: { paddingBottom: 8 },
  objetivo: { color: "#FFFFFF", fontWeight: "700", marginTop: 8 },
  centro: { flex: 1, alignItems: "center", justifyContent: "center" },
  aviso: { color: "#FFFFFF", fontWeight: "600" },
  grupo: {
    backgroundColor: "rgba(255,255,255,0.08)",
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  vigilador: { color: "#FFFFFF", fontSize: 16, fontWeight: "800" },
  turno: { color: "#D7E2EC", fontSize: 12, marginTop: 2, marginBottom: 8 },
  nota: { borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.16)", paddingVertical: 8 },
  hora: { color: "#B7E4C7", fontSize: 12, fontWeight: "700" },
  texto: { color: "#FFFFFF", fontSize: 15, marginTop: 4 },
  adjuntos: { marginTop: 8, gap: 8 },
  fotos: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  foto: { width: 96, height: 96, borderRadius: 10, backgroundColor: "#2C3E4A" },
  audio: {
    alignSelf: "flex-start",
    backgroundColor: "#7048E8",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  audioTexto: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
  velo: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.92)",
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
  },
  grande: { width: "100%", height: "80%" },
  cerrar: { color: "#FFFFFF", fontSize: 16, fontWeight: "800", marginTop: 16 },
});
