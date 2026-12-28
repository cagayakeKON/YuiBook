package app.yuibook.reader.requests

import android.util.Base64
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.workDataOf
import app.yuibook.reader.BuildConfig
import app.yuibook.reader.SpaceScope
import app.yuibook.reader.notify.NotifyManager
import app.yuibook.reader.vault.SecureVault
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

private data class AiBodyStageSession(
    val space: String,
    val handle: String,
    val tempFile: File,
    val targetFile: File,
    val expectedSize: Long,
    var writtenBytes: Long = 0L,
)

@CapacitorPlugin(name = "YuiBookAiQueue")
class AiQueuePlugin : Plugin() {

    private val stageSessions = ConcurrentHashMap<String, AiBodyStageSession>()

    private val eventListener: (AiQueueEvent) -> Unit = { ev ->
        notifyListeners(
            "aiQueueEvent",
            JSObject()
                .put("jobId", ev.jobId)
                .put("bookId", ev.bookId)
                .put("kind", ev.kind)
                .put("state", ev.state)
                .put("done", ev.done)
                .put("failed", ev.failed)
                .put("total", ev.total)
                .put("reason", ev.reason)
                .put("sending", ev.activity.sending)
                .put("waiting", ev.activity.waiting)
                .put("retryAt", ev.activity.retryAt)
                .put("space", ev.space),
        )
    }

    override fun load() {
        super.load()
        AiQueueStore.addListener(eventListener)
    }

