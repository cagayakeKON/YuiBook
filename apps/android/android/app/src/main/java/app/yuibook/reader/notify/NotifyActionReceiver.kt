package app.yuibook.reader.notify

import android.app.job.JobScheduler
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.work.WorkManager
import app.yuibook.reader.SpaceScope
import app.yuibook.reader.requests.AiQueueStore
import app.yuibook.reader.transfer.TransferStore
import java.util.concurrent.CopyOnWriteArrayList

typealias NotifyActionListener = (action: String, space: String, jobId: String, kind: String) -> Unit

/**
 * 接收通知栏的“暂停”和“取消”按钮点击。
 * 按 (space, jobId) 复合隔离直接操作调度器与持久化状态，确保 Activity / WebView 已销毁时依然立即生效且不误伤其他空间。
 */
class NotifyActionReceiver : BroadcastReceiver() {

    companion object {
        private val listeners = CopyOnWriteArrayList<NotifyActionListener>()

        fun register(listener: NotifyActionListener) {
            if (!listeners.contains(listener)) listeners.add(listener)
        }

        fun unregister(listener: NotifyActionListener) {
            listeners.remove(listener)
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        val space = intent.getStringExtra(NotifyManager.EXTRA_SPACE) ?: ""
        val jobId = intent.getStringExtra(NotifyManager.EXTRA_JOB_ID) ?: return
        val kind = intent.getStringExtra(NotifyManager.EXTRA_KIND).orEmpty()

        when (kind) {
            "transfer" -> {
                if (action == NotifyManager.ACTION_PAUSE) {
                    TransferStore.markPaused(context, space, jobId)
                    WorkManager.getInstance(context).cancelUniqueWork(SpaceScope.workName("transfer", space, jobId))
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                        val scheduler = context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as? JobScheduler
                        scheduler?.cancel(NotifyManager.notificationIdFor(SpaceScope.uidtTag(space, jobId)))
                    }
                    NotifyManager.cancel(context, jobId, space = space, kind = "transfer")
                } else if (action == NotifyManager.ACTION_CANCEL) {
                    TransferStore.markCancelled(context, space, jobId)
                    WorkManager.getInstance(context).cancelUniqueWork(SpaceScope.workName("transfer", space, jobId))
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                        val scheduler = context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as? JobScheduler
                        scheduler?.cancel(NotifyManager.notificationIdFor(SpaceScope.uidtTag(space, jobId)))
                    }
                    NotifyManager.cancel(context, jobId, space = space, kind = "transfer")
                }
            }
            "ai" -> {
                if (action == NotifyManager.ACTION_PAUSE) {
                    AiQueueStore.markPausedUser(context, space, jobId)
                    WorkManager.getInstance(context).cancelUniqueWork(SpaceScope.workName("ai", space, jobId))
                    NotifyManager.cancel(context, jobId, space = space, kind = "ai")
                } else if (action == NotifyManager.ACTION_CANCEL) {
                    AiQueueStore.markCancelled(context, space, jobId)
                    WorkManager.getInstance(context).cancelUniqueWork(SpaceScope.workName("ai", space, jobId))
                    NotifyManager.cancel(context, jobId, space = space, kind = "ai")
                }
            }
        }

        for (listener in listeners) {
            try {
                listener(action, space, jobId, kind)
            } catch (_: Exception) {}
        }
    }
}
