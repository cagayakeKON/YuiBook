package app.yuibook.reader.requests

import android.content.Context
import android.content.pm.ServiceInfo
import android.os.Build
import androidx.work.CoroutineWorker
import androidx.work.ForegroundInfo
import androidx.work.WorkerParameters
import app.yuibook.reader.BuildConfig
import app.yuibook.reader.notify.NotifyManager
import app.yuibook.reader.vault.SecureVault

/**
 * WorkManager 后台 AI 请求 Worker：
 * - 按 (space, jobId) 复合隔离，并逐服务核对密钥版本
 * - 严格区分 waiting_network（断网后 WorkManager 自动重试）、paused_user（需用户手动恢复）与 paused_timeout（超时待续）
 * - HTTP 4xx 单项失败不吞掉其他可重试项，也不标为成功完成
 */
class AiQueueWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {

    companion object {
        const val KEY_SPACE = "space"
        const val KEY_JOB_ID = "jobId"

        fun shouldRunForStatus(status: String): Boolean =
            status == "pending" || status == "waiting_network" || status == "running"
    }

    private fun foregroundInfo(manifest: AiBatchManifest, done: Int, total: Int): ForegroundInfo {
        val label = when (manifest.kind) {
            "speech" -> "Generating audio ($done/$total)"
            "align" -> "Aligning audiobook ($done/$total)"
            else -> "Analyzing book ($done/$total)"
        }
        val notification = NotifyManager.buildProgressNotification(
            context = applicationContext,
            jobId = manifest.jobId,
            kind = "ai",
            title = manifest.title,
            body = label,
            done = done,
            total = total.coerceAtLeast(1),
            allowPause = true,
            space = manifest.space,
        )
        val id = NotifyManager.notificationIdFor(NotifyManager.scopedTag("ai", manifest.space, manifest.jobId))
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ForegroundInfo(id, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            ForegroundInfo(id, notification)
        }
    }

