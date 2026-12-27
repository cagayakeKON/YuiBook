package app.yuibook.reader.transfer

import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.ComponentName
import android.content.Context
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import android.os.PersistableBundle
import android.util.Base64
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.workDataOf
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
import java.io.RandomAccessFile
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

private data class StageSession(
    val space: String,
    val bookId: String,
    val handle: String,
    val tempFile: File,
    val targetFile: File,
    val expectedSize: Long,
    var writtenBytes: Long = 0L,
)

@CapacitorPlugin(name = "YuiBookTransfer")
class TransferPlugin : Plugin() {

    private val stageSessions = ConcurrentHashMap<String, StageSession>()

    private val progressListener: (TransferProgressEvent) -> Unit = { ev ->
        notifyListeners(
            "transferEvent",
            JSObject()
                .put("jobId", ev.jobId)
                .put("bookId", ev.bookId)
                .put("direction", ev.direction)
                .put("state", ev.state)
                .put("doneBytes", ev.doneBytes)
                .put("totalBytes", ev.totalBytes)
                .put("localPath", ev.localPath)
                .put("errorCode", ev.errorCode)
                .put("space", ev.space)
                .put("seq", ev.seq)
                .put("fromSeq", ev.fromSeq)
                .put("epoch", ev.epoch)
                .put("otherJson", ev.otherJson),
        )
    }

    override fun load() {
        super.load()
        TransferStore.addListener(progressListener)
    }

