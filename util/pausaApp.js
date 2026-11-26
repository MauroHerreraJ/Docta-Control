let pausas = 0;

/** Permisos, cámara y otros diálogos del sistema no son “salir de la app”. */
export function salidaPausada() {
  return pausas > 0;
}

export async function duranteSalidaExterna(tarea) {
  pausas += 1;
  try {
    return await tarea();
  } finally {
    setTimeout(() => {
      pausas = Math.max(0, pausas - 1);
    }, 700);
  }
}