    override suspend fun doWork(): Result {
        val space = inputData.getString(KEY_SPACE) ?: ""
        val jobId = inputData.getString(KEY_JOB_ID) ?: return Result.failure()
        val manifest = AiQueueStore.loadManifest(applicationContext, space, jobId) ?: return Result.success()
        if (!shouldRunForStatus(manifest.status)) return Result.success()

        val initialDone = AiQueueStore.countDone(manifest)
        try {
            setForeground(foregroundInfo(manifest, initialDone, manifest.items.size))
        } catch (_: Exception) {}

        AiQueueStore.updateStatus(applicationContext, space, jobId, status = "running", errorReason = "")
        val vault = SecureVault.getInstance(applicationContext)
        val debugBase = if (BuildConfig.DEBUG && manifest.debugBaseUrl.startsWith("http://127.0.0.1:")) manifest.debugBaseUrl.trimEnd('/') else ""
        val resolver: (String, String, String) -> String = if (debugBase.isNotEmpty()) {
            { service, operation, query ->
                AiEndpoints.resolve(service, operation, query)
                val q = query.trim().removePrefix("?")
                if (q.isEmpty()) "$debugBase/ai/$service/$operation" else "$debugBase/ai/$service/$operation?$q"
            }
        } else {
            AiEndpoints::resolve
        }
        val runner = AiBatchRunner(
            keyProvider = { service ->
                val rec = vault.getSecretRecord(service, manifest.space)
                val expectedVer = manifest.expectedCredentialVersion(service)
                if (rec == null || (expectedVer > 0L && rec.version != expectedVer)) null else rec.value
            },
            endpointResolver = resolver,
        )
        var lastReported = -1

        val result = runner.run(
            manifest = manifest,
            isPaused = { AiQueueStore.isPaused(applicationContext, space, jobId) },
            isCancelled = { AiQueueStore.isCancelled(applicationContext, space, jobId) },
            isTimedOut = { isStopped },
            onProgress = { done, total ->
                AiQueueStore.emit(AiQueueEvent(jobId, manifest.bookId, manifest.kind, "running", done, 0, total, space = manifest.space))
                if (done != lastReported) {
                    lastReported = done
                    setForegroundAsync(foregroundInfo(manifest, done, total))
                }
            },
        )

        return when (result.reason) {
            AiStopReason.COMPLETED -> {
                AiQueueStore.updateStatus(applicationContext, space, jobId, status = "done", errorReason = "", failedCount = 0)
                AiQueueStore.emit(AiQueueEvent(jobId, manifest.bookId, manifest.kind, "done", result.done, 0, result.total, space = manifest.space))
                NotifyManager.showResult(
                    applicationContext,
                    jobId,
                    manifest.title,
                    if (manifest.kind == "speech") "Audio generation complete" else "Analysis complete",
                    space = manifest.space,
                    kind = "ai",
                )
                Result.success()
            }
            AiStopReason.PARTIAL_FAILED -> {
                AiQueueStore.updateStatus(applicationContext, space, jobId, status = "failed", errorReason = "partial", failedCount = result.failed)
                AiQueueStore.emit(AiQueueEvent(jobId, manifest.bookId, manifest.kind, "failed", result.done, result.failed, result.total, "partial", space = manifest.space))
                NotifyManager.showResult(
                    applicationContext,
                    jobId,
                    manifest.title,
                    "Paused: some items failed (${result.failed}/${result.total})",
                    space = manifest.space,
                    kind = "ai",
                )
                Result.failure()
            }
            AiStopReason.PAUSED -> {
                AiQueueStore.updateStatus(applicationContext, space, jobId, status = "paused_user", errorReason = "paused", failedCount = result.failed)
                AiQueueStore.emit(AiQueueEvent(jobId, manifest.bookId, manifest.kind, "paused_user", result.done, result.failed, result.total, "paused", space = manifest.space))
                Result.success()
            }
            AiStopReason.CANCELLED -> {
                AiQueueStore.updateStatus(applicationContext, space, jobId, status = "cancelled", errorReason = "cancelled", failedCount = result.failed)
                AiQueueStore.emit(AiQueueEvent(jobId, manifest.bookId, manifest.kind, "cancelled", result.done, result.failed, result.total, "cancelled", space = manifest.space))
                Result.success()
            }
            AiStopReason.TIMEOUT_LIMIT -> {
                AiQueueStore.updateStatus(applicationContext, space, jobId, status = "paused_timeout", errorReason = "timeout", failedCount = result.failed)
                AiQueueStore.emit(AiQueueEvent(jobId, manifest.bookId, manifest.kind, "paused_timeout", result.done, result.failed, result.total, "timeout", space = manifest.space))
                Result.success()
            }
            AiStopReason.AUTH_FAILED -> {
                AiQueueStore.updateStatus(applicationContext, space, jobId, status = "failed", errorReason = "auth", failedCount = result.failed)
                AiQueueStore.emit(AiQueueEvent(jobId, manifest.bookId, manifest.kind, "failed", result.done, result.failed, result.total, "auth", space = manifest.space))
                NotifyManager.showResult(applicationContext, jobId, manifest.title, "Paused: API key error", space = manifest.space, kind = "ai")
                Result.failure()
            }
            AiStopReason.BALANCE_EXHAUSTED -> {
                AiQueueStore.updateStatus(applicationContext, space, jobId, status = "failed", errorReason = "balance", failedCount = result.failed)
                AiQueueStore.emit(AiQueueEvent(jobId, manifest.bookId, manifest.kind, "failed", result.done, result.failed, result.total, "balance", space = manifest.space))
                NotifyManager.showResult(applicationContext, jobId, manifest.title, "Paused: API balance exhausted", space = manifest.space, kind = "ai")
                Result.failure()
            }
            AiStopReason.NETWORK_RETRY -> {
                AiQueueStore.updateStatus(applicationContext, space, jobId, status = "waiting_network", errorReason = "network", failedCount = result.failed)
                AiQueueStore.emit(AiQueueEvent(jobId, manifest.bookId, manifest.kind, "waiting_network", result.done, result.failed, result.total, "network", space = manifest.space))
                Result.retry()
            }
        }
    }
}
