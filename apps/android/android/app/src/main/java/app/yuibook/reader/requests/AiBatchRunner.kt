package app.yuibook.reader.requests

import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okio.BufferedSink
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference

/**
 * 正式包只允许原生构造固定受信任 HTTPS 端点，拒绝网页传入任意 URL 携带密钥。
 */
object AiEndpoints {
    fun resolve(service: String, operation: String, query: String = ""): String {
        val base = when (service) {
            "openrouter" -> when (operation) {
                "chat" -> "https://openrouter.ai/api/v1/chat/completions"
                "speech" -> "https://openrouter.ai/api/v1/audio/speech"
                else -> throw IllegalArgumentException("Unsupported openrouter operation: $operation")
            }
            "deepgram" -> when (operation) {
                "listen" -> "https://api.deepgram.com/v1/listen"
                else -> throw IllegalArgumentException("Unsupported deepgram operation: $operation")
            }
            else -> throw IllegalArgumentException("Unsupported AI service: $service")
        }
        val cleanQuery = query.trim().removePrefix("?")
        if (cleanQuery.isEmpty()) return base
        require(!cleanQuery.contains("://") && !cleanQuery.contains("@") && !cleanQuery.contains("\\")) {
            "Invalid query string"
        }
        return "$base?$cleanQuery"
    }
}

data class AiBatchItem(
    val itemId: String,
    val service: String, // "openrouter" | "deepgram"
    val operation: String, // "chat" | "speech" | "listen"
    val query: String = "",
    val contentType: String = "application/json",
    val bodyFile: String,
    val outputFile: String,
    val isBinary: Boolean = false,
    val inputDigest: String = "",
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("itemId", itemId)
        put("service", service)
        put("operation", operation)
        put("query", query)
        put("contentType", contentType)
        put("bodyFile", bodyFile)
        put("outputFile", outputFile)
        put("isBinary", isBinary)
        if (inputDigest.isNotEmpty()) put("inputDigest", inputDigest)
    }

    companion object {
        fun fromJson(obj: JSONObject): AiBatchItem = AiBatchItem(
            itemId = obj.getString("itemId"),
            service = obj.optString("service", "openrouter"),
            operation = obj.optString("operation", "chat"),
            query = obj.optString("query", ""),
            contentType = obj.optString("contentType", "application/json"),
            bodyFile = obj.getString("bodyFile"),
            outputFile = obj.getString("outputFile"),
            isBinary = obj.optBoolean("isBinary", false),
            inputDigest = obj.optString("inputDigest", ""),
        )
    }
}

data class AiBatchManifest(
    val jobId: String,
    val kind: String, // "explain" | "speech" | "align"
    val bookId: String,
    val title: String,
    val concurrency: Int = 3,
    val items: List<AiBatchItem>,
    val space: String = "",
    val credentialVersion: Long = 0L,
    val credentialVersions: Map<String, Long> = emptyMap(),
    // pending | running | waiting_network | paused_user | paused_timeout | done | failed | cancelled
    val status: String = "pending",
    val errorReason: String = "",
    val failedCount: Int = 0,
    val progressBase: Int = 0,
    val updatedAt: Long = System.currentTimeMillis(),
    val debugBaseUrl: String = "",
    val inputDigest: String = "",
) {
    fun expectedCredentialVersion(service: String): Long =
        credentialVersions[service] ?: credentialVersion

    fun toJson(): JSONObject = JSONObject().apply {
        put("jobId", jobId)
        put("kind", kind)
        put("bookId", bookId)
        put("title", title)
        put("concurrency", concurrency)
        put("items", JSONArray(items.map { it.toJson() }))
        put("space", space)
        put("credentialVersion", credentialVersion)
        if (credentialVersions.isNotEmpty()) {
            val mapObj = JSONObject()
            for ((k, v) in credentialVersions) mapObj.put(k, v)
            put("credentialVersions", mapObj)
        }
        put("status", status)
        put("errorReason", errorReason)
        put("failedCount", failedCount)
        put("progressBase", progressBase)
        put("updatedAt", updatedAt)
        if (debugBaseUrl.isNotEmpty()) put("debugBaseUrl", debugBaseUrl)
        if (inputDigest.isNotEmpty()) put("inputDigest", inputDigest)
    }

    companion object {
        fun fromJson(obj: JSONObject): AiBatchManifest {
            val arr = obj.optJSONArray("items") ?: JSONArray()
            val list = List(arr.length()) { i -> AiBatchItem.fromJson(arr.getJSONObject(i)) }
            val versions = mutableMapOf<String, Long>()
            val verObj = obj.optJSONObject("credentialVersions")
            if (verObj != null) {
                val keys = verObj.keys()
                while (keys.hasNext()) {
                    val k = keys.next()
                    versions[k] = verObj.optLong(k, 0L)
                }
            }
            return AiBatchManifest(
                jobId = obj.getString("jobId"),
                kind = obj.optString("kind", "explain"),
                bookId = obj.optString("bookId", ""),
                title = obj.optString("title", "YuiBook"),
                concurrency = obj.optInt("concurrency", 3),
                items = list,
                space = obj.optString("space", ""),
                credentialVersion = obj.optLong("credentialVersion", 0L),
                credentialVersions = versions,
                status = obj.optString("status", "pending"),
                errorReason = obj.optString("errorReason", ""),
                failedCount = obj.optInt("failedCount", 0),
                progressBase = obj.optInt("progressBase", 0).coerceAtLeast(0),
                updatedAt = obj.optLong("updatedAt", 0L),
                debugBaseUrl = obj.optString("debugBaseUrl", ""),
                inputDigest = obj.optString("inputDigest", ""),
            )
        }
    }
}

