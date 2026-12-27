package app.yuibook.reader.requests

import android.content.Context
import app.yuibook.reader.SpaceScope
import org.json.JSONObject
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList

data class AiQueueEvent(
    val jobId: String,
    val bookId: String,
    val kind: String,
    // "running" | "waiting_network" | "paused_user" | "paused_timeout" | "done" | "failed" | "cancelled"
    val state: String,
    val done: Int,
    val failed: Int,
    val total: Int,
    val reason: String = "",
    val space: String = "",
    val activity: AiActivity = AiActivity(),
)

/**
 * 持久化后台 AI 批次清单、终态与结果文件：
 * - 所有目录、状态与暂停/取消标记均按 (space, jobId) 复合键隔离
 * - 相同 jobId 但输入摘要不同时清除旧结果，绝不复用过期输出
 * - 终态结果保留至前端校验归属并显式 ack() 后才清理
 */
object AiQueueStore {
    private val pausedJobs = ConcurrentHashMap.newKeySet<String>()
    private val cancelledJobs = ConcurrentHashMap.newKeySet<String>()
    private val active = ConcurrentHashMap<String, AiActivity>()
    fun activity(manifest: AiBatchManifest): AiActivity =
        if (manifest.status == "running") active[key(manifest.space, manifest.jobId)] ?: AiActivity() else AiActivity()

    private val listeners = CopyOnWriteArrayList<(AiQueueEvent) -> Unit>()

    fun addListener(listener: (AiQueueEvent) -> Unit) {
        if (!listeners.contains(listener)) listeners.add(listener)
    }

    fun removeListener(listener: (AiQueueEvent) -> Unit) {
        listeners.remove(listener)
    }

    fun emit(event: AiQueueEvent) {
        val k = key(event.space, event.jobId)
        if (event.state == "running") active[k] = event.activity else active.remove(k)
        for (l in listeners) {
            try {
                l(event)
            } catch (_: Exception) {}
        }
    }

    fun safeId(raw: String): String = SpaceScope.safeId(raw)
    private fun key(space: String, jobId: String): String = SpaceScope.compositeKey(space, jobId)
    private fun rootDir(context: Context): File = File(context.filesDir, "ai_jobs").apply { mkdirs() }

    fun jobDir(context: Context, space: String, jobId: String): File {
        val root = rootDir(context)
        val dir = File(root, key(space, jobId)).canonicalFile
        val rootPath = root.canonicalPath + File.separator
        require(dir.path.startsWith(rootPath)) { "Job dir escapes sandbox: $jobId" }
        dir.mkdirs()
        return dir
    }

    fun resolveInside(jobDir: File, subDir: String, fileName: String): File {
        val parent = File(jobDir, subDir).canonicalFile
        val jobPath = jobDir.canonicalPath + File.separator
        require(parent.path.startsWith(jobPath)) { "Subdir escapes job dir" }
        parent.mkdirs()
        val target = File(parent, safeId(fileName)).canonicalFile
        require(target.path.startsWith(parent.canonicalPath + File.separator)) { "File escapes subdir" }
        return target
    }

    private fun manifestFile(context: Context, space: String, jobId: String): File =
        File(jobDir(context, space, jobId), "manifest.json")

    @Synchronized
    fun saveManifest(context: Context, manifest: AiBatchManifest) {
        val k = key(manifest.space, manifest.jobId)
        active.remove(k)
        pausedJobs.remove(k)
        cancelledJobs.remove(k)
        val existing = loadManifest(context, manifest.space, manifest.jobId)
        if (existing != null) {
            val digestChanged = existing.inputDigest != manifest.inputDigest
            if (digestChanged) {
                File(jobDir(context, manifest.space, manifest.jobId), "res").deleteRecursively()
            } else {
                val prevByItem = existing.items.associateBy { it.itemId }
                for (item in manifest.items) {
                    val prev = prevByItem[item.itemId]
                    if (prev != null && prev.inputDigest != item.inputDigest) {
                        File(item.outputFile).delete()
                        AiBatchRunner.errorFileFor(item.outputFile).delete()
                    }
                }
            }
        }
        manifestFile(context, manifest.space, manifest.jobId).writeText(manifest.toJson().toString())
    }

