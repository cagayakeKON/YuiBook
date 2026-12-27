package app.yuibook.reader.transfer

import android.content.Context
import android.content.pm.ServiceInfo
import android.os.Build
import androidx.work.CoroutineWorker
import androidx.work.ForegroundInfo
import androidx.work.WorkerParameters
import app.yuibook.reader.notify.NotifyManager
import app.yuibook.reader.vault.SecureVault

/**
 * Android 8–13 (API 26–33) 后台分片传输 Worker：
 * 按 (space, jobId) 复合隔离，区分 waiting_network（断网自动重试）、paused（可恢复暂停）与 cancelled（永久取消）。
 */
class TransferWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {

    companion object {
        const val KEY_SPACE = "space"
        const val KEY_JOB_ID = "jobId"
    }

    private fun foregroundInfo(spec: TransferJobSpec, donePercent: Int): ForegroundInfo {
        val notification = NotifyManager.buildProgressNotification(
            context = applicationContext,
            jobId = spec.jobId,
            kind = "transfer",
            title = spec.title,
            body = if (spec.direction == "download") "Downloading ($donePercent%)" else "Uploading ($donePercent%)",
            done = donePercent,
            total = 100,
            allowPause = true,
            space = spec.space,
        )
        val id = NotifyManager.notificationIdFor(NotifyManager.scopedTag("transfer", spec.space, spec.jobId))
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ForegroundInfo(id, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            ForegroundInfo(id, notification)
        }
    }

    override suspend fun doWork(): Result {
        val space = inputData.getString(KEY_SPACE) ?: ""
        val jobId = inputData.getString(KEY_JOB_ID) ?: return Result.failure()
        val spec = TransferStore.load(applicationContext, space, jobId) ?: return Result.success()
        if (spec.status == "cancelled" || spec.status == "paused" || spec.status == "done" || spec.status == "failed") return Result.success()

        try {
            setForeground(foregroundInfo(spec, 0))
        } catch (_: Exception) {}

        val session = SecureVault.getInstance(applicationContext).getSession(spec.server, spec.space)
        val mismatch = session == null ||
            (spec.accountId.isNotEmpty() && session.accountId != spec.accountId) ||
            (spec.credentialVersion > 0L && session.version != spec.credentialVersion)
        if (mismatch) {
            TransferStore.updateStatus(applicationContext, spec.space, spec.jobId, status = "failed", errorCode = "signedOut")
            TransferStore.emit(
                TransferProgressEvent(spec.jobId, spec.bookId, spec.direction, "failed", 0, spec.totalBytes, errorCode = "signedOut", space = spec.space),
            )
            NotifyManager.showResult(applicationContext, spec.jobId, spec.title, "Sign-in required to continue transfer", space = spec.space, kind = "transfer")
            return Result.failure()
        }

        TransferStore.updateStatus(applicationContext, spec.space, spec.jobId, status = "running", errorCode = "")
        val auth = TransferAuth(spec.server, session!!.accountId, session.token)
        val engine = TransferEngine()
        var lastPct = -1
        val onProgress: (Long, Long) -> Unit = { done, total ->
            TransferStore.emit(TransferProgressEvent(spec.jobId, spec.bookId, spec.direction, "running", done, total, space = spec.space))
            val pct = if (total > 0) ((done * 100) / total).toInt().coerceIn(0, 100) else 0
            if (pct != lastPct) {
                lastPct = pct
                setForegroundAsync(foregroundInfo(spec, pct))
            }
        }

        val outcome = if (spec.direction == "download") {
            engine.download(
                spec = spec,
                auth = auth,
                piecesDir = TransferStore.piecesDir(applicationContext, spec.space, spec.jobId),
                isCancelled = { TransferStore.isCancelled(applicationContext, spec.space, spec.jobId) },
                isPaused = { isStopped || TransferStore.isPaused(applicationContext, spec.space, spec.jobId) },
                onProgress = onProgress,
            )
        } else {
            engine.upload(
                spec = spec,
                auth = auth,
                isCancelled = { TransferStore.isCancelled(applicationContext, spec.space, spec.jobId) },
                isPaused = { isStopped || TransferStore.isPaused(applicationContext, spec.space, spec.jobId) },
                onProgress = onProgress,
            )
        }

        return when (outcome) {
            is TransferOutcome.Completed -> {
                TransferStore.updateStatus(
                    applicationContext,
                    spec.space,
                    spec.jobId,
                    status = "done",
                    doneBytes = outcome.bytes,
                    seq = outcome.seq,
                    fromSeq = outcome.fromSeq,
                    epoch = outcome.epoch,
                    errorCode = "",
                )
                TransferStore.emit(
                    TransferProgressEvent(
                        spec.jobId,
                        spec.bookId,
                        spec.direction,
                        "done",
                        outcome.bytes,
                        outcome.bytes,
                        localPath = outcome.localPath,
                        space = spec.space,
                        seq = outcome.seq,
                        fromSeq = outcome.fromSeq,
                        epoch = outcome.epoch,
                    ),
                )
                if (spec.direction == "download") {
                    NotifyManager.showResult(applicationContext, spec.jobId, spec.title, "Download complete", space = spec.space, kind = "transfer")
                }
                Result.success()
            }
            is TransferOutcome.Conflict -> {
                TransferStore.updateStatus(
                    applicationContext,
                    spec.space,
                    spec.jobId,
                    status = "failed",
                    errorCode = "other",
                    otherJson = outcome.otherJson,
                )
                TransferStore.emit(
                    TransferProgressEvent(
                        spec.jobId,
                        spec.bookId,
                        spec.direction,
                        "failed",
                        0,
                        spec.totalBytes,
                        errorCode = "other",
                        space = spec.space,
                        otherJson = outcome.otherJson,
                    ),
                )
                Result.failure()
            }
            is TransferOutcome.Failed -> {
                if (outcome.retryable) {
                    TransferStore.updateStatus(applicationContext, spec.space, spec.jobId, status = "waiting_network", errorCode = outcome.code)
                    TransferStore.emit(
                        TransferProgressEvent(spec.jobId, spec.bookId, spec.direction, "waiting_network", 0, spec.totalBytes, errorCode = outcome.code, space = spec.space),
                    )
                    Result.retry()
                } else {
                    TransferStore.updateStatus(applicationContext, spec.space, spec.jobId, status = "failed", errorCode = outcome.code)
                    TransferStore.emit(
                        TransferProgressEvent(spec.jobId, spec.bookId, spec.direction, "failed", 0, spec.totalBytes, errorCode = outcome.code, space = spec.space),
                    )
                    NotifyManager.showResult(applicationContext, spec.jobId, spec.title, outcome.message, space = spec.space, kind = "transfer")
                    Result.failure()
                }
            }
            TransferOutcome.Paused -> {
                if (TransferStore.isPaused(applicationContext, spec.space, spec.jobId)) {
                    TransferStore.updateStatus(applicationContext, spec.space, spec.jobId, status = "paused")
                    TransferStore.emit(TransferProgressEvent(spec.jobId, spec.bookId, spec.direction, "paused", 0, spec.totalBytes, space = spec.space))
                    Result.success()
                } else {
                    // 系统因资源限制中止 worker，允许 WorkManager 后续续传
                    Result.retry()
                }
            }
            TransferOutcome.Cancelled -> {
                TransferStore.updateStatus(applicationContext, spec.space, spec.jobId, status = "cancelled")
                TransferStore.emit(TransferProgressEvent(spec.jobId, spec.bookId, spec.direction, "cancelled", 0, spec.totalBytes, space = spec.space))
                Result.success()
            }
        }
    }
}
