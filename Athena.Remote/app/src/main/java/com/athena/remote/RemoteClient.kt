package com.athena.remote

import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

data class PairResult(
    val ok: Boolean,
    val deviceId: String = "",
    val deviceName: String = "",
    val token: String = "",
    val error: String = "",
)

data class SimpleResult(
    val ok: Boolean,
    val message: String = "",
)

object RemoteClient {
    private const val CONNECT_TIMEOUT_MS = 6000
    private const val READ_TIMEOUT_MS = 8000

    fun normalizeBaseUrl(raw: String): String {
        var trimmed = raw.trim().trimEnd('/')
        if (trimmed.isEmpty()) return ""
        if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
            trimmed = "http://$trimmed"
        }
        // Desktop Athena.Remote runs plain HTTP; prevent accidental https:// TLS handshake errors on LAN/VPN IPs.
        if (trimmed.startsWith("https://")) {
            val hostPort = trimmed.removePrefix("https://").substringBefore('/')
            val host = hostPort.substringBefore(':')
            val isLocalOrPrivate = host == "localhost" ||
                host.startsWith("127.") ||
                host.startsWith("10.") ||
                host.startsWith("192.168.") ||
                host.startsWith("100.") ||
                host.startsWith("172.")
            if (isLocalOrPrivate) {
                trimmed = "http://${trimmed.removePrefix("https://")}"
            }
        }
        return trimmed
    }

    fun checkHealth(baseUrl: String): SimpleResult {
        val url = "${normalizeBaseUrl(baseUrl)}/api/health"
        return try {
            val conn = (URL(url).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
            }
            val code = conn.responseCode
            val text = readStream(conn, code >= 400)
            if (code in 200..299) {
                val json = JSONObject(text)
                SimpleResult(true, "${json.optString("app", "Athena.IDE")} (${json.optString("status", "ready")})")
            } else {
                SimpleResult(false, "HTTP $code: $text")
            }
        } catch (e: Exception) {
            SimpleResult(false, e.message ?: "Connection failed")
        }
    }

    fun pair(baseUrl: String, connectionId: String, pairingCode: String, deviceName: String): PairResult {
        val payload = JSONObject().apply {
            if (connectionId.isNotBlank()) put("connectionId", connectionId.trim())
            put("pairingCode", pairingCode.trim())
            put("deviceName", deviceName.trim().ifEmpty { "Android Phone" })
        }
        return try {
            val res = postJson("${normalizeBaseUrl(baseUrl)}/api/pair", payload, null)
            if (res.first in 200..299) {
                val json = JSONObject(res.second)
                PairResult(
                    ok = true,
                    deviceId = json.optString("deviceId"),
                    deviceName = json.optString("deviceName"),
                    token = json.optString("token"),
                )
            } else {
                val err = runCatching { JSONObject(res.second).optString("error") }.getOrDefault(res.second)
                PairResult(ok = false, error = err.ifBlank { "HTTP ${res.first}" })
            }
        } catch (e: Exception) {
            PairResult(ok = false, error = e.message ?: "Pair failed")
        }
    }

    fun sendTyping(baseUrl: String, token: String, isTyping: Boolean, draftText: String): SimpleResult {
        val payload = JSONObject().apply {
            put("isTyping", isTyping)
            put("draftText", draftText)
        }
        return try {
            val res = postJson("${normalizeBaseUrl(baseUrl)}/api/afk/typing", payload, token)
            SimpleResult(res.first in 200..299, res.second)
        } catch (e: Exception) {
            SimpleResult(false, e.message ?: "Typing sync failed")
        }
    }

    fun sendPrompt(baseUrl: String, token: String, prompt: String): SimpleResult {
        val payload = JSONObject().apply {
            put("prompt", prompt)
        }
        return try {
            val res = postJson("${normalizeBaseUrl(baseUrl)}/api/afk/prompt", payload, token)
            if (res.first in 200..299) {
                SimpleResult(true, "Prompt delivered")
            } else {
                val err = runCatching { JSONObject(res.second).optString("error") }.getOrDefault(res.second)
                SimpleResult(false, err.ifBlank { "HTTP ${res.first}" })
            }
        } catch (e: Exception) {
            SimpleResult(false, e.message ?: "Prompt send failed")
        }
    }

    fun sendPermissionDecision(
        baseUrl: String,
        token: String,
        requestId: String,
        action: String,
        explanation: String = "",
    ): SimpleResult {
        val payload = JSONObject().apply {
            put("requestId", requestId)
            put("action", action)
            if (explanation.isNotBlank()) put("explanation", explanation)
        }
        return try {
            val res = postJson("${normalizeBaseUrl(baseUrl)}/api/afk/permission", payload, token)
            if (res.first in 200..299) {
                SimpleResult(true, "Sent $action")
            } else {
                val err = runCatching { JSONObject(res.second).optString("error") }.getOrDefault(res.second)
                SimpleResult(false, err.ifBlank { "HTTP ${res.first}" })
            }
        } catch (e: Exception) {
            SimpleResult(false, e.message ?: "Permission response failed")
        }
    }

    fun listenEvents(
        baseUrl: String,
        token: String,
        isCancelled: () -> Boolean,
        onConnected: () -> Unit,
        onPermissionRequired: (requestId: String, title: String, detail: String) -> Unit,
        onPermissionResolved: (requestId: String) -> Unit,
        onOutputReady: (title: String, summary: String) -> Unit,
        onDisconnected: (String) -> Unit,
    ) {
        val encoded = URLEncoder.encode(token, "UTF-8")
        val target = "${normalizeBaseUrl(baseUrl)}/api/events?token=$encoded"
        var conn: HttpURLConnection? = null
        try {
            conn = (URL(target).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = 0
                setRequestProperty("Accept", "text/event-stream")
            }
            val code = conn.responseCode
            if (code !in 200..299) {
                onDisconnected("HTTP $code")
                return
            }
            val reader = BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8))
            var eventType = "message"
            val dataBuf = StringBuilder()
            while (!isCancelled()) {
                val line = reader.readLine() ?: break
                if (line.isEmpty()) {
                    val dataStr = dataBuf.toString().trim()
                    if (dataStr.isNotEmpty()) {
                        when (eventType) {
                            "connected" -> onConnected()
                            "permission_required" -> {
                                val json = runCatching { JSONObject(dataStr) }.getOrNull()
                                val reqId = json?.optString("requestId", "") ?: ""
                                val title = json?.optString("title", "Permission Required") ?: "Permission Required"
                                val detail = json?.optString("detail", dataStr) ?: dataStr
                                if (reqId.isNotEmpty()) {
                                    onPermissionRequired(reqId, title, detail)
                                }
                            }
                            "permission_resolved" -> {
                                val json = runCatching { JSONObject(dataStr) }.getOrNull()
                                val reqId = json?.optString("requestId", "") ?: ""
                                if (reqId.isNotEmpty()) {
                                    onPermissionResolved(reqId)
                                }
                            }
                            "output_ready" -> {
                                val json = runCatching { JSONObject(dataStr) }.getOrNull()
                                val title = json?.optString("title", "Athena.IDE") ?: "Athena.IDE"
                                val summary = json?.optString("summary", "Response ready") ?: dataStr
                                onOutputReady(title, summary)
                            }
                        }
                    }
                    eventType = "message"
                    dataBuf.setLength(0)
                } else if (line.startsWith("event:")) {
                    eventType = line.removePrefix("event:").trim()
                } else if (line.startsWith("data:")) {
                    dataBuf.append(line.removePrefix("data:").trim()).append('\n')
                }
            }
            onDisconnected("Stream closed")
        } catch (e: Exception) {
            if (!isCancelled()) {
                onDisconnected(e.message ?: "Disconnected")
            }
        } finally {
            conn?.disconnect()
        }
    }

    private fun postJson(urlStr: String, body: JSONObject, token: String?): Pair<Int, String> {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = READ_TIMEOUT_MS
            setRequestProperty("Content-Type", "application/json")
            if (!token.isNullOrBlank()) {
                setRequestProperty("Authorization", "Bearer $token")
            }
        }
        OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use {
            it.write(body.toString())
            it.flush()
        }
        val code = conn.responseCode
        val text = readStream(conn, code >= 400)
        return code to text
    }

    private fun readStream(conn: HttpURLConnection, isError: Boolean): String {
        val stream = (if (isError) conn.errorStream else conn.inputStream) ?: return ""
        return BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
    }
}

