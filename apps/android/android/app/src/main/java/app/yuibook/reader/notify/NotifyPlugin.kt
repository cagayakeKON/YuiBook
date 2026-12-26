package app.yuibook.reader.notify

import android.Manifest
import android.os.Build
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

    override fun load() {
        super.load()
        NotifyManager.ensureChannels(context)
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
