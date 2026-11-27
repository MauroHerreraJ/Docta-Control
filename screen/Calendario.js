import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import BotonVolver from "./BotonVolver";
import { useMedida } from "../util/medida";
import { coberturaDeObjetivo, coberturaDelTurno } from "../util/sesion";

const ZONA = "America/Argentina/Buenos_Aires";
const HORAS = [12, 8, 6, 4];
const TINTAS = [
  { barra: "#38BDF8", avatar: "#E0F2FE", tinta: "#0369A1" },
  { barra: "#A78BFA", avatar: "#EDE9FE", tinta: "#6D28D9" },
  { barra: "#2DD4BF", avatar: "#CCFBF1", tinta: "#0F766E" },
];

function ymdDe(fecha) {
  return fecha.toLocaleDateString("en-CA", { timeZone: ZONA });
}

function sumarDias(ymd, n) {
  const [y, m, d] = String(ymd).split("-").map(Number);
  const fecha = new Date(Date.UTC(y, m - 1, d + n));
  const yy = fecha.getUTCFullYear();
  const mm = String(fecha.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(fecha.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

function lunesDe(ymd) {
  const [y, m, d] = String(ymd).split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return sumarDias(ymd, wd === 0 ? -6 : 1 - wd);
}

function isoDe(ymd, extra = 0) {
  const [y, m, d] = String(ymd).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + extra, 3, 0, 0)).toISOString();
}

function etiquetaRango(desde, hasta) {
  const texto = (ymd) => {
    const [y, m, d] = ymd.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d, 15)).toLocaleDateString("es-AR", {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    });
  };
  return `${texto(desde)} – ${texto(hasta)}`;
}