    @Synchronized
    fun updateStatus(
        context: Context,
        space: String,
        jobId: String,
        status: String,
        errorReason: String = "",
        failedCount: Int? = null,
    ) {
        val current = loadManifest(context, space, jobId) ?: return
        if (current.space != space) return
        if (status != "pending" && (current.status == "cancelled" || (current.status == "paused_user" && status != "cancelled"))) return
        if (status != "running") active.remove(key(space, jobId))
        val next = current.copy(
            status = status,
            errorReason = errorReason,
            failedCount = failedCount ?: current.failedCount,
            updatedAt = System.currentTimeMillis(),
        )
        manifestFile(context, space, jobId).writeText(next.toJson().toString())
    }

    @Synchronized
    fun loadManifest(context: Context, space: String, jobId: String): AiBatchManifest? {
        val f = try {
            manifestFile(context, space, jobId)
        } catch (_: Exception) {
            return null
        }
        if (!f.exists()) return null
        return try {
            val m = AiBatchManifest.fromJson(JSONObject(f.readText()))
            if (m.space != space) null else m
        } catch (_: Exception) {
            null
        }
    }

    @Synchronized
    fun listManifests(context: Context, space: String? = null): List<AiBatchManifest> =
        rootDir(context).listFiles { f -> f.isDirectory }
            ?.mapNotNull { dir ->
                val mf = File(dir, "manifest.json")
                if (!mf.exists()) null
                else try {
                    AiBatchManifest.fromJson(JSONObject(mf.readText()))
                } catch (_: Exception) {
                    null
                }
            }
            ?.filter { space == null || it.space == space }
            .orEmpty()

    fun listUnacked(context: Context, space: String): List<AiBatchManifest> =
        listManifests(context, space).filter {
            it.status == "done" || it.status == "failed" || it.status == "cancelled" || it.status == "paused_timeout"
        }

    fun countDone(manifest: AiBatchManifest): Int =
        manifest.items.count { File(it.outputFile).let { f -> f.exists() && f.length() > 0L } }

    fun countFailed(manifest: AiBatchManifest): Int =
        manifest.items.count { AiBatchRunner.errorFileFor(it.outputFile).let { f -> f.exists() && f.length() > 0L } }

    fun ack(context: Context, space: String, jobId: String): Boolean {
        val manifest = loadManifest(context, space, jobId) ?: return false
        if (manifest.space != space) return false
        drop(context, space, jobId)
        return true
    }

    fun drop(context: Context, space: String, jobId: String) {
        val k = key(space, jobId)
        active.remove(k)
        pausedJobs.remove(k)
        cancelledJobs.remove(k)
        try {
            jobDir(context, space, jobId).deleteRecursively()
        } catch (_: Exception) {}
    }

    fun markPausedUser(context: Context, space: String, jobId: String) {
        val manifest = loadManifest(context, space, jobId) ?: return
        if (manifest.space != space) return
        pausedJobs.add(key(space, jobId))
        updateStatus(context, space, jobId, status = "paused_user", errorReason = "paused")
    }

    fun clearPaused(context: Context, space: String, jobId: String) {
        val manifest = loadManifest(context, space, jobId) ?: return
        if (manifest.space != space) return
        pausedJobs.remove(key(space, jobId))
        updateStatus(context, space, jobId, status = "pending", errorReason = "")
    }

    fun isPaused(context: Context, space: String, jobId: String): Boolean {
        if (pausedJobs.contains(key(space, jobId))) return true
        return loadManifest(context, space, jobId)?.status == "paused_user"
    }

    fun markCancelled(context: Context, space: String, jobId: String) {
        val manifest = loadManifest(context, space, jobId) ?: return
        if (manifest.space != space) return
        val k = key(space, jobId)
        pausedJobs.remove(k)
        cancelledJobs.add(k)
        updateStatus(context, space, jobId, status = "cancelled", errorReason = "cancelled")
    }

    fun isCancelled(context: Context, space: String, jobId: String): Boolean {
        if (cancelledJobs.contains(key(space, jobId))) return true
        return loadManifest(context, space, jobId)?.status == "cancelled"
    }
}