/** 每个并发请求只占一项。发送完请求体以后只能知道在等响应，不能推算服务端进度。 */
data class AiActivity(val sending: Int = 0, val waiting: Int = 0, val retryAt: Long = 0)

private class ActiveRequests(private val report: (AiActivity) -> Unit) {
    private val active = mutableMapOf<String, AiActivity>()

    @Synchronized
    fun change(id: String, value: AiActivity?) {
        if (value == null) active.remove(id) else active[id] = value
        report(AiActivity(
            active.values.sumOf { it.sending },
            active.values.sumOf { it.waiting },
            active.values.map { it.retryAt }.filter { it > 0 }.minOrNull() ?: 0,
        ))
    }
}

enum class AiStopReason {
    COMPLETED,
    PARTIAL_FAILED,
    PAUSED,
    CANCELLED,
    AUTH_FAILED,
    BALANCE_EXHAUSTED,
    NETWORK_RETRY,
    TIMEOUT_LIMIT,
}

data class AiBatchResult(
    val reason: AiStopReason,
    val done: Int,
    val failed: Int,
    val total: Int,
    val message: String = "",
)

/**
 * 后台 AI 批次执行器：
 * - 只向白名单受信任 HTTPS 端点发送请求，禁止自动跳转
 * - 区分“响应成功落盘”与 HTTP 4xx 单项失败，不把 400 当作成功完成
 * - 混合批次中单项 4xx 不会吞掉其他可重试项：只要仍有断网/限流待重试项，优先返回 NETWORK_RETRY，并保留已完成项与永久失败项
 * - 区分 402 的 openrouter_in_flight_budget（退避重试）与真实余额耗尽（立即停止并通知）
 */
