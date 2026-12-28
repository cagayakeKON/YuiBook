package app.yuibook.reader.transfer

import android.content.Context
import app.yuibook.reader.SpaceScope
import org.json.JSONObject
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList

data class TransferProgressEvent(
    val jobId: String,
    val bookId: String,
    val direction: String,
    val state: String, // "running" | "paused" | "waiting_network" | "done" | "failed" | "cancelled"
    val doneBytes: Long,
    val totalBytes: Long,
    val localPath: String = "",
    val errorCode: String = "",
    val space: String = "",
    val seq: Long = 0L,
    val fromSeq: Long = -1L,
    val epoch: String = "",
    val otherJson: String = "",
)

/**
 * 持久化后台传输任务清单、终态、暂停与取消标记。
 * 所有清单、分片与目标文件均按 (space, jobId) 复合键隔离；终态结果保留至前端显式 ack()，避免 WebView 销毁后丢失。
 */
object TransferStore {
    private val pausedJobs = ConcurrentHashMap.newKeySet<String>()
    private val cancelledJobs = ConcurrentHashMap.newKeySet<String>()
    private val listeners = CopyOnWriteArrayList<(TransferProgressEvent) -> Unit>()

    fun addListener(listener: (TransferProgressEvent) -> Unit) {
        if (!listeners.contains(listener)) listeners.add(listener)
    }

    fun removeListener(listener: (TransferProgressEvent) -> Unit) {
        listeners.remove(listener)
    }

    fun emit(event: TransferProgressEvent) {
        for (l in listeners) {
            try {
                l(event)
            } catch (_: Exception) {}
        }
    }

    /** 续传重扫分片会从头回报。在同一份清单内只接受新确认的字节。 */
    fun reporter(context: Context, spec: TransferJobSpec, notify: (Long) -> Unit): (Long, Long) -> Unit {
        var last = spec.doneBytes
        return { bytes, total ->
            if (bytes > last && !isPaused(context, spec.space, spec.jobId) && !isCancelled(context, spec.space, spec.jobId)) {
                last = bytes
                updateStatus(context, spec.space, spec.jobId, "running", doneBytes = bytes)
                emit(TransferProgressEvent(spec.jobId, spec.bookId, spec.direction, "running", bytes, total, space = spec.space))
                notify(bytes)
            }
        }
    }

    fun safeId(raw: String): String = SpaceScope.safeId(raw)

    private fun dir(context: Context): File = File(context.filesDir, "transfers").apply { mkdirs() }
    private fun key(space: String, jobId: String): String = SpaceScope.compositeKey(space, jobId)
    private fun specFile(context: Context, space: String, jobId: String): File = File(dir(context), "${key(space, jobId)}.json")
    fun piecesDir(context: Context, space: String, jobId: String): File = File(dir(context), "pieces_${key(space, jobId)}")

    /** 按 (space, bookId, handle) 生成严格位于本空间私有目录下的文件路径，防止路径穿越与跨空间访问 */
    fun resolveBookFile(context: Context, space: String, bookId: String, handle: String): File =
        SpaceScope.resolveInSpace(context, space, "books/${safeId(bookId)}", handle)

    fun resolveStageTempFile(context: Context, space: String, bookId: String, handle: String, sessionId: String): File =
        SpaceScope.resolveInSpace(context, space, "staging/${safeId(bookId)}", "${safeId(handle)}_${safeId(sessionId)}.part")

    // 每片确认后都更新清单。先写同目录临时文件，避免中断时截断原来的续传记录。
    private fun persist(context: Context, spec: TransferJobSpec) {
        val file = specFile(context, spec.space, spec.jobId)
        val temp = File(file.parentFile, file.name + ".tmp")
        temp.writeText(spec.toJson().toString())
        android.system.Os.rename(temp.path, file.path)
    }

    @Synchronized
    fun save(context: Context, spec: TransferJobSpec) {
        val k = key(spec.space, spec.jobId)
        pausedJobs.remove(k)
        cancelledJobs.remove(k)
        persist(context, spec)
    }

    @Synchronized
    fun updateStatus(
        context: Context,
        space: String,
        jobId: String,
        status: String,
        doneBytes: Long? = null,
        errorCode: String? = null,
        seq: Long? = null,
        fromSeq: Long? = null,
        epoch: String? = null,
        otherJson: String? = null,
    ) {
        val current = load(context, space, jobId) ?: return
        if (status != "pending" && (current.status == "cancelled" || (current.status == "paused" && status != "cancelled"))) return
        val next = current.copy(
            status = status,
            doneBytes = doneBytes ?: current.doneBytes,
            errorCode = errorCode ?: current.errorCode,
            seq = seq ?: current.seq,
            fromSeq = fromSeq ?: current.fromSeq,
            epoch = epoch ?: current.epoch,
            otherJson = otherJson ?: current.otherJson,
            updatedAt = System.currentTimeMillis(),
        )
        persist(context, next)
    }

    @Synchronized
    fun load(context: Context, space: String, jobId: String): TransferJobSpec? {
        val f = specFile(context, space, jobId)
        if (!f.exists()) return null
        return try {
            val spec = TransferJobSpec.fromJson(JSONObject(f.readText()))
            if (spec.space != space) return null
            spec
        } catch (_: Exception) {
            null
        }
    }

    @Synchronized
    fun list(context: Context, space: String? = null): List<TransferJobSpec> =
        dir(context).listFiles { f -> f.isFile && f.name.endsWith(".json") }
            ?.mapNotNull {
                try {
                    TransferJobSpec.fromJson(JSONObject(it.readText()))
                } catch (_: Exception) {
                    null
                }
            }
            ?.filter { space == null || it.space == space }
            .orEmpty()

    fun listUnacked(context: Context, space: String): List<TransferJobSpec> =
        list(context, space).filter { it.status == "done" || it.status == "failed" || it.status == "cancelled" }

    @Synchronized
    fun ack(context: Context, space: String, jobId: String): Boolean {
        val spec = load(context, space, jobId) ?: return false
        if (spec.space != space) return false
        val k = key(space, jobId)
        specFile(context, space, jobId).delete()
        piecesDir(context, space, jobId).deleteRecursively()
        pausedJobs.remove(k)
        cancelledJobs.remove(k)
        return true
    }

    fun markPaused(context: Context, space: String, jobId: String) {
        val spec = load(context, space, jobId) ?: return
        if (spec.space != space) return
        pausedJobs.add(key(space, jobId))
        updateStatus(context, space, jobId, status = "paused")
    }

    fun clearPaused(context: Context, space: String, jobId: String) {
        val spec = load(context, space, jobId) ?: return
        if (spec.space != space) return
        pausedJobs.remove(key(space, jobId))
        updateStatus(context, space, jobId, status = "pending", errorCode = "")
    }

    fun isPaused(context: Context, space: String, jobId: String): Boolean {
        if (pausedJobs.contains(key(space, jobId))) return true
        return load(context, space, jobId)?.status == "paused"
    }

    fun markCancelled(context: Context, space: String, jobId: String) {
        val spec = load(context, space, jobId) ?: return
        if (spec.space != space) return
        val k = key(space, jobId)
        pausedJobs.remove(k)
        cancelledJobs.add(k)
        updateStatus(context, space, jobId, status = "cancelled")
    }

    fun isCancelled(context: Context, space: String, jobId: String): Boolean {
        if (cancelledJobs.contains(key(space, jobId))) return true
        return load(context, space, jobId)?.status == "cancelled"
    }
}
