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

    const val ACTION_PAUSE = "app.yuibook.reader.action.NOTIFY_PAUSE"
    const val ACTION_CANCEL = "app.yuibook.reader.action.NOTIFY_CANCEL"
    const val EXTRA_SPACE = "space"
    const val EXTRA_JOB_ID = "jobId"
    const val EXTRA_KIND = "kind"

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return

        val playback = NotificationChannel(
            CHANNEL_PLAYBACK,
            "Playback",
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "Audiobook and speech playback controls"
            setShowBadge(false)
        }

        val progress = NotificationChannel(
            CHANNEL_PROGRESS,
            "Background tasks",
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "Background analysis, speech generation, and file transfers"
            setShowBadge(false)
            setSound(null, null)
        }

        val alerts = NotificationChannel(
            CHANNEL_ALERTS,
            "Task updates",
            NotificationManager.IMPORTANCE_DEFAULT,
        ).apply {
            description = "Completion and error alerts for background tasks"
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

    private fun openAppIntent(context: Context, requestCode: Int): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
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
        body: String,
        done: Int,
        total: Int,
        allowPause: Boolean = true,
        space: String = "",
    ): Notification {
        ensureChannels(context)
        val tag = scopedTag(kind, space, jobId)
        val baseCode = notificationIdFor(tag)
        val builder = NotificationCompat.Builder(context, CHANNEL_PROGRESS)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setContentIntent(openAppIntent(context, baseCode))
            .setProgress(total.coerceAtLeast(1), done.coerceIn(0, total.coerceAtLeast(1)), total <= 0)

        if (allowPause) {
            builder.addAction(
                0,
                "Pause",
                actionIntent(context, ACTION_PAUSE, space, jobId, kind, baseCode + 1),
            )
        }
        builder.addAction(
            0,
            "Cancel",
            actionIntent(context, ACTION_CANCEL, space, jobId, kind, baseCode + 2),
        )
        return builder.build()
    }

    fun showResult(context: Context, tag: String, title: String, body: String, space: String = "", kind: String = "result") {
        if (!hasPermission(context)) return
        ensureChannels(context)
        val scoped = scopedTag("result:$kind", space, tag)
        val id = notificationIdFor(scoped)
        val notification = NotificationCompat.Builder(context, CHANNEL_ALERTS)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setAutoCancel(true)
            .setContentIntent(openAppIntent(context, id))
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