    override fun handleOnDestroy() {
        AiQueueStore.removeListener(eventListener)
        for (s in stageSessions.values) {
            try {
                s.tempFile.delete()
            } catch (_: Exception) {}
        }
        stageSessions.clear()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun beginStageAiBody(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val handle = call.getString("handle")?.trim().orEmpty()
        val expectedSize = call.data.optLong("expectedSize", 0L)
        if (handle.isEmpty()) {
            call.reject("handle is required")
            return
        }
        try {
            val sessionId = UUID.randomUUID().toString()
            val target = SpaceScope.resolveInSpace(context, space, "staging/ai", handle)
            val temp = SpaceScope.resolveInSpace(context, space, "staging/ai_tmp", "${SpaceScope.safeId(handle)}_${SpaceScope.safeId(sessionId)}.part")
            if (temp.exists()) temp.delete()
            temp.createNewFile()
            stageSessions[sessionId] = AiBodyStageSession(space, handle, temp, target, expectedSize)
            call.resolve(JSObject().put("sessionId", sessionId).put("handle", SpaceScope.safeId(handle)))
        } catch (e: Exception) {
            call.reject("Failed to begin AI body staging", e)
        }
    }

    @PluginMethod
    fun writeStageAiBodyChunk(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val sessionId = call.getString("sessionId")?.trim().orEmpty()
        val base64 = call.getString("base64").orEmpty()
        val sess = stageSessions[sessionId]
        if (sess == null || sess.space != space || base64.isEmpty()) {
            call.reject("Invalid AI staging session")
            return
        }
        try {
            val bytes = Base64.decode(base64, Base64.DEFAULT)
            FileOutputStream(sess.tempFile, true).use { it.write(bytes) }
            sess.writtenBytes += bytes.size
            call.resolve(JSObject().put("ok", true).put("writtenBytes", sess.writtenBytes))
        } catch (e: Exception) {
            call.reject("Failed to write AI body chunk", e)
        }
    }

    @PluginMethod
    fun commitStageAiBody(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val sessionId = call.getString("sessionId")?.trim().orEmpty()
        val sess = stageSessions.remove(sessionId)
        if (sess == null || sess.space != space) {
            call.reject("Invalid AI staging session")
            return
        }
        try {
            if (sess.expectedSize > 0L && sess.tempFile.length() != sess.expectedSize) {
                sess.tempFile.delete()
                call.reject("Staged AI body size mismatch")
                return
            }
            if (sess.targetFile.exists()) sess.targetFile.delete()
            if (!sess.tempFile.renameTo(sess.targetFile)) {
                sess.tempFile.copyTo(sess.targetFile, overwrite = true)
                sess.tempFile.delete()
            }
            call.resolve(JSObject().put("ok", true).put("handle", SpaceScope.safeId(sess.handle)).put("sizeBytes", sess.targetFile.length()))
        } catch (e: Exception) {
            sess.tempFile.delete()
            call.reject("Failed to commit AI body", e)
        }
    }

    @PluginMethod
    fun abortStageAiBody(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val sessionId = call.getString("sessionId")?.trim().orEmpty()
        val sess = stageSessions[sessionId]
        if (sess != null && sess.space == space) {
            stageSessions.remove(sessionId)
            sess.tempFile.delete()
        }
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun enqueueBatch(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val jobId = call.getString("jobId")?.trim().orEmpty()
        val kind = call.getString("kind", "explain") ?: "explain"
        val bookId = call.getString("bookId")?.trim().orEmpty()
        val title = call.getString("title", "YuiBook") ?: "YuiBook"
        val concurrency = call.getInt("concurrency", 3) ?: 3
        val inputDigest = call.getString("inputDigest", "") ?: ""
        val rawDebugBase = call.getString("debugBaseUrl", "") ?: ""
        val debugBaseUrl = if (BuildConfig.DEBUG && rawDebugBase.startsWith("http://127.0.0.1:")) rawDebugBase else ""
        val itemsArr = call.getArray("items")

        if (jobId.isEmpty() || itemsArr == null || itemsArr.length() == 0) {
            call.reject("jobId and non-empty items are required")
            return
        }

        val dir = try {
            AiQueueStore.jobDir(context, space, jobId)
        } catch (e: Exception) {
            call.reject("Invalid jobId", e)
            return
        }

        val vault = SecureVault.getInstance(context)
        val credentialVersions = mutableMapOf<String, Long>()
        var firstCredVersion = 0L
        val items = mutableListOf<AiBatchItem>()

        for (i in 0 until itemsArr.length()) {
            val obj = itemsArr.optJSONObject(i) ?: continue
            val itemId = obj.optString("itemId", "item_$i")
            val service = obj.optString("service", "openrouter")
            val operation = obj.optString("operation", if (service == "deepgram") "listen" else if (kind == "speech") "speech" else "chat")
            val query = obj.optString("query", "")
            val itemDigest = obj.optString("inputDigest", "")

            // 先校验白名单端点，拒绝任何非法服务或操作
            try {
                AiEndpoints.resolve(service, operation, query)
            } catch (e: Exception) {
                call.reject("Rejected endpoint: ${e.message}")
                return
            }

            if (!credentialVersions.containsKey(service)) {
                val ver = vault.getSecretRecord(service, space)?.version ?: 0L
                credentialVersions[service] = ver
                if (firstCredVersion == 0L) firstCredVersion = ver
            }

            val bodyFile = AiQueueStore.resolveInside(dir, "req", "$itemId.body")
            val outputFile = AiQueueStore.resolveInside(dir, "res", "$itemId.out")

            val stagedHandle = obj.optString("stagedBodyHandle", "")
            val bodyBase64 = obj.optString("bodyBase64", "")
            val bodyText = obj.optString("body", "")
            if (stagedHandle.isNotEmpty()) {
                val staged = SpaceScope.resolveInSpace(context, space, "staging/ai", stagedHandle)
                if (!staged.exists()) {
                    call.reject("Staged AI body missing: $stagedHandle")
                    return
                }
                if (bodyFile.exists()) bodyFile.delete()
                if (!staged.renameTo(bodyFile)) {
                    staged.copyTo(bodyFile, overwrite = true)
                    staged.delete()
                }
            } else if (bodyBase64.isNotEmpty()) {
                bodyFile.writeBytes(Base64.decode(bodyBase64, Base64.DEFAULT))
            } else {
                bodyFile.writeText(bodyText)
            }

            items.add(
                AiBatchItem(
                    itemId = itemId,
                    service = service,
                    operation = operation,
                    query = query,
                    contentType = obj.optString("contentType", "application/json"),
                    bodyFile = bodyFile.absolutePath,
                    outputFile = outputFile.absolutePath,
                    isBinary = obj.optBoolean("isBinary", false),
                    inputDigest = itemDigest,
                ),
            )
        }

        val manifest = AiBatchManifest(
            jobId = jobId,
            kind = kind,
            bookId = bookId,
            title = title,
            concurrency = concurrency,
            progressBase = call.data.optInt("progressBase", 0).coerceAtLeast(0),
            items = items,
            space = space,
            credentialVersion = firstCredVersion,
            credentialVersions = credentialVersions,
            status = "pending",
            debugBaseUrl = debugBaseUrl,
            inputDigest = inputDigest,
        )
        NotifyManager.cancel(context, jobId, space, "result:ai")
        AiQueueStore.saveManifest(context, manifest)
        scheduleWorker(space, jobId)
        call.resolve(JSObject().put("ok", true).put("jobId", jobId).put("total", items.size))
    }

    private fun scheduleWorker(space: String, jobId: String) {
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()
        val req = OneTimeWorkRequestBuilder<AiQueueWorker>()
            .setConstraints(constraints)
            .setInputData(workDataOf(AiQueueWorker.KEY_SPACE to space, AiQueueWorker.KEY_JOB_ID to jobId))
            .build()
        WorkManager.getInstance(context)
            .enqueueUniqueWork(SpaceScope.workName("ai", space, jobId), ExistingWorkPolicy.REPLACE, req)
    }

    private fun pauseInternal(space: String, jobId: String) {
        AiQueueStore.markPausedUser(context, space, jobId)
        WorkManager.getInstance(context).cancelUniqueWork(SpaceScope.workName("ai", space, jobId))
        NotifyManager.cancel(context, jobId, space = space, kind = "ai")
    }

    private fun cancelInternal(space: String, jobId: String) {
        AiQueueStore.markCancelled(context, space, jobId)
        WorkManager.getInstance(context).cancelUniqueWork(SpaceScope.workName("ai", space, jobId))
        NotifyManager.cancel(context, jobId, space = space, kind = "ai")
    }

    @PluginMethod
    fun pause(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val jobId = call.getString("jobId")?.trim().orEmpty()
        if (jobId.isNotEmpty() && AiQueueStore.loadManifest(context, space, jobId) != null) {
            pauseInternal(space, jobId)
        }
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun pauseSpace(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        for (m in AiQueueStore.listManifests(context, space)) {
            if (m.status == "pending" || m.status == "running" || m.status == "waiting_network") {
                pauseInternal(space, m.jobId)
            }
        }
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun resume(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val jobId = call.getString("jobId")?.trim().orEmpty()
        val manifest = if (jobId.isNotEmpty()) AiQueueStore.loadManifest(context, space, jobId) else null
        if (manifest == null || manifest.status == "cancelled" || manifest.status == "done") {
            call.reject("Batch not found or not resumable")
            return
        }
        AiQueueStore.clearPaused(context, space, jobId)
        scheduleWorker(space, jobId)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun cancel(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val jobId = call.getString("jobId")?.trim().orEmpty()
        if (jobId.isNotEmpty() && AiQueueStore.loadManifest(context, space, jobId) != null) {
            cancelInternal(space, jobId)
        }
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val jobId = call.getString("jobId")?.trim().orEmpty()
        val manifest = if (jobId.isNotEmpty()) AiQueueStore.loadManifest(context, space, jobId) else null
        if (manifest == null) {
            call.resolve(JSObject().put("exists", false))
            return
        }
        call.resolve(manifest.toSummaryJs().put("exists", true))
    }

    @PluginMethod
    fun listJobs(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val arr = JSArray()
        for (m in AiQueueStore.listManifests(context, space)) {
            arr.put(m.toSummaryJs())
        }
        call.resolve(JSObject().put("jobs", arr))
    }

    @PluginMethod
    fun listUnacked(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val arr = JSArray()
        for (m in AiQueueStore.listUnacked(context, space)) {
            arr.put(m.toSummaryJs())
        }
        call.resolve(JSObject().put("jobs", arr))
    }

    @PluginMethod
    fun ack(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val jobId = call.getString("jobId")?.trim().orEmpty()
        val ok = jobId.isNotEmpty() && AiQueueStore.ack(context, space, jobId)
        if (ok) NotifyManager.cancel(context, jobId, space, "result:ai")
        call.resolve(JSObject().put("ok", ok))
    }

    @PluginMethod
    fun readResult(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val jobId = call.getString("jobId")?.trim().orEmpty()
        val itemId = call.getString("itemId")?.trim().orEmpty()
        val manifest = if (jobId.isNotEmpty()) AiQueueStore.loadManifest(context, space, jobId) else null
        val item = manifest?.items?.find { it.itemId == itemId }
        if (item == null) {
            call.resolve(JSObject().put("ready", false))
            return
        }
        val file = File(item.outputFile)
        if (!file.exists() || file.length() == 0L) {
            val errFile = AiBatchRunner.errorFileFor(item.outputFile)
            if (errFile.exists()) {
                call.resolve(JSObject().put("ready", false).put("failed", true).put("error", errFile.readText()))
            } else {
                call.resolve(JSObject().put("ready", false))
            }
            return
        }
        val ret = JSObject().put("ready", true).put("itemId", itemId)
        if (item.isBinary) {
            ret.put("base64", Base64.encodeToString(file.readBytes(), Base64.NO_WRAP))
        } else {
            ret.put("text", file.readText())
        }
        call.resolve(ret)
    }

    @PluginMethod
    fun dropBatch(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val jobId = call.getString("jobId")?.trim().orEmpty()
        if (jobId.isNotEmpty() && AiQueueStore.loadManifest(context, space, jobId) != null) {
            cancelInternal(space, jobId)
            AiQueueStore.drop(context, space, jobId)
        }
        call.resolve(JSObject().put("ok", true))
    }

    private fun AiBatchManifest.toSummaryJs(): JSObject {
        val activity = AiQueueStore.activity(this)
        val itemIds = JSArray()
        for (it in items) itemIds.put(it.itemId)
        return JSObject()
            .put("jobId", jobId)
            .put("bookId", bookId)
            .put("kind", kind)
            .put("status", status)
            .put("errorReason", errorReason)
            .put("done", AiQueueStore.countDone(this))
            .put("failed", maxOf(failedCount, AiQueueStore.countFailed(this)))
            .put("total", items.size)
            .put("space", space)
            .put("inputDigest", inputDigest)
            .put("sending", activity.sending)
            .put("waiting", activity.waiting)
            .put("retryAt", activity.retryAt)
            .put("itemIds", itemIds)
    }
}
