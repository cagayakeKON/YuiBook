package app.yuibook.reader.transfer

import android.app.job.JobParameters
import android.app.job.JobService
import android.os.Build
import app.yuibook.reader.notify.NotifyManager
import app.yuibook.reader.vault.SecureVault
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * Android 14+ (API 34+) 用户发起的数据传输任务 (UIDT)：
 * 按 (space, jobId) 隔离读取清单与通知，执行前校验所属空间、账号与凭据版本，区分可恢复暂停、断网等待与永久取消。
 */
class TransferJobService : JobService() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val runningJobs = mutableMapOf<Int, Job>()

    override fun onStartJob(params: JobParameters): Boolean {
        val space = params.extras.getString("space") ?: ""
        val jobId = params.extras.getString("jobId") ?: return false
        val spec = TransferStore.load(this, space, jobId) ?: return false
        if (spec.status == "cancelled" || spec.status == "paused" || spec.status == "done") return false

        fun showProgress(percent: Int) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return
            val notification = NotifyManager.buildProgressNotification(
                context = this,
                jobId = spec.jobId,
                kind = "transfer",
                title = spec.title,
                body = if (spec.direction == "download") "Downloading..." else "Uploading...",
                done = percent,
                total = 100,
                allowPause = true,
                space = spec.space,
            )
            setNotification(
                params,
                NotifyManager.notificationIdFor(NotifyManager.scopedTag("transfer", spec.space, spec.jobId)),
                notification,
                JOB_END_NOTIFICATION_POLICY_REMOVE,
            )
        }

        showProgress(0)
        val job = scope.launch {
            val session = SecureVault.getInstance(this@TransferJobService).getSession(spec.server, spec.space)
            val mismatch = session == null ||
                (spec.accountId.isNotEmpty() && session.accountId != spec.accountId) ||
                (spec.credentialVersion > 0L && session.version != spec.credentialVersion)
            if (mismatch) {
                TransferStore.updateStatus(this@TransferJobService, spec.space, spec.jobId, status = "failed", errorCode = "signedOut")
                TransferStore.emit(
                    TransferProgressEvent(spec.jobId, spec.bookId, spec.direction, "failed", 0, spec.totalBytes, errorCode = "signedOut", space = spec.space),
                )
                NotifyManager.showResult(this@TransferJobService, spec.jobId, spec.title, "Sign-in required to continue transfer", space = spec.space, kind = "transfer")
                jobFinished(params, false)
                return@launch
            }

            TransferStore.updateStatus(this@TransferJobService, spec.space, spec.jobId, status = "running", errorCode = "")
            val auth = TransferAuth(spec.server, session!!.accountId, session.token)
            val engine = TransferEngine()
            var lastPercent = 0
            val onProgress: (Long, Long) -> Unit = { done, total ->
                TransferStore.emit(TransferProgressEvent(spec.jobId, spec.bookId, spec.direction, "running", done, total, space = spec.space))
                val percent = (done * 100 / total.coerceAtLeast(1L)).toInt().coerceIn(0, 100)
                if (percent != lastPercent) {
                    lastPercent = percent
                    showProgress(percent)
                }
            }
            val outcome = if (spec.direction == "download") {
                engine.download(
                    spec = spec,
                    auth = auth,
                    piecesDir = TransferStore.piecesDir(this@TransferJobService, spec.space, spec.jobId),
                    isCancelled = { TransferStore.isCancelled(this@TransferJobService, spec.space, spec.jobId) },
                    isPaused = { TransferStore.isPaused(this@TransferJobService, spec.space, spec.jobId) },
                    onProgress = onProgress,
                )
            } else {
                engine.upload(
                    spec = spec,
                    auth = auth,
                    isCancelled = { TransferStore.isCancelled(this@TransferJobService, spec.space, spec.jobId) },
                    isPaused = { TransferStore.isPaused(this@TransferJobService, spec.space, spec.jobId) },
                    onProgress = onProgress,
                )
            }

            when (outcome) {
                is TransferOutcome.Completed -> {
                    TransferStore.updateStatus(
                        this@TransferJobService,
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
                        NotifyManager.showResult(this@TransferJobService, spec.jobId, spec.title, "Download complete", space = spec.space, kind = "transfer")
                    }
                    jobFinished(params, false)
                }
                is TransferOutcome.Conflict -> {
                    TransferStore.updateStatus(
                        this@TransferJobService,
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
                    jobFinished(params, false)
                }
                is TransferOutcome.Failed -> {
                    if (outcome.retryable) {
                        TransferStore.updateStatus(this@TransferJobService, spec.space, spec.jobId, status = "waiting_network", errorCode = outcome.code)
                        TransferStore.emit(
                            TransferProgressEvent(spec.jobId, spec.bookId, spec.direction, "waiting_network", 0, spec.totalBytes, errorCode = outcome.code, space = spec.space),
                        )
                        jobFinished(params, true)
                    } else {
                        TransferStore.updateStatus(this@TransferJobService, spec.space, spec.jobId, status = "failed", errorCode = outcome.code)
                        NotifyManager.showResult(this@TransferJobService, spec.jobId, spec.title, outcome.message, space = spec.space, kind = "transfer")
                        TransferStore.emit(
                            TransferProgressEvent(spec.jobId, spec.bookId, spec.direction, "failed", 0, spec.totalBytes, errorCode = outcome.code, space = spec.space),
                        )
                        jobFinished(params, false)
                    }
                }
                TransferOutcome.Paused -> {
                    TransferStore.updateStatus(this@TransferJobService, spec.space, spec.jobId, status = "paused")
                    TransferStore.emit(TransferProgressEvent(spec.jobId, spec.bookId, spec.direction, "paused", 0, spec.totalBytes, space = spec.space))
                    jobFinished(params, false)
                }
                TransferOutcome.Cancelled -> {
                    TransferStore.updateStatus(this@TransferJobService, spec.space, spec.jobId, status = "cancelled")
                    TransferStore.emit(TransferProgressEvent(spec.jobId, spec.bookId, spec.direction, "cancelled", 0, spec.totalBytes, space = spec.space))
                    jobFinished(params, false)
                }
            }
        }
        runningJobs[params.jobId] = job
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean {
        runningJobs.remove(params.jobId)?.cancel()
        val space = params.extras.getString("space") ?: ""
        val jobId = params.extras.getString("jobId") ?: return false
        return !TransferStore.isCancelled(this, space, jobId) && !TransferStore.isPaused(this, space, jobId)
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }
}