    override fun handleOnDestroy() {
        TransferStore.removeListener(progressListener)
        for (sess in stageSessions.values) {
            try {
                sess.tempFile.delete()
            } catch (_: Exception) {}
        }
        stageSessions.clear()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun enqueueDownload(call: PluginCall) = enqueue(call, "download")

    @PluginMethod
    fun stageUploadFile(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val bookId = call.getString("bookId")?.trim().orEmpty()
        val handle = call.getString("handle")?.trim().orEmpty()
        val base64 = call.getString("base64").orEmpty()
        if (bookId.isEmpty() || handle.isEmpty() || base64.isEmpty()) {
            call.reject("bookId, handle and base64 are required")
            return
        }
        try {
            val file = TransferStore.resolveBookFile(context, space, bookId, handle)
            file.writeBytes(Base64.decode(base64, Base64.DEFAULT))
            call.resolve(JSObject().put("ok", true).put("sizeBytes", file.length()).put("handle", TransferStore.safeId(handle)))
        } catch (e: Exception) {
            call.reject("Failed to stage upload file", e)
        }
    }

    @PluginMethod
    fun beginStageUpload(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val bookId = call.getString("bookId")?.trim().orEmpty()
        val handle = call.getString("handle")?.trim().orEmpty()
        val expectedSize = call.data.optLong("expectedSize", 0L)
        if (bookId.isEmpty() || handle.isEmpty()) {
            call.reject("bookId and handle are required")
            return
        }
        try {
            val sessionId = UUID.randomUUID().toString()
            val target = TransferStore.resolveBookFile(context, space, bookId, handle)
            val temp = TransferStore.resolveStageTempFile(context, space, bookId, handle, sessionId)
            if (temp.exists()) temp.delete()
            temp.parentFile?.mkdirs()
            temp.createNewFile()
            stageSessions[sessionId] = StageSession(space, bookId, handle, temp, target, expectedSize)
            call.resolve(JSObject().put("sessionId", sessionId).put("handle", TransferStore.safeId(handle)))
        } catch (e: Exception) {
            call.reject("Failed to begin stage upload", e)
        }
    }

    @PluginMethod
    fun writeStageUploadChunk(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val sessionId = call.getString("sessionId")?.trim().orEmpty()
        val base64 = call.getString("base64").orEmpty()
        val sess = stageSessions[sessionId]
        if (sess == null || sess.space != space || base64.isEmpty()) {
            call.reject("Invalid stage upload session")
            return
        }
        try {
            val bytes = Base64.decode(base64, Base64.DEFAULT)
            FileOutputStream(sess.tempFile, true).use { it.write(bytes) }
            sess.writtenBytes += bytes.size
            call.resolve(JSObject().put("ok", true).put("writtenBytes", sess.writtenBytes))
        } catch (e: Exception) {
            call.reject("Failed to write upload chunk", e)
        }
    }

    @PluginMethod
    fun commitStageUpload(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val sessionId = call.getString("sessionId")?.trim().orEmpty()
        val sess = stageSessions.remove(sessionId)
        if (sess == null || sess.space != space) {
            call.reject("Invalid stage upload session")
            return
        }
        try {
            if (sess.expectedSize > 0L && sess.tempFile.length() != sess.expectedSize) {
                sess.tempFile.delete()
                call.reject("Staged file size mismatch")
                return
            }
            if (sess.targetFile.exists()) sess.targetFile.delete()
            if (!sess.tempFile.renameTo(sess.targetFile)) {
                sess.tempFile.copyTo(sess.targetFile, overwrite = true)
                sess.tempFile.delete()
            }
            call.resolve(
                JSObject()
                    .put("ok", true)
                    .put("sizeBytes", sess.targetFile.length())
                    .put("handle", TransferStore.safeId(sess.handle))
                    .put("uri", "file://${sess.targetFile.absolutePath}"),
            )
        } catch (e: Exception) {
            sess.tempFile.delete()
            call.reject("Failed to commit stage upload", e)
        }
    }

    @PluginMethod
    fun abortStageUpload(call: PluginCall) {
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
    fun readBookFileChunk(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val bookId = call.getString("bookId")?.trim().orEmpty()
        val handle = call.getString("handle")?.trim().orEmpty()
        val offset = call.data.optLong("offset", 0L).coerceAtLeast(0L)
        val length = (call.getInt("length", 512 * 1024) ?: (512 * 1024)).coerceIn(1, 2 * 1024 * 1024)
        if (bookId.isEmpty() || handle.isEmpty()) {
            call.reject("bookId and handle are required")
            return
        }
        try {
            val file = TransferStore.resolveBookFile(context, space, bookId, handle)
            if (!file.exists()) {
                call.resolve(JSObject().put("exists", false))
                return
            }
            val totalSize = file.length()
            if (offset >= totalSize) {
                call.resolve(JSObject().put("exists", true).put("totalBytes", totalSize).put("eof", true).put("base64", ""))
                return
            }
            val toRead = minOf(length.toLong(), totalSize - offset).toInt()
            val buf = ByteArray(toRead)
            RandomAccessFile(file, "r").use { raf ->
                raf.seek(offset)
                raf.readFully(buf)
            }
            call.resolve(
                JSObject()
                    .put("exists", true)
                    .put("totalBytes", totalSize)
                    .put("offset", offset)
                    .put("readBytes", toRead)
                    .put("eof", offset + toRead >= totalSize)
                    .put("base64", Base64.encodeToString(buf, Base64.NO_WRAP)),
            )
        } catch (e: Exception) {
            call.reject("Failed to read book file chunk", e)
        }
    }

    @PluginMethod
    fun enqueueUpload(call: PluginCall) = enqueue(call, "upload")

    private fun enqueue(call: PluginCall, direction: String) {
        val space = call.getString("space", "") ?: ""
        val jobId = call.getString("jobId")?.trim().orEmpty()
        val bookId = call.getString("bookId")?.trim().orEmpty()
        val title = call.getString("title", "YuiBook") ?: "YuiBook"
        val server = call.getString("server")?.trim().orEmpty()
        val remotePath = call.getString("remotePath")?.trim().orEmpty()
        val handle = call.getString("handle")?.trim().orEmpty().ifEmpty { remotePath.ifEmpty { jobId } }
        val mimeType = call.getString("mimeType", "application/octet-stream") ?: "application/octet-stream"
        val totalBytes = call.data.optLong("totalBytes", 0L)
        val epoch = call.getString("epoch", "") ?: ""
        val seq = call.data.optLong("seq", 0L)
        val wifiOnly = call.getBoolean("wifiOnly", true) ?: true
        val inputDigest = call.getString("inputDigest", "") ?: ""

        val partsArr = call.getArray("parts")
        val parts = mutableListOf<String>()
        if (partsArr != null) {
            for (i in 0 until partsArr.length()) {
                val h = partsArr.optString(i, "")
                if (h.isNotEmpty()) parts.add(h)
            }
        }

        if (jobId.isEmpty() || bookId.isEmpty() || server.isEmpty()) {
            call.reject("jobId, bookId and server are required")
            return
        }

        val session = SecureVault.getInstance(context).getSession(server, space)
        if (session == null) {
            call.reject("signedOut")
            return
        }

        val targetFile = try {
            TransferStore.resolveBookFile(context, space, bookId, handle)
        } catch (e: Exception) {
            call.reject("Invalid file handle", e)
            return
        }

        val existing = TransferStore.load(context, space, jobId)
        if (existing != null && existing.inputDigest.isNotEmpty() && inputDigest.isNotEmpty() && existing.inputDigest != inputDigest) {
            TransferStore.piecesDir(context, space, jobId).deleteRecursively()
        }

        val spec = TransferJobSpec(
            jobId = jobId,
            direction = direction,
            bookId = bookId,
            title = title,
            server = server,
            remotePath = remotePath,
            localPath = targetFile.absolutePath,
            mimeType = mimeType,
            totalBytes = totalBytes,
            progressBase = call.data.optLong("progressBase", 0L).coerceAtLeast(0L),
            bookBytes = call.data.optLong("bookBytes", 0L).coerceAtLeast(0L),
            parts = parts,
            epoch = epoch,
            seq = seq,
            wifiOnly = wifiOnly,
            space = space,
            accountId = session.accountId,
            credentialVersion = session.version,
            status = "pending",
            handle = TransferStore.safeId(handle),
            inputDigest = inputDigest,
        )
        TransferStore.save(context, spec)
        scheduleTransfer(spec)
        call.resolve(
            JSObject()
                .put("ok", true)
                .put("jobId", jobId)
                .put("handle", TransferStore.safeId(handle))
                .put("uri", "file://${targetFile.absolutePath}"),
        )
    }

    private fun scheduleTransfer(spec: TransferJobSpec) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            val scheduler = context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as? JobScheduler
            if (scheduler != null) {
                val netReq = NetworkRequest.Builder()
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    .apply {
                        if (spec.wifiOnly) addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
                    }
                    .build()
                val extras = PersistableBundle().apply {
                    putString("space", spec.space)
                    putString("jobId", spec.jobId)
                }
                val info = JobInfo.Builder(
                    NotifyManager.notificationIdFor(SpaceScope.uidtTag(spec.space, spec.jobId)),
                    ComponentName(context, TransferJobService::class.java),
                )
                    .setUserInitiated(true)
                    .setRequiredNetwork(netReq)
                    .setExtras(extras)
                    .apply {
                        if (spec.totalBytes > 0) {
                            if (spec.direction == "download") setEstimatedNetworkBytes(spec.totalBytes, 0)
                            else setEstimatedNetworkBytes(0, spec.totalBytes)
                        }
                    }
                    .build()
                if (scheduler.schedule(info) == JobScheduler.RESULT_SUCCESS) return
            }
        }

        enqueueWorker(spec, ExistingWorkPolicy.REPLACE)
    }

