package com.sendercrm.smsgateway

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.telephony.SmsManager
import fi.iki.elonen.NanoHTTPD
import org.json.JSONObject
import java.util.UUID

class SmsServerService : Service() {

    companion object {
        const val PORT = 8080
        private const val CHANNEL_ID = "sender_sms_gateway_channel"
        private const val NOTIFICATION_ID = 1001
    }

    private var httpServer: SmsHttpServer? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        val notification = buildNotification("Listening on port $PORT")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }

        httpServer = SmsHttpServer(PORT).apply {
            start(NanoHTTPD.SOCKET_READ_TIMEOUT, false)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        return START_STICKY
    }

    override fun onDestroy() {
        httpServer?.stop()
        httpServer = null
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "SenderCRM SMS Gateway",
                NotificationManager.IMPORTANCE_LOW
            )
            val manager = getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(content: String): Notification {
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        return builder
            .setContentTitle("SenderSMS Gateway Active")
            .setContentText(content)
            .setSmallIcon(android.R.drawable.ic_dialog_email)
            .setOngoing(true)
            .build()
    }

    private inner class SmsHttpServer(port: Int) : NanoHTTPD("127.0.0.1", port) {
        override fun serve(session: IHTTPSession): Response {
            return try {
                when {
                    session.method == Method.GET && session.uri == "/health" -> {
                        jsonResponse(Response.Status.OK, JSONObject().put("status", "ok"))
                    }

                    session.method == Method.POST && session.uri == "/send" -> {
                        val files = HashMap<String, String>()
                        session.parseBody(files)
                        val bodyStr = files["postData"] ?: "{}"
                        val json = JSONObject(bodyStr)
                        val to = json.optString("to", "").trim()
                        val message = json.optString("message", "").trim()

                        if (to.isEmpty() || message.isEmpty()) {
                            return jsonResponse(
                                Response.Status.BAD_REQUEST,
                                JSONObject().put("status", "error").put("error", "Missing 'to' or 'message'")
                            )
                        }

                        val smsManager: SmsManager = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                            applicationContext.getSystemService(SmsManager::class.java)
                        } else {
                            @Suppress("DEPRECATION")
                            SmsManager.getDefault()
                        }

                        val parts = smsManager.divideMessage(message)
                        if (parts.size > 1) {
                            smsManager.sendMultipartTextMessage(to, null, parts, null, null)
                        } else {
                            smsManager.sendTextMessage(to, null, message, null, null)
                        }

                        val msgId = "apk-${UUID.randomUUID().toString().take(8)}"
                        jsonResponse(
                            Response.Status.OK,
                            JSONObject().put("status", "success").put("id", msgId)
                        )
                    }

                    else -> {
                        jsonResponse(
                            Response.Status.NOT_FOUND,
                            JSONObject().put("status", "error").put("error", "Not found")
                        )
                    }
                }
            } catch (e: Exception) {
                jsonResponse(
                    Response.Status.INTERNAL_ERROR,
                    JSONObject().put("status", "error").put("error", e.message ?: "Unknown error")
                )
            }
        }

        private fun jsonResponse(status: Response.IStatus, payload: JSONObject): Response {
            return newFixedLengthResponse(status, "application/json", payload.toString())
        }
    }
}
