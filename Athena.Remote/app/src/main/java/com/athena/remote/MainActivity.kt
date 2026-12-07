package com.athena.remote

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.Editable
import android.text.TextWatcher
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    private val prefs by lazy { getSharedPreferences("athena_remote_prefs", Context.MODE_PRIVATE) }
    private val io = Executors.newCachedThreadPool()
    private val mainHandler = Handler(Looper.getMainLooper())

    private lateinit var tvStatusBadge: TextView
    private lateinit var btnModeWifi: Button
    private lateinit var btnModeVpn: Button
    private lateinit var etWifiUrl: EditText
    private lateinit var etVpnUrl: EditText
    private lateinit var btnTestHealth: Button
    private lateinit var cardPairing: LinearLayout
    private lateinit var etDeviceName: EditText
    private lateinit var etConnectionId: EditText
    private lateinit var etPairingCode: EditText
    private lateinit var btnPair: Button
    private lateinit var cardConsole: LinearLayout
    private lateinit var cardPermission: LinearLayout
    private lateinit var tvPermissionTitle: TextView
    private lateinit var tvPermissionDetail: TextView
    private lateinit var etPermissionExplain: EditText
    private lateinit var btnPermAllow: Button
    private lateinit var btnPermDeny: Button
    private lateinit var btnPermExplain: Button
    private lateinit var tvPairedInfo: TextView
    private lateinit var btnUnpair: Button
    private lateinit var etPrompt: EditText
    private lateinit var btnSendPrompt: Button
    private lateinit var tvLog: TextView

    private var activeMode = "wifi"
    private var token: String = ""
    private var deviceName: String = ""
    private var pendingPermissionId: String = ""
    @Volatile private var sseGen = 0
    private var typingRunnable: Runnable? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        ensureNotificationChannel()
        requestNotificationPermissionIfNeeded()

        tvStatusBadge = findViewById(R.id.tvStatusBadge)
        btnModeWifi = findViewById(R.id.btnModeWifi)
        btnModeVpn = findViewById(R.id.btnModeVpn)
        etWifiUrl = findViewById(R.id.etWifiUrl)
        etVpnUrl = findViewById(R.id.etVpnUrl)
        btnTestHealth = findViewById(R.id.btnTestHealth)
        cardPairing = findViewById(R.id.cardPairing)
        etDeviceName = findViewById(R.id.etDeviceName)
        etConnectionId = findViewById(R.id.etConnectionId)
        etPairingCode = findViewById(R.id.etPairingCode)
        btnPair = findViewById(R.id.btnPair)
        cardConsole = findViewById(R.id.cardConsole)
        cardPermission = findViewById(R.id.cardPermission)
        tvPermissionTitle = findViewById(R.id.tvPermissionTitle)
        tvPermissionDetail = findViewById(R.id.tvPermissionDetail)
        etPermissionExplain = findViewById(R.id.etPermissionExplain)
        btnPermAllow = findViewById(R.id.btnPermAllow)
        btnPermDeny = findViewById(R.id.btnPermDeny)
        btnPermExplain = findViewById(R.id.btnPermExplain)
        tvPairedInfo = findViewById(R.id.tvPairedInfo)
        btnUnpair = findViewById(R.id.btnUnpair)
        etPrompt = findViewById(R.id.etPrompt)
        btnSendPrompt = findViewById(R.id.btnSendPrompt)
        tvLog = findViewById(R.id.tvLog)

        etWifiUrl.setText(prefs.getString("wifi_url", ""))
        etVpnUrl.setText(prefs.getString("vpn_url", ""))
        etDeviceName.setText(prefs.getString("device_name", Build.MODEL ?: "Android Phone"))
        activeMode = prefs.getString("active_mode", "wifi") ?: "wifi"
        token = prefs.getString("token", "") ?: ""
        deviceName = prefs.getString("paired_name", "") ?: ""

        applyModeUI()
        updatePairedUI()

        btnModeWifi.setOnClickListener {
            activeMode = "wifi"
            saveUrls()
            applyModeUI()
            if (token.isNotBlank()) restartEventStream()
        }

        btnModeVpn.setOnClickListener {
            activeMode = "vpn"
            saveUrls()
            applyModeUI()
            if (token.isNotBlank()) restartEventStream()
        }

        btnTestHealth.setOnClickListener {
            saveUrls()
            val url = currentBaseUrl()
            if (url.isBlank()) {
                appendLog("Enter a ${activeMode.uppercase()} URL first.")
                return@setOnClickListener
            }
            setStatus("Checking...", R.color.accent_cyan)
            io.execute {
                val res = RemoteClient.checkHealth(url)
                mainHandler.post {
                    if (res.ok) {
                        setStatus("Reachable", R.color.status_online)
                        appendLog("Health OK (${activeMode.uppercase()}): ${res.message}")
                    } else {
                        setStatus("Offline", R.color.status_offline)
                        appendLog("Health failed ($url): ${res.message}")
                    }
                }
            }
        }

        btnPair.setOnClickListener {
            performPair()
        }

        handleDeepLink(intent)

        btnUnpair.setOnClickListener {
            sseGen++
            token = ""
            deviceName = ""
            prefs.edit().remove("token").remove("paired_name").apply()
            setStatus("Offline", R.color.status_offline)
            updatePairedUI()
            appendLog("Unpaired local session.")
        }

        etPrompt.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: Editable?) {
                if (token.isBlank()) return
                val text = s?.toString() ?: ""
                typingRunnable?.let { mainHandler.removeCallbacks(it) }
                val r = Runnable {
                    val url = currentBaseUrl()
                    if (url.isNotBlank()) {
                        io.execute {
                            RemoteClient.sendTyping(url, token, text.isNotBlank(), text)
                        }
                    }
                }
                typingRunnable = r
                mainHandler.postDelayed(r, 350)
            }
        })

        btnSendPrompt.setOnClickListener {
            saveUrls()
            val url = currentBaseUrl()
            val prompt = etPrompt.text.toString().trim()
            if (url.isBlank() || token.isBlank() || prompt.isEmpty()) return@setOnClickListener
            btnSendPrompt.isEnabled = false
            io.execute {
                val res = RemoteClient.sendPrompt(url, token, prompt)
                mainHandler.post {
                    btnSendPrompt.isEnabled = true
                    if (res.ok) {
                        etPrompt.setText("")
                        appendLog("You -> $prompt")
                    } else {
                        appendLog("Send failed: ${res.message}")
                    }
                }
            }
        }

        btnPermAllow.setOnClickListener { sendPermissionAction("allow") }
        btnPermDeny.setOnClickListener { sendPermissionAction("deny") }
        btnPermExplain.setOnClickListener { sendPermissionAction("explain") }

        if (token.isNotBlank() && currentBaseUrl().isNotBlank()) {
            restartEventStream()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleDeepLink(intent)
    }

    private fun handleDeepLink(intent: Intent?) {
        val uri = intent?.data ?: return
        val scannedUrl = uri.getQueryParameter("url")?.trim().orEmpty()
        val scannedId = uri.getQueryParameter("id")?.trim().orEmpty()
        val scannedCode = uri.getQueryParameter("code")?.trim().orEmpty()
        if (scannedUrl.isBlank() && scannedCode.isBlank()) return

        if (scannedUrl.isNotBlank()) {
            val cleanUrl = RemoteClient.normalizeBaseUrl(scannedUrl)
            val isVpn = cleanUrl.contains("://100.")
            activeMode = if (isVpn) "vpn" else "wifi"
            if (isVpn) etVpnUrl.setText(cleanUrl) else etWifiUrl.setText(cleanUrl)
            applyModeUI()
        }
        if (scannedId.isNotBlank()) etConnectionId.setText(scannedId.uppercase())
        if (scannedCode.isNotBlank()) etPairingCode.setText(scannedCode)
        saveUrls()
        appendLog("QR scanned: filled ${if (scannedId.isNotBlank()) scannedId.uppercase() else "details"}")
        if (scannedUrl.isNotBlank() && scannedCode.isNotBlank()) {
            performPair()
        }
    }

    private fun performPair() {
        saveUrls()
        val url = currentBaseUrl()
        val connId = etConnectionId.text.toString().trim().uppercase()
        etConnectionId.setText(connId)
        val code = etPairingCode.text.toString()
        val name = etDeviceName.text.toString()
        if (url.isBlank() || code.isBlank()) {
            appendLog("Enter server URL and 6-digit pairing code.")
            return
        }
        btnPair.isEnabled = false
        appendLog("Pairing with $url...")
        io.execute {
            val res = RemoteClient.pair(url, connId, code, name)
            mainHandler.post {
                btnPair.isEnabled = true
                if (res.ok) {
                    token = res.token
                    deviceName = res.deviceName
                    prefs.edit()
                        .putString("token", token)
                        .putString("paired_name", deviceName)
                        .apply()
                    etPairingCode.setText("")
                    updatePairedUI()
                    appendLog("Paired as $deviceName!")
                    restartEventStream()
                } else {
                    appendLog("Pair failed: ${res.error}")
                }
            }
        }
    }

    override fun onDestroy() {
        sseGen++
        io.shutdownNow()
        super.onDestroy()
    }

    private fun currentBaseUrl(): String {
        val raw = if (activeMode == "vpn") etVpnUrl.text.toString() else etWifiUrl.text.toString()
        return RemoteClient.normalizeBaseUrl(raw)
    }

    private fun saveUrls() {
        prefs.edit()
            .putString("wifi_url", etWifiUrl.text.toString().trim())
            .putString("vpn_url", etVpnUrl.text.toString().trim())
            .putString("device_name", etDeviceName.text.toString().trim())
            .putString("active_mode", activeMode)
            .apply()
    }

    private fun applyModeUI() {
        val isWifi = activeMode == "wifi"
        btnModeWifi.setBackgroundColor(ContextCompat.getColor(this, if (isWifi) R.color.accent_blue else R.color.bg_input))
        btnModeVpn.setBackgroundColor(ContextCompat.getColor(this, if (!isWifi) R.color.accent_blue else R.color.bg_input))
        btnModeWifi.setTextColor(ContextCompat.getColor(this, if (isWifi) R.color.text_bright else R.color.text_secondary))
        btnModeVpn.setTextColor(ContextCompat.getColor(this, if (!isWifi) R.color.text_bright else R.color.text_secondary))
    }

    private fun updatePairedUI() {
        val paired = token.isNotBlank()
        cardPairing.visibility = if (paired) View.GONE else View.VISIBLE
        cardConsole.visibility = if (paired) View.VISIBLE else View.GONE
        tvPairedInfo.text = "Connected: ${deviceName.ifBlank { "Android Phone" }} (${activeMode.uppercase()})"
    }

    private fun setStatus(label: String, colorRes: Int) {
        tvStatusBadge.text = label
        tvStatusBadge.setTextColor(ContextCompat.getColor(this, colorRes))
    }

    private fun appendLog(line: String) {
        val ts = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date())
        val prev = tvLog.text.toString()
        val next = "[$ts] $line\n$prev"
        tvLog.text = next.take(3500)
    }

    private fun sendPermissionAction(action: String) {
        val reqId = pendingPermissionId
        val url = currentBaseUrl()
        if (reqId.isBlank() || url.isBlank() || token.isBlank()) return
        val explanation = etPermissionExplain.text.toString().trim()
        if (action == "explain" && explanation.isEmpty()) {
            appendLog("Write an explanation for the AI first.")
            return
        }
        setPermissionButtonsEnabled(false)
        io.execute {
            val res = RemoteClient.sendPermissionDecision(url, token, reqId, action, explanation)
            mainHandler.post {
                setPermissionButtonsEnabled(true)
                if (res.ok) {
                    appendLog("Permission [$action] sent.")
                    clearPendingPermission()
                } else {
                    appendLog("Permission send failed: ${res.message}")
                }
            }
        }
    }

    private fun setPermissionButtonsEnabled(enabled: Boolean) {
        btnPermAllow.isEnabled = enabled
        btnPermDeny.isEnabled = enabled
        btnPermExplain.isEnabled = enabled
    }

    private fun clearPendingPermission() {
        pendingPermissionId = ""
        etPermissionExplain.setText("")
        cardPermission.visibility = View.GONE
    }

    private fun restartEventStream() {
        val gen = ++sseGen
        val url = currentBaseUrl()
        val tok = token
        if (url.isBlank() || tok.isBlank()) return

        setStatus("Connecting...", R.color.accent_cyan)
        io.execute {
            while (gen == sseGen && !isDestroyed) {
                RemoteClient.listenEvents(
                    baseUrl = url,
                    token = tok,
                    isCancelled = { gen != sseGen || isDestroyed },
                    onConnected = {
                        mainHandler.post {
                            if (gen == sseGen) {
                                setStatus("Live (${activeMode.uppercase()})", R.color.status_online)
                                appendLog("SSE bridge connected on $url")
                            }
                        }
                    },
                    onPermissionRequired = { reqId, title, detail ->
                        mainHandler.post {
                            if (gen == sseGen) {
                                pendingPermissionId = reqId
                                tvPermissionTitle.text = title
                                tvPermissionDetail.text = detail
                                cardPermission.visibility = View.VISIBLE
                                appendLog("Permission needed: $title — $detail")
                                showNotification("athena_remote_permission", title, detail, highPriority = true)
                            }
                        }
                    },
                    onPermissionResolved = { reqId ->
                        mainHandler.post {
                            if (gen == sseGen && pendingPermissionId == reqId) {
                                clearPendingPermission()
                            }
                        }
                    },
                    onOutputReady = { title, summary ->
                        mainHandler.post {
                            if (gen == sseGen) {
                                appendLog("Desktop -> $summary")
                                showNotification("athena_remote_output", title, summary, highPriority = false)
                            }
                        }
                    },
                    onDisconnected = { reason ->
                        mainHandler.post {
                            if (gen == sseGen) {
                                setStatus("Reconnecting", R.color.status_offline)
                                appendLog("Bridge lost ($reason), retrying in 4s...")
                            }
                        }
                    },
                )
                if (gen != sseGen || isDestroyed) break
                try {
                    Thread.sleep(4000)
                } catch (_: InterruptedException) {
                    break
                }
            }
        }
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val mgr = getSystemService(NotificationManager::class.java) ?: return
            mgr.createNotificationChannel(
                NotificationChannel("athena_remote_output", "Athena.IDE Replies", NotificationManager.IMPORTANCE_DEFAULT)
            )
            mgr.createNotificationChannel(
                NotificationChannel("athena_remote_permission", "Athena.IDE Permissions", NotificationManager.IMPORTANCE_HIGH)
            )
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED
            ) {
                ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 101)
            }
        }
    }

    private fun showNotification(channelId: String, title: String, summary: String, highPriority: Boolean) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            return
        }
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            this,
            if (highPriority) 2 else 1,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notif = NotificationCompat.Builder(this, channelId)
            .setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle(title)
            .setContentText(summary)
            .setStyle(NotificationCompat.BigTextStyle().bigText(summary))
            .setPriority(if (highPriority) NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT)
            .setContentIntent(pendingIntent)
            .setAutoCancel(true)
            .build()
        NotificationManagerCompat.from(this).notify((System.currentTimeMillis() % 10000).toInt(), notif)
    }
}

