package com.sendercrm.smsgateway

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

class MainActivity : Activity() {

    private lateinit var statusText: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        statusText = TextView(this).apply {
            text = "SenderSMS Gateway — Ready\nPort: ${SmsServerService.PORT}"
            textSize = 16f
            setPadding(0, 0, 0, 32)
        }

        val startBtn = Button(this).apply {
            text = "Start SMS Gateway Service"
            setOnClickListener { ensurePermissionsAndStart() }
        }

        val stopBtn = Button(this).apply {
            text = "Stop Service"
            setOnClickListener {
                stopService(Intent(this@MainActivity, SmsServerService::class.java))
                statusText.text = "Service Stopped"
            }
        }

        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 64, 48, 48)
            addView(statusText)
            addView(startBtn)
            addView(stopBtn)
        }

        setContentView(layout)
        ensurePermissionsAndStart()
    }

    private fun ensurePermissionsAndStart() {
        val needed = mutableListOf(Manifest.permission.SEND_SMS)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS)
        }

        val missing = needed.filter {
            checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED
        }

        if (missing.isNotEmpty()) {
            requestPermissions(missing.toTypedArray(), 101)
            return
        }

        startGatewayService()
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 101 &&
            checkSelfPermission(Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED
        ) {
            startGatewayService()
        } else {
            statusText.text = "SEND_SMS permission denied. Cannot start gateway."
        }
    }

    private fun startGatewayService() {
        val intent = Intent(this, SmsServerService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(intent)
        } else {
            startService(intent)
        }
        statusText.text = "Running on http://127.0.0.1:${SmsServerService.PORT}\nEndpoints: GET /health, POST /send"
    }
}