class AiBatchRunner(
    private val client: OkHttpClient = defaultClient(),
    private val keyProvider: (service: String) -> String?,
    private val endpointResolver: (service: String, operation: String, query: String) -> String = AiEndpoints::resolve,
    private val onActivity: (AiActivity) -> Unit = {},
    private val sleepFn: suspend (Long) -> Unit = { ms -> delay(ms) },
) {
    companion object {
        private val RETRY_DELAYS_MS = longArrayOf(1500L, 4000L, 9000L)

        fun defaultClient(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(120, TimeUnit.SECONDS)
            .writeTimeout(60, TimeUnit.SECONDS)
            .followRedirects(false)
            .followSslRedirects(false)
            .build()

        fun isInFlightBudget402(body: String): Boolean =
            body.contains("openrouter_in_flight_budget", ignoreCase = true)

        fun errorFileFor(outputFile: String): File = File("$outputFile.err")
    }

    suspend fun run(
        manifest: AiBatchManifest,
        isPaused: () -> Boolean,
        isCancelled: () -> Boolean,
        isTimedOut: () -> Boolean = { false },
        onProgress: (done: Int, total: Int) -> Unit,
    ): AiBatchResult = coroutineScope {
        val total = manifest.items.size
        if (total == 0) return@coroutineScope AiBatchResult(AiStopReason.COMPLETED, 0, 0, 0)

        val doneCount = AtomicInteger(0)
        val failedCount = AtomicInteger(0)
        val abortReason = AtomicReference<AiStopReason?>(null)
        val abortMessage = AtomicReference("")
        val hitRetryableNetwork = AtomicBoolean(false)
        val busy = AtomicBoolean(false)
        val active = ActiveRequests(onActivity)

        val pending = mutableListOf<AiBatchItem>()
        for (item in manifest.items) {
            val out = File(item.outputFile)
            val err = errorFileFor(item.outputFile)
            when {
                out.exists() && out.length() > 0L -> doneCount.incrementAndGet()
                err.exists() && err.length() > 0L -> failedCount.incrementAndGet()
                else -> pending.add(item)
            }
        }
        onProgress(doneCount.get(), total)
        if (pending.isEmpty()) {
            val f = failedCount.get()
            return@coroutineScope if (f > 0) {
                AiBatchResult(AiStopReason.PARTIAL_FAILED, doneCount.get(), f, total, "$f item(s) failed")
            } else {
                AiBatchResult(AiStopReason.COMPLETED, total, 0, total)
            }
        }

        val sem = Semaphore(manifest.concurrency.coerceIn(1, 4))

        val jobs = pending.map { item ->
            async {
                sem.withPermit {
                    if (abortReason.get() != null) return@withPermit
                    if (isCancelled()) {
                        abortReason.compareAndSet(null, AiStopReason.CANCELLED)
                        return@withPermit
                    }
                    if (isPaused()) {
                        abortReason.compareAndSet(null, AiStopReason.PAUSED)
                        return@withPermit
                    }
                    if (isTimedOut()) {
                        abortReason.compareAndSet(null, AiStopReason.TIMEOUT_LIMIT)
                        return@withPermit
                    }

                    val key = keyProvider(item.service)
                    if (key.isNullOrBlank()) {
                        abortMessage.compareAndSet("", "Missing API key for ${item.service}")
                        abortReason.compareAndSet(null, AiStopReason.AUTH_FAILED)
                        return@withPermit
                    }

                    val outcome = try {
                        executeItem(item, key, isPaused, isCancelled, isTimedOut) { active.change(item.itemId, it) }
                    } finally {
                        active.change(item.itemId, null)
                    }
                    when (outcome) {
                        ItemOutcome.Saved -> {
                            onProgress(doneCount.incrementAndGet(), total)
                        }
                        is ItemOutcome.ItemFailed -> {
                            failedCount.incrementAndGet()
                        }
                        ItemOutcome.Paused -> abortReason.compareAndSet(null, AiStopReason.PAUSED)
                        ItemOutcome.Cancelled -> abortReason.compareAndSet(null, AiStopReason.CANCELLED)
                        ItemOutcome.TimedOut -> abortReason.compareAndSet(null, AiStopReason.TIMEOUT_LIMIT)
                        is ItemOutcome.AuthFailed -> {
                            abortMessage.compareAndSet("", outcome.msg)
                            abortReason.compareAndSet(null, AiStopReason.AUTH_FAILED)
                        }
                        is ItemOutcome.BalanceExhausted -> {
                            abortMessage.compareAndSet("", outcome.msg)
                            abortReason.compareAndSet(null, AiStopReason.BALANCE_EXHAUSTED)
                        }
                        ItemOutcome.NetworkRetry -> hitRetryableNetwork.set(true)
                        ItemOutcome.Busy -> {
                            busy.set(true)
                            hitRetryableNetwork.set(true)
                        }
                    }
                }
            }
        }
        jobs.awaitAll()

        val done = doneCount.get()
        val failed = failedCount.get()
        val fatal = abortReason.get()
        return@coroutineScope when {
            fatal != null -> AiBatchResult(fatal, done, failed, total, abortMessage.get())
            hitRetryableNetwork.get() -> AiBatchResult(AiStopReason.NETWORK_RETRY, done, failed, total, if (busy.get()) "busy" else "network")
            failed > 0 -> AiBatchResult(AiStopReason.PARTIAL_FAILED, done, failed, total, "$failed item(s) failed")
            done >= total -> AiBatchResult(AiStopReason.COMPLETED, done, 0, total)
            else -> AiBatchResult(AiStopReason.NETWORK_RETRY, done, failed, total)
        }
    }

    private sealed class ItemOutcome {
        data object Saved : ItemOutcome()
        data class ItemFailed(val code: Int, val msg: String) : ItemOutcome()
        data object Paused : ItemOutcome()
        data object Cancelled : ItemOutcome()
        data object TimedOut : ItemOutcome()
        data object Busy : ItemOutcome()
        data object NetworkRetry : ItemOutcome()
        data class AuthFailed(val msg: String) : ItemOutcome()
        data class BalanceExhausted(val msg: String) : ItemOutcome()
    }

    private suspend fun executeItem(
        item: AiBatchItem,
        apiKey: String,
        isPaused: () -> Boolean,
        isCancelled: () -> Boolean,
        isTimedOut: () -> Boolean,
        progress: (AiActivity) -> Unit,
    ): ItemOutcome {
        val url = try {
            endpointResolver(item.service, item.operation, item.query)
        } catch (e: Exception) {
            return ItemOutcome.ItemFailed(400, e.message ?: "Invalid endpoint")
        }
        val bodyFile = File(item.bodyFile)
        val payload = if (bodyFile.exists()) bodyFile.readBytes() else ByteArray(0)
        val authHeader = if (item.service == "deepgram") "Token $apiKey" else "Bearer $apiKey"

        for (attempt in 0..RETRY_DELAYS_MS.size) {
            if (isCancelled()) return ItemOutcome.Cancelled
            if (isPaused()) return ItemOutcome.Paused
            if (isTimedOut()) return ItemOutcome.TimedOut

            if (attempt > 0) progress(AiActivity())
            val body = payload.toRequestBody(item.contentType.toMediaType())
            val tracked = object : RequestBody() {
                override fun contentType() = body.contentType()
                override fun contentLength() = body.contentLength()
                override fun writeTo(sink: BufferedSink) {
                    progress(AiActivity(sending = 1))
                    body.writeTo(sink)
                    sink.flush()
                    progress(AiActivity(waiting = 1))
                }
            }
            val req = Request.Builder()
                .url(url)
                .post(tracked)
                .header("Authorization", authHeader)
                .build()

            try {
                client.newCall(req).execute().use { resp ->
                    val code = resp.code
                    if (resp.isSuccessful) {
                        val bytes = resp.body?.bytes() ?: ByteArray(0)
                        val outFile = File(item.outputFile)
                        outFile.parentFile?.mkdirs()
                        val tmp = File(outFile.parentFile, "${outFile.name}.tmp")
                        tmp.writeBytes(bytes)
                        if (outFile.exists()) outFile.delete()
                        if (!tmp.renameTo(outFile)) {
                            tmp.copyTo(outFile, overwrite = true)
                            tmp.delete()
                        }
                        errorFileFor(item.outputFile).delete()
                        return ItemOutcome.Saved
                    }

                    val errText = resp.body?.string().orEmpty()
                    if (code == 401 || code == 403) {
                        return ItemOutcome.AuthFailed("API key rejected ($code)")
                    }
                    if (code == 402) {
                        if (!isInFlightBudget402(errText)) {
                            return ItemOutcome.BalanceExhausted("API credit or balance exhausted")
                        }
                        if (attempt < RETRY_DELAYS_MS.size) {
                            val retryAfterSec = resp.header("Retry-After")?.toLongOrNull()
                            val waitMs = if (retryAfterSec != null && retryAfterSec > 0) (retryAfterSec * 1000L).coerceAtMost(30_000L) else RETRY_DELAYS_MS[attempt]
                            progress(AiActivity(retryAt = System.currentTimeMillis() + waitMs))
                            sleepFn(waitMs)
                            return@use
                        }
                        return ItemOutcome.Busy
                    }
                    if (code == 429 || code >= 500) {
                        if (attempt < RETRY_DELAYS_MS.size) {
                            val retryAfterSec = resp.header("Retry-After")?.toLongOrNull()
                            val waitMs = if (retryAfterSec != null && retryAfterSec > 0) (retryAfterSec * 1000L).coerceAtMost(30_000L) else RETRY_DELAYS_MS[attempt]
                            progress(AiActivity(retryAt = System.currentTimeMillis() + waitMs))
                            sleepFn(waitMs)
                            return@use
                        }
                        return ItemOutcome.Busy
                    }
                    // 其他 4xx（如 400）：记录为单项失败文件 (.err)，绝不写入 outputFile 也不计作成功
                    val errFile = errorFileFor(item.outputFile)
                    errFile.parentFile?.mkdirs()
                    errFile.writeText(JSONObject().put("httpStatus", code).put("error", errText.take(1024)).toString())
                    return ItemOutcome.ItemFailed(code, "HTTP $code")
                }
            } catch (_: IOException) {
                if (attempt < RETRY_DELAYS_MS.size) {
                    progress(AiActivity(retryAt = System.currentTimeMillis() + RETRY_DELAYS_MS[attempt]))
                    sleepFn(RETRY_DELAYS_MS[attempt])
                } else {
                    return ItemOutcome.NetworkRetry
                }
            }
        }
        return ItemOutcome.NetworkRetry
    }
}
