package com.pedrodarrigo.x5_DoctaControl

import android.app.ActivityOptions
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.google.firebase.messaging.RemoteMessage
import expo.modules.notifications.service.ExpoFirebaseMessagingService

/**
 * Nivel 2: con permiso de pantalla completa (o overlay) abre Acá estoy
 * sin que el vigilador navegue por la app.
 */
class AvisoFirebaseService : ExpoFirebaseMessagingService() {
  override fun onMessageReceived(remoteMessage: RemoteMessage) {
    val tipo = remoteMessage.data["tipo"]
    val cartel = tipo == "aviso-panel" || tipo == "hombre_vivo" || tipo == "caida"
    if (!cartel) {
      super.onMessageReceived(remoteMessage)
      return
    }
    try {
      AlarmaSonora.sonar(this)
    } catch (_: Exception) {
      /* ignore */
    }
    if (MainActivity.enPantalla) {
      // La activity visible abre Acá estoy. Expo también se lo pasa a JS.
      MainActivity.abrirCartel(remoteMessage.data)
      super.onMessageReceived(remoteMessage)
      return
    }
    try {
      abrirPantalla(remoteMessage.data)
    } catch (_: Exception) {
      // Un aviso no puede cerrar la app.
    }
    avisarJs(remoteMessage.data)
  }

  private fun avisarJs(data: Map<String, String>) {
    Handler(Looper.getMainLooper()).post {
      try {
        val reactContext = (application as? MainApplication)?.reactHost?.currentReactContext ?: return@post
        val aviso = Arguments.createMap().apply {
          putString("tipo", data["tipo"] ?: "")
          putString("id", data["id"] ?: "")
          putString("programaId", data["programaId"] ?: "")
          putString("title", data["title"] ?: "")
          putString("message", data["message"] ?: "")
        }
        reactContext
          .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
          .emit("avisoEnPantalla", aviso)
      } catch (_: Exception) {
        /* La activity lo vuelve a emitir si el proceso recién arranca. */
      }
    }
  }

  private fun puedePantallaCompleta(manager: NotificationManager): Boolean {
    return if (Build.VERSION.SDK_INT >= 34) {
      manager.canUseFullScreenIntent()
    } else {
      true
    }
  }

  private fun asegurarCanal(manager: NotificationManager) {
    if (Build.VERSION.SDK_INT < 26) return
    if (manager.getNotificationChannel(CANAL) != null) return
    val channel = NotificationChannel(
      CANAL,
      "Avisos críticos DoctaControl",
      NotificationManager.IMPORTANCE_MAX,
    ).apply {
      description = "Alertas de Hombre Vivo y avisos del panel"
      enableVibration(true)
      vibrationPattern = longArrayOf(0, 700, 180, 700, 180, 1100)
      lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
      setSound(
        null,
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_ALARM)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build(),
      )
    }
    manager.createNotificationChannel(channel)
  }

  private fun abrirPantalla(data: Map<String, String>) {
    val tipo = Uri.encode(data["tipo"] ?: "")
    val id = Uri.encode(data["id"] ?: "")
    val programa = Uri.encode(data["programaId"] ?: "")
    val ahora = System.currentTimeMillis()
    val intent = Intent(this, MainActivity::class.java).apply {
      action = Intent.ACTION_VIEW
      this.data = Uri.parse("docta5://aca-estoy?tipo=$tipo&id=$id&programaId=$programa&t=$ahora")
      putExtra(MainActivity.EXTRA_TIPO, data["tipo"])
      putExtra(MainActivity.EXTRA_ID, data["id"])
      putExtra(MainActivity.EXTRA_PROGRAMA, data["programaId"])
      putExtra(MainActivity.EXTRA_TITULO, data["title"])
      putExtra(MainActivity.EXTRA_MENSAJE, data["message"])
      addFlags(
        Intent.FLAG_ACTIVITY_NEW_TASK or
          Intent.FLAG_ACTIVITY_SINGLE_TOP or
          Intent.FLAG_ACTIVITY_CLEAR_TOP or
          Intent.FLAG_ACTIVITY_REORDER_TO_FRONT,
      )
    }
    val opciones = if (Build.VERSION.SDK_INT >= 34) {
      ActivityOptions.makeBasic().apply {
        setPendingIntentCreatorBackgroundActivityStartMode(
          ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED,
        )
      }.toBundle()
    } else {
      null
    }
    val aviso = PendingIntent.getActivity(
      this,
      0,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      opciones,
    )
    val manager = getSystemService(NotificationManager::class.java) ?: return
    asegurarCanal(manager)
    val titulo = data["title"]?.takeIf { it.isNotBlank() } ?: "DoctaControl"
    val cuerpo = data["message"]?.takeIf { it.isNotBlank() } ?: "ACÁ ESTOY"
    val fsi = puedePantallaCompleta(manager)
    val notif = NotificationCompat.Builder(this, CANAL)
      .setSmallIcon(R.mipmap.ic_launcher)
      .setContentTitle(titulo)
      .setContentText(cuerpo)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setCategory(NotificationCompat.CATEGORY_ALARM)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setAutoCancel(false)
      .setContentIntent(aviso)
      .setFullScreenIntent(aviso, fsi)
      .build()

    // Un solo aviso: primero se borran los anteriores del mismo canal.
    if (NotificationManagerCompat.from(this).areNotificationsEnabled()) {
      limpiarAvisos(this)
      manager.notify(AVISO_ID, notif)
    }

    val overlay = Settings.canDrawOverlays(this)
    // En primer plano siempre trae la activity. En segundo plano, solo si Android lo permite.
    if (MainActivity.enPantalla || overlay || fsi) {
      try {
        startActivity(intent)
      } catch (_: Exception) {
        // Queda la notificación de pantalla completa / heads-up.
      }
    }
  }

  companion object {
    const val AVISO_ID = 7041
    const val CANAL = "aviso-alarma-v2"

    /** Saca de la bandeja los avisos de este canal, con o sin tag. */
    fun limpiarAvisos(context: android.content.Context) {
      val manager = context.getSystemService(NotificationManager::class.java) ?: return
      if (Build.VERSION.SDK_INT >= 23) {
        for (activa in manager.activeNotifications) {
          val canal = if (Build.VERSION.SDK_INT >= 26) activa.notification.channelId else null
          if (canal != CANAL && activa.id != AVISO_ID) continue
          if (activa.tag != null) manager.cancel(activa.tag, activa.id) else manager.cancel(activa.id)
        }
      }
      manager.cancel(AVISO_ID)
    }
  }
}
