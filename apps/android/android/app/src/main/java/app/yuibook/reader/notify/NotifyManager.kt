package app.yuibook.reader.notify

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import app.yuibook.reader.MainActivity
import app.yuibook.reader.R
import app.yuibook.reader.SpaceScope

/**
 * 统一管理三个通知渠道，所有通知 ID 与 PendingIntent 均按 (space, kind, jobId) 复合隔离：
 * - playback: Media3 媒体播放（低优先级无声）
 * - progress: 后台 AI / 上传下载进度（静默，带暂停/取消按钮）
 * - alerts: 仅三类结果通知（解析/朗读完成、下载完成、出错停下）
 */
object NotifyManager {
    const val CHANNEL_PLAYBACK = "yuibook_playback"
    const val CHANNEL_PROGRESS = "yuibook_progress"
    const val CHANNEL_ALERTS = "yuibook_alerts"

    const val ACTION_OPEN_JOBS = "app.yuibook.reader.action.OPEN_JOBS"
    const val ACTION_PAUSE = "app.yuibook.reader.action.NOTIFY_PAUSE"
    const val ACTION_CANCEL = "app.yuibook.reader.action.NOTIFY_CANCEL"
    const val EXTRA_SPACE = "space"
    const val EXTRA_JOB_ID = "jobId"
    const val EXTRA_KIND = "kind"

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return

        val strings = TaskText.of(context)
        val playback = NotificationChannel(
            CHANNEL_PLAYBACK,
            strings.text("notify.playback"),
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            setShowBadge(false)
        }

        val progress = NotificationChannel(
            CHANNEL_PROGRESS,
            strings.text("notify.progress"),
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            setShowBadge(false)
            setSound(null, null)
        }

        val alerts = NotificationChannel(
            CHANNEL_ALERTS,
            strings.text("notify.alerts"),
            NotificationManager.IMPORTANCE_DEFAULT,
        ).apply {
        }

        manager.createNotificationChannels(listOf(playback, progress, alerts))
    }

    fun hasPermission(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED
    }

    fun notificationIdFor(tag: String): Int = (tag.hashCode() and 0x7fffffff).coerceAtLeast(1000)

    fun scopedTag(kind: String, space: String, jobId: String): String =
        SpaceScope.notifyTag(kind, space, jobId)

    private fun openJobsIntent(context: Context, requestCode: Int): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            action = ACTION_OPEN_JOBS
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun actionIntent(
        context: Context,
        action: String,
        space: String,
        jobId: String,
        kind: String,
        requestCode: Int,
    ): PendingIntent {
        val intent = Intent(context, NotifyActionReceiver::class.java).apply {
            this.action = action
            putExtra(EXTRA_SPACE, space)
            putExtra(EXTRA_JOB_ID, jobId)
            putExtra(EXTRA_KIND, kind)
        }
        return PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    fun buildProgressNotification(
        context: Context,
        jobId: String,
        kind: String,
        title: String,
        progress: TaskProgress,
        allowCancel: Boolean = true,
        space: String = "",
    ): Notification {
        ensureChannels(context)
        val tag = scopedTag(kind, space, jobId)
        val baseCode = notificationIdFor(tag)
        val builder = NotificationCompat.Builder(context, CHANNEL_PROGRESS)
            .setSmallIcon(R.drawable.ic_book)
            .setSubText(title)
            .setContentTitle(progress.stage)
            .setContentText(progress.detail)
            .setStyle(NotificationCompat.BigTextStyle().bigText(progress.detail))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setContentIntent(openJobsIntent(context, baseCode))
            .setProgress(100, progress.percent ?: 0, progress.percent == null)

        val strings = TaskText.of(context)
        builder.addAction(0, strings.text("notify.pause"), actionIntent(context, ACTION_PAUSE, space, jobId, kind, baseCode + 1))
        if (allowCancel) builder.addAction(0, strings.text("notify.cancel"), actionIntent(context, ACTION_CANCEL, space, jobId, kind, baseCode + 2))
        return builder.build()
    }

    fun taskResult(context: Context, jobId: String, title: String, key: String, space: String, kind: String) {
        // 应用正在接收结果时，避免再弹出“打开应用”的提醒。
        if (NotifyPlugin.visible) return
        showResult(context, jobId, title, TaskText.of(context).text(key), space, kind)
    }

    fun showResult(context: Context, tag: String, title: String, body: String, space: String = "", kind: String = "result") {
        if (!hasPermission(context)) return
        ensureChannels(context)
        val scoped = scopedTag("result:$kind", space, tag)
        val id = notificationIdFor(scoped)
        val notification = NotificationCompat.Builder(context, CHANNEL_ALERTS)
            .setSmallIcon(R.drawable.ic_book)
            .setContentTitle(title)
            .setContentText(body)
            .setAutoCancel(true)
            .setContentIntent(openJobsIntent(context, id))
            .build()
        try {
            NotificationManagerCompat.from(context).notify(id, notification)
        } catch (_: SecurityException) {
            // 权限被拒绝时静默忽略，不影响任务本身
        }
    }

    fun cancel(context: Context, tag: String, space: String = "", kind: String = "") {
        val resolvedTag = if (kind.isNotEmpty()) scopedTag(kind, space, tag) else tag
        NotificationManagerCompat.from(context).cancel(notificationIdFor(resolvedTag))
    }
}