function horaValida(value) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value || "").trim());
  if (!match) return "";
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return "";
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function fmtMin(mins) {
  const hour = Math.floor(mins / 60) % 24;
  const minute = mins % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function slotEntre(horaDesde, horaHasta) {
  const [h1, m1] = horaDesde.split(":").map(Number);
  const [h2, m2] = horaHasta.split(":").map(Number);
  const startMin = h1 * 60 + m1;
  const endMin = h2 * 60 + m2;
  return {
    id: `${horaDesde}-${horaHasta}`,
    label: `${horaDesde.slice(0, 2)}-${horaHasta.slice(0, 2)}`,
    startMin,
    endMin,
    cruza: endMin <= startMin,
  };
}

function franjas24(inicio, horas) {
  const durH = HORAS.includes(Number(horas)) ? Number(horas) : 8;
  const hora = horaValida(inicio) || "06:00";
  const [hh, mm] = hora.split(":").map(Number);
  const base = hh * 60 + mm;
  const dur = durH * 60;
  const cantidad = Math.round((24 * 60) / dur);
  const slots = [];
  for (let i = 0; i < cantidad; i += 1) {
    const startMin = (base + i * dur) % (24 * 60);
    const endMin = (startMin + dur) % (24 * 60);
    slots.push(slotEntre(fmtMin(startMin), fmtMin(endMin)));
  }
  return slots;
}

function horasDe(item) {
  const n = Number(item?.horas);
  if (HORAS.includes(n)) return n;
  if (item?.regimen === "6x1") return 8;
  if (item?.regimen === "4x2") return 12;
  return 8;
}

function slotsDeItem(item) {
  if (item?.regimen !== "4x2" && item?.regimen !== "6x1") return [];
  const inicio = horaValida(item?.inicio) || "06:00";
  const fin = horaValida(item?.fin);
  if (fin && !HORAS.includes(Number(item?.horas))) return [slotEntre(inicio, fin)];
  return franjas24(inicio, horasDe(item));
}

function nombreFranja(slot) {
  if (slot?.cruza) return "NOCHE";
  if (slot.startMin < 12 * 60) return "MAÑANA";
  if (slot.startMin < 18 * 60) return "TARDE";
  return "NOCHE";
}

function contiene(slot, minutos) {
  if (!Number.isFinite(minutos)) return false;
  if (slot.cruza) return minutos >= slot.startMin || minutos < slot.endMin;
  return minutos >= slot.startMin && minutos < slot.endMin;
}

function partesBA(iso) {
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return null;
  const bits = new Intl.DateTimeFormat("en-GB", {
    timeZone: ZONA,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(fecha);
  const get = (type) => bits.find((parte) => parte.type === type)?.value || "";
  let hour = Number(get("hour"));
  if (hour === 24) hour = 0;
  return {
    ymd: `${get("year")}-${get("month")}-${get("day")}`,
    minutos: hour * 60 + Number(get("minute") || 0),
  };
}

function idDe(vig) {
  if (!vig) return "";
  if (typeof vig === "string") return vig;
  return String(vig._id || vig.id || "");
}

function inicialesDe(vig) {
  const nombre = String(vig?.nombre || "").trim();
  const apellido = String(vig?.apellido || "").trim();
  const palabras = [nombre, apellido].filter(Boolean).join(" ").split(/\s+/).filter(Boolean);
  if (!palabras.length) return "·";
  const segunda = palabras.length > 1 ? palabras[palabras.length - 1][0] : palabras[0][1] || "";
  return `${palabras[0][0] || ""}${segunda}`.toUpperCase();
}

function armarPuestos(calendarios, asignaciones, dias) {
  const cantidad = [1, 2, 3].includes(Number(calendarios?.cantidad)) ? Number(calendarios.cantidad) : 0;
  const items = Array.isArray(calendarios?.items) ? calendarios.items : [];
  const puestos = [];
  for (let n = 1; n <= cantidad; n += 1) {
    const item = items.find((row) => Number(row?.n) === n) || { n };
    const franjas = slotsDeItem(item).map((slot, index) => ({
      ...slot,
      titulo: nombreFranja(slot),
      tinta: index % TINTAS.length,
      celdas: Object.fromEntries(dias.map((dia) => [dia, []])),
    }));
    puestos.push({
      n,
      nombre: String(item.nombre || "").trim() || `Turno ${n}`,
      franjas,
    });
  }
  for (const row of asignaciones || []) {
    const estado = String(row?.estado || "");
    if (estado !== "programado" && estado !== "activa" && estado !== "franco") continue;
    const cal = [2, 3].includes(Number(row.calendario)) ? Number(row.calendario) : 1;
    const puesto = puestos.find((item) => item.n === cal);
    const cuando = partesBA(row.inicio);
    if (!puesto || !cuando) continue;
    const franja = puesto.franjas.find((slot) => contiene(slot, cuando.minutos));
    if (!franja?.celdas[cuando.ymd]) continue;
    franja.celdas[cuando.ymd].push(row);
  }
  return puestos;
}

export default function Calendario({ token, cuentaId, onVolver }) {
  const { m, width, height } = useMedida();
  const apaisado = width > height;
  const hoy = ymdDe(new Date());
  const [lunes, setLunes] = useState(() => lunesDe(hoy));
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const anchoFranja = apaisado ? 28 : m(40);
  const pad = apaisado ? 6 : m(10);
  const minCelda = apaisado ? 18 : 28;
  const libres = Math.max(minCelda * 7, width - pad * 2 - anchoFranja);
  const semanas = apaisado ? Math.max(2, Math.min(4, Math.floor(libres / minCelda / 7))) : 1;
  const anchoCelda = Math.floor(libres / (semanas * 7));
  const altoCabeza = apaisado ? 16 : m(28);
  const altoCelda = apaisado ? 18 : m(30);
  const mBarra = apaisado ? (n) => Math.max(8, Math.round(n * 0.7)) : m;

  const cargar = useCallback(async () => {
    setError("");
    try {
      const desde = isoDe(lunes, -1);
      const hasta = isoDe(sumarDias(lunes, semanas * 7), 1);
      const data = cuentaId
        ? await coberturaDeObjetivo(token, cuentaId, desde, hasta)
        : await coberturaDelTurno(token, desde, hasta);
      setDatos(data);
    } catch (err) {
      setError(err?.message || "No se pudo cargar la cobertura.");
    } finally {
      setCargando(false);
    }
  }, [token, cuentaId, lunes, semanas]);

  useEffect(() => {
    setCargando(true);
    cargar();
  }, [cargar]);

  const dias = useMemo(
    () => Array.from({ length: semanas * 7 }, (_, i) => sumarDias(lunes, i)),
    [lunes, semanas],
  );
  const puestos = useMemo(
    () => armarPuestos(datos?.calendarios, datos?.asignaciones, dias),
    [datos, dias],
  );
  const vacios = useMemo(() => {
    let n = 0;
    for (const puesto of puestos) {
      for (const franja of puesto.franjas) {
        for (const dia of dias) {
          if (!franja.celdas[dia]?.length) n += 1;
        }
      }
    }
    return n;
  }, [puestos, dias]);

  const yoId = String(datos?.vigiladorId || "");
  const paso = semanas * 7;

  return (
    <View style={styles.root}>
      {apaisado ? null : (
        <Text style={[styles.titulo, { fontSize: m(18), marginTop: m(8) }]}>DoctaControl</Text>
      )}
      <View style={[styles.barra, { paddingHorizontal: pad, marginTop: apaisado ? 4 : m(4) }]}>
        <BotonVolver m={mBarra} onPress={onVolver} />
        <Text style={[styles.objetivo, { fontSize: apaisado ? 13 : m(15), marginLeft: 8 }]} numberOfLines={1}>
          {datos?.objetivo || "Cobertura"}
        </Text>
        <View style={styles.leyenda}>
          <View style={styles.leyendaItem}>
            <View style={[styles.muestra, styles.muestraYo]} />
            <Text style={[styles.leyendaTexto, { fontSize: apaisado ? 10 : m(11) }]}>Vos</Text>
          </View>
          <View style={styles.leyendaItem}>
            <View style={[styles.muestra, styles.muestraOtro]} />
            <Text style={[styles.leyendaTexto, { fontSize: apaisado ? 10 : m(11) }]}>Otro</Text>
          </View>
          <Text style={[styles.leyendaTexto, { fontSize: apaisado ? 10 : m(11) }]}>
            {puestos.length ? `${vacios} libres` : ""}
          </Text>
        </View>
      </View>
      {cargando && !datos ? (
        <View style={styles.centro}>
          <ActivityIndicator size="large" color="#0F76C4" />
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: pad, paddingBottom: apaisado ? 8 : m(16) }}>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.nav}>
            <Pressable onPress={() => setLunes((actual) => sumarDias(actual, -paso))} hitSlop={8}>
              <Text style={[styles.navTexto, { fontSize: apaisado ? 12 : m(12) }]}>‹</Text>
            </Pressable>
            <Text style={[styles.rango, { fontSize: apaisado ? 12 : m(13) }]}>
              {etiquetaRango(lunes, sumarDias(lunes, paso - 1))}
            </Text>
            <Pressable onPress={() => setLunes((actual) => sumarDias(actual, paso))} hitSlop={8}>
              <Text style={[styles.navTexto, { fontSize: apaisado ? 12 : m(12) }]}>›</Text>
            </Pressable>
            <Pressable onPress={() => setLunes(lunesDe(hoy))} hitSlop={6}>
              <Text style={[styles.hoyLink, { fontSize: apaisado ? 11 : m(12) }]}>Hoy</Text>
            </Pressable>
          </View>

          {!datos?.objetivo ? (
            <Text style={[styles.vacio, { fontSize: m(14), marginTop: m(20) }]}>
              No tenés un objetivo asignado para ver la cobertura.
            </Text>
          ) : puestos.length === 0 ? (
            <Text style={[styles.vacio, { fontSize: m(14), marginTop: m(20) }]}>
              Este objetivo todavía no tiene turnos armados.
            </Text>
          ) : (
            puestos.map((puesto) => (
              <View key={puesto.n} style={[styles.puesto, { marginTop: apaisado ? 6 : m(10), borderRadius: apaisado ? 6 : m(10) }]}>
                <Text style={[styles.puestoNombre, { fontSize: apaisado ? 11 : m(14), paddingHorizontal: 8, paddingVertical: apaisado ? 2 : m(6) }]}>
                  {puesto.nombre}
                </Text>
                {puesto.franjas.length === 0 ? (
                  <Text style={[styles.vacio, { fontSize: m(13), padding: m(12) }]}>Este turno no tiene horario.</Text>
                ) : (
                  <View style={styles.grillaFila}>
                    <View style={{ width: anchoFranja }}>
                      <View style={[styles.esquina, { height: altoCabeza }]}>
                        <Text style={[styles.franjaTitulo, { fontSize: 8 }]}> </Text>
                      </View>
                      {puesto.franjas.map((franja) => (
                        <View key={franja.id} style={[styles.franja, { height: altoCelda, borderTopWidth: StyleSheet.hairlineWidth }]}>
                          <View style={[styles.franjaBarra, { backgroundColor: TINTAS[franja.tinta].barra }]} />
                          <Text style={[styles.franjaHora, { fontSize: apaisado ? 9 : m(10), color: TINTAS[franja.tinta].tinta }]}>
                            {franja.label.slice(0, 2)}
                          </Text>
                        </View>
                      ))}
                    </View>
                    <View style={{ flex: 1 }}>
                        <View style={styles.diasFila}>
                          {dias.map((dia, index) => {
                            const esHoy = dia === hoy;
                            return (
                              <View key={dia} style={[styles.diaCabeza, { width: anchoCelda, height: altoCabeza }, esHoy && styles.diaHoy, index % 7 === 0 && styles.corte]}>
                                <Text
                                  numberOfLines={1}
                                  style={[styles.diaNombre, { fontSize: apaisado ? 8 : m(9) }, esHoy && styles.diaNombreHoy]}
                                >
                                  {Number(dia.slice(-2))}
                                </Text>
                              </View>
                            );
                          })}
                        </View>
                        {puesto.franjas.map((franja) => (
                          <View key={franja.id} style={styles.diasFila}>
                            {dias.map((dia, index) => {
                              const lista = franja.celdas[dia] || [];
                              const propio = lista.find((row) => idDe(row.vigiladorId) === yoId);
                              const row = propio || lista[0];
                              const mio = Boolean(propio);
                              return (
                                <View
                                  key={`${franja.id}-${dia}`}
                                  style={[
                                    styles.celda,
                                    { width: anchoCelda, height: altoCelda },
                                    dia === hoy && styles.diaHoy,
                                    index % 7 === 0 && styles.corte,
                                  ]}
                                >
                                  {row ? (
                                    <View style={[styles.marca, mio ? styles.marcaYo : styles.marcaOtro]}>
                                      <Text style={[styles.marcaTexto, { fontSize: apaisado ? 8 : m(10) }, mio && styles.marcaTextoYo]}>
                                        {inicialesDe(row.vigiladorId)}
                                      </Text>
                                    </View>
                                  ) : (
                                    <View style={styles.libre} />
                                  )}
                                </View>
                              );
                            })}
                          </View>
                        ))}
                      </View>
                    </View>
                )}
              </View>
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#F4F7FB" },
  titulo: { textAlign: "center", color: "#1E293B", fontWeight: "700" },
  barra: { flexDirection: "row", alignItems: "center", marginBottom: 2 },
  centro: { flex: 1, alignItems: "center", justifyContent: "center" },
  error: {
    backgroundColor: "#FEF3C7",
    color: "#92400E",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 8,
    overflow: "hidden",
  },
  objetivo: { flex: 1, minWidth: 0, color: "#0F172A", fontWeight: "800" },
  leyenda: { flexDirection: "row", alignItems: "center", gap: 8, marginLeft: 8 },
  leyendaItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  leyendaTexto: { color: "#475569", fontWeight: "700" },
  muestra: { width: 12, height: 12, borderRadius: 3 },
  muestraYo: { backgroundColor: "#0F76C4" },
  muestraOtro: { backgroundColor: "#E2E8F0", borderWidth: 1, borderColor: "#CBD5E1" },
  muestraLibre: { backgroundColor: "#FFFFFF", borderWidth: 1, borderStyle: "dashed", borderColor: "#CBD5E1" },
  nav: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, marginBottom: 4 },
  navTexto: { color: "#0F76C4", fontWeight: "700" },
  rango: { color: "#0F172A", fontWeight: "800", textAlign: "center", flexShrink: 1 },
  hoyLink: { color: "#64748B", fontWeight: "700" },
  vacio: { color: "#64748B", textAlign: "center" },
  puesto: { overflow: "hidden", borderWidth: 1, borderColor: "#E2E8F0", backgroundColor: "#FFFFFF" },
  puestoNombre: { backgroundColor: "#E8EEF5", color: "#0F172A", fontWeight: "800" },
  grillaFila: { flexDirection: "row" },
  esquina: { justifyContent: "flex-end", paddingBottom: 1, paddingLeft: 2, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: "#E2E8F0" },
  franja: { flexDirection: "row", alignItems: "center", borderColor: "#E2E8F0" },
  franjaBarra: { width: 3, alignSelf: "stretch", marginRight: 3 },
  franjaTitulo: { color: "#64748B", fontWeight: "800" },
  franjaHora: { color: "#0F172A", fontWeight: "800" },
  diasFila: { flexDirection: "row" },
  diaCabeza: { alignItems: "center", justifyContent: "center", borderBottomWidth: StyleSheet.hairlineWidth, borderLeftWidth: StyleSheet.hairlineWidth, borderColor: "#E2E8F0" },
  diaHoy: { backgroundColor: "#F0F7FC" },
  corte: { borderLeftColor: "#94A3B8" },
  diaNombre: { color: "#64748B", fontWeight: "800" },
  diaNombreHoy: { color: "#0F76C4" },
  diaNumeroTexto: { color: "#334155", fontWeight: "800", marginTop: 1 },
  diaNumeroTextoHoy: { color: "#0F76C4" },
  celda: { padding: 1, borderTopWidth: StyleSheet.hairlineWidth, borderLeftWidth: StyleSheet.hairlineWidth, borderColor: "#E2E8F0" },
  marca: { flex: 1, borderRadius: 3, alignItems: "center", justifyContent: "center" },
  marcaYo: { backgroundColor: "#0F76C4" },
  marcaOtro: { backgroundColor: "#F1F5F9", borderWidth: 1, borderColor: "#E2E8F0" },
  marcaTexto: { color: "#64748B", fontWeight: "800" },
  marcaTextoYo: { color: "#FFFFFF" },
  libre: {
    flex: 1,
    borderRadius: 6,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: "#E2E8F0",
  },
});
