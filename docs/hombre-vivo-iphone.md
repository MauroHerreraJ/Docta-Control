# Hombre vivo en iPhone

Docta en Android sigue enviando los avisos por Firebase. No hay que cambiar ese camino.

En el iPhone el token no es de Firebase. Es de Apple (APNs). Cuando el teléfono es un iPhone, el servidor tiene que entregar el aviso a Apple.

## Qué manda la app

`POST /api/push/token`

Android, igual que ahora:

```json
{
  "token": "token de Firebase",
  "deviceId": "codigo del equipo"
}
```

iPhone:

```json
{
  "token": "token de Apple",
  "deviceId": "codigo del equipo",
  "platform": "ios"
}
```

Si `platform` es `"ios"`, no uses ese token en Firebase. Guardalo como token de Apple, junto con el `deviceId`.

## Clave para enviar

Mauro tiene el archivo `AuthKey_95L9HXGPJU.p8`. Hay que pasarlo por un canal privado. No lo subas al repositorio ni lo dejes en el código.

| Dato | Valor |
|---|---|
| Archivo | `AuthKey_95L9HXGPJU.p8` |
| Key ID | `95L9HXGPJU` |
| Team ID | `DHEH2FMZNB` |
| Tema del aviso (`apns-topic`) | `com.pedrodarrigo.doctacontrol` |
| Servidor | `https://api.push.apple.com` |

Esa clave es de producción. Sirve para TestFlight y para la App Store. No sirve para un iPhone instalado desde Xcode.

## Cómo autorizar el envío

Cada pedido a Apple lleva un JWT firmado con el `.p8`, algoritmo ES256.

Encabezado del JWT:

```json
{
  "alg": "ES256",
  "kid": "95L9HXGPJU"
}
```

Cuerpo del JWT:

```json
{
  "iss": "DHEH2FMZNB",
  "iat": 1700000000
}
```

`iat` es la hora actual en segundos. Apple acepta el token cerca de una hora. Se puede reutilizar hasta que venza.

## Aviso de hombre vivo

`POST https://api.push.apple.com/3/device/{token}`

Encabezados:

```
authorization: bearer {jwt}
apns-topic: com.pedrodarrigo.doctacontrol
apns-push-type: alert
apns-priority: 10
```

Cuerpo. `tipo` tiene que ser `hombre_vivo`. Si no, la app no abre el cartel. `id` y `programaId` son los mismos que ya viajan en el aviso de Android.

```json
{
  "aps": {
    "alert": {
      "title": "Hombre vivo",
      "body": "Confirmá que estás en servicio"
    },
    "sound": "default"
  },
  "tipo": "hombre_vivo",
  "id": "el id del control",
  "programaId": "el id del programa"
}
```

El cartel de la app se cierra a los 10 segundos de llegado el aviso. El envío tiene que salir en el momento en que el panel dispara el control.

## Respuestas de Apple

| Respuesta | Qué significa |
|---|---|
| `200` | Apple aceptó el aviso |
| `400` `BadDeviceToken` | El token no es de producción, o el teléfono ya no lo tiene |
| `403` `BadEnvironmentKeyInToken` | La clave `.p8` no corresponde a producción |
| `410` `Unregistered` | Hay que borrar ese token. El usuario desinstaló la app o el token venció |

Los avisos de Android no se tocan. Solo el caso `platform: "ios"` sale por este camino.
