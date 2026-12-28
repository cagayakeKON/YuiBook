package app.yuibook.reader.notify

import android.Manifest
import android.content.Intent
import android.os.Build
import android.content.Context
import android.app.NotificationManager
import app.yuibook.reader.requests.AiQueueStore
import app.yuibook.reader.transfer.TransferStore
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

@CapacitorPlugin(
    name = "YuiBookNotify",
    permissions = [
        Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications"),
    ],
)
class NotifyPlugin : Plugin() {
    companion object {
        @Volatile var visible = false
            private set
    }

    override fun handleOnResume() {
        super.handleOnResume()
        visible = true
    }

    override fun handleOnPause() {
        visible = false
        super.handleOnPause()
    }

    override fun load() {
        super.load()
        NotifyManager.ensureChannels(context)
    }

    override fun handleOnNewIntent(intent: Intent) {
        if (intent.action != NotifyManager.ACTION_OPEN_JOBS ||
            intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return

        // 冷启动时任务队列还在恢复，保留点击，等网页注册监听后再交给它。
        bridge.execute { notifyListeners("openJobs", JSObject(), true) }
    }

    @PluginMethod
    fun setLanguage(call: PluginCall) {
        val language = if (call.getString("language") == "zh-Hans") "zh-Hans" else "en"
        val prefs = context.getSharedPreferences("notifications", Context.MODE_PRIVATE)
        if (prefs.getString("language", null) != language) {
            prefs.edit().putString("language", language).apply()
            NotifyManager.ensureChannels(context)
            refreshProgress()
        }
        call.resolve()
    }

    // 只更新仍在通知栏里的任务，不为已经结束或没有通知权限的任务创建通知。
    private fun refreshProgress() {
        if (!NotifyManager.hasPermission(context)) return
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val active = manager.activeNotifications.map { it.id }.toSet()
        if (active.isEmpty()) return
        val text = TaskText.of(context)
        fun update(jobId: String, space: String, kind: String, title: String, progress: TaskProgress, allowCancel: Boolean) {
            val id = NotifyManager.notificationIdFor(NotifyManager.scopedTag(kind, space, jobId))
            if (id in active) manager.notify(id, NotifyManager.buildProgressNotification(context, jobId, kind, title, progress, allowCancel, space))
        }
        for (m in AiQueueStore.listManifests(context)) if (m.status == "running") {
            update(m.jobId, m.space, "ai", m.title, text.ai(m, AiQueueStore.countDone(m), AiQueueStore.activity(m)), true)
        }
        for (spec in TransferStore.list(context)) if (spec.status == "running") {
            update(spec.jobId, spec.space, "transfer", spec.title, text.transfer(spec, spec.doneBytes), spec.direction != "upload")
        }
    }

    @PluginMethod
    fun checkPermission(call: PluginCall) {
        call.resolve(JSObject().put("granted", NotifyManager.hasPermission(context)))
    }

    @PluginMethod
    fun requestPermission(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || NotifyManager.hasPermission(context)) {
            call.resolve(JSObject().put("granted", true))
            return
        }
        requestPermissionForAlias("notifications", call, "onNotificationPermissionResult")
    }

    @PermissionCallback
    private fun onNotificationPermissionResult(call: PluginCall) {
        val granted = getPermissionState("notifications") == PermissionState.GRANTED || NotifyManager.hasPermission(context)
        call.resolve(JSObject().put("granted", granted))
    }

    @PluginMethod
    fun showResult(call: PluginCall) {
        val tag = call.getString("tag", "general") ?: "general"
        val title = call.getString("title", "YuiBook") ?: "YuiBook"
        val body = call.getString("body", "") ?: ""
        NotifyManager.showResult(context, tag, title, body)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun cancel(call: PluginCall) {
        val tag = call.getString("tag").orEmpty()
        if (tag.isNotEmpty()) NotifyManager.cancel(context, tag)
        call.resolve(JSObject().put("ok", true))
    }
}