    private fun enqueueWorker(spec: TransferJobSpec, policy: ExistingWorkPolicy) {
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(if (spec.wifiOnly) NetworkType.UNMETERED else NetworkType.CONNECTED)
            .build()
        val req = OneTimeWorkRequestBuilder<TransferWorker>()
            .setConstraints(constraints)
            .setInputData(workDataOf(TransferWorker.KEY_SPACE to spec.space, TransferWorker.KEY_JOB_ID to spec.jobId))
            .build()
        WorkManager.getInstance(context)
            .enqueueUniqueWork(SpaceScope.workName("transfer", spec.space, spec.jobId), policy, req)
    }

    // 覆盖安装可能清掉系统任务，但磁盘清单仍显示 running。只在业务队列重新接手时补调度。
    private fun recoverIfMissing(spec: TransferJobSpec, digest: String) {
        if (!spec.canRecover(digest)) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            val scheduler = context.getSystemService(JobScheduler::class.java)
            val id = NotifyManager.notificationIdFor(SpaceScope.uidtTag(spec.space, spec.jobId))
            if (scheduler?.getPendingJob(id) != null) return
        }
        // 恢复时应用未必在前台。保留系统现有的运行、排队和等待网络的工作。
        enqueueWorker(spec, ExistingWorkPolicy.KEEP)
    }

    private fun stopScheduledTransfer(space: String, jobId: String) {
        WorkManager.getInstance(context).cancelUniqueWork(SpaceScope.workName("transfer", space, jobId))
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            val scheduler = context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as? JobScheduler
            scheduler?.cancel(NotifyManager.notificationIdFor(SpaceScope.uidtTag(space, jobId)))
        }
        NotifyManager.cancel(context, jobId, space = space, kind = "transfer")
    }

    private fun pauseTransferInternal(space: String, jobId: String) {
        TransferStore.markPaused(context, space, jobId)
        stopScheduledTransfer(space, jobId)
    }

    private fun cancelTransferInternal(space: String, jobId: String) {
        TransferStore.markCancelled(context, space, jobId)
        stopScheduledTransfer(space, jobId)
    }

    @PluginMethod
    fun pause(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val jobId = call.getString("jobId")?.trim().orEmpty()
        if (jobId.isNotEmpty() && TransferStore.load(context, space, jobId) != null) {
            pauseTransferInternal(space, jobId)
        }
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun resume(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val jobId = call.getString("jobId")?.trim().orEmpty()
        val spec = if (jobId.isNotEmpty()) TransferStore.load(context, space, jobId) else null
        if (spec == null || spec.status == "cancelled" || spec.status == "done") {
            call.reject("Transfer job not resumable")
            return
        }
        TransferStore.clearPaused(context, space, jobId)
        val refreshed = TransferStore.load(context, space, jobId) ?: spec
        scheduleTransfer(refreshed)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun cancel(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val jobId = call.getString("jobId")?.trim().orEmpty()
        if (jobId.isNotEmpty() && TransferStore.load(context, space, jobId) != null) {
            cancelTransferInternal(space, jobId)
        }
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun pauseSpace(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        for (spec in TransferStore.list(context, space)) {
            if (spec.status == "pending" || spec.status == "running" || spec.status == "waiting_network") {
                pauseTransferInternal(space, spec.jobId)
            }
        }
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val jobId = call.getString("jobId")?.trim().orEmpty()
        val spec = if (jobId.isNotEmpty()) TransferStore.load(context, space, jobId) else null
        if (spec == null) {
            call.resolve(JSObject().put("exists", false))
            return
        }
        call.getString("recoverDigest")?.let { recoverIfMissing(spec, it) }
        call.resolve(spec.toSummaryJs().put("exists", true))
    }

    @PluginMethod
    fun listJobs(call: PluginCall) {
        val space = call.getString("space")
        val arr = JSArray()
        for (spec in TransferStore.list(context, space)) {
            arr.put(spec.toSummaryJs())
        }
        call.resolve(JSObject().put("jobs", arr))
    }

    @PluginMethod
    fun listUnacked(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val arr = JSArray()
        for (spec in TransferStore.listUnacked(context, space)) {
            arr.put(spec.toSummaryJs())
        }
        call.resolve(JSObject().put("jobs", arr))
    }

    @PluginMethod
    fun ack(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val jobId = call.getString("jobId")?.trim().orEmpty()
        val ok = jobId.isNotEmpty() && TransferStore.ack(context, space, jobId)
        if (ok) NotifyManager.cancel(context, jobId, space, "result:transfer")
        call.resolve(JSObject().put("ok", ok))
    }

    private fun TransferJobSpec.toSummaryJs(): JSObject = JSObject()
        .put("jobId", jobId)
        .put("bookId", bookId)
        .put("direction", direction)
        .put("status", status)
        .put("errorCode", errorCode)
        .put("doneBytes", doneBytes)
        .put("totalBytes", totalBytes)
        .put("seq", seq)
        .put("fromSeq", fromSeq)
        .put("epoch", epoch)
        .put("space", space)
        .put("handle", handle)
        .put("localPath", localPath)
        .put("otherJson", otherJson)
        .put("inputDigest", inputDigest)
}
