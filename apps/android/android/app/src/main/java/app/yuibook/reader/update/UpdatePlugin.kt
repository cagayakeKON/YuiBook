package app.yuibook.reader.update

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Build
import android.os.storage.StorageManager
import android.provider.Settings
import androidx.core.content.pm.PackageInfoCompat
import app.yuibook.reader.requests.AiQueueWorker
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.lang.ref.WeakReference
import java.util.concurrent.Executors

private const val SIX_HOURS = 6 * 60 * 60 * 1000L
private val serial = Executors.newSingleThreadExecutor()
private var foreground = WeakReference<Activity>(null)
private var confirmation: Intent? = null

private fun Context.finishInstall(stage: String) {
    updatePrefs().edit().remove("session").putString("stage", stage).commit()
    AiQueueWorker.updating = false
    confirmation = null
}

private fun showConfirmation() {
    val activity = foreground.get() ?: return
    val intent = confirmation ?: return
    confirmation = null
    try {
        activity.startActivity(intent)
    } catch (_: Exception) {
        activity.finishInstall("failed")
    }
}

class InstallResult : BroadcastReceiver() {
    @Suppress("DEPRECATION")
    override fun onReceive(context: Context, intent: Intent) {
        val id = context.updatePrefs().getInt("session", -1)
        if (id < 0 || intent.action != "${context.packageName}.update.$id") return
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                confirmation = intent.getParcelableExtra(Intent.EXTRA_INTENT)
                if (confirmation == null) context.finishInstall("failed") else showConfirmation()
            }
            PackageInstaller.STATUS_SUCCESS -> {
                // 只有新进程读取到目标版本号才算成功。
                context.updatePrefs().edit().putLong("submitted", System.currentTimeMillis()).apply()
            }
            PackageInstaller.STATUS_FAILURE_ABORTED -> context.finishInstall("cancelled")
            PackageInstaller.STATUS_FAILURE_STORAGE -> context.finishInstall("storage")
            else -> context.finishInstall("failed")
        }
    }
}

@CapacitorPlugin(name = "YuiBookUpdate")
class UpdatePlugin : Plugin() {
    private val prefs get() = context.updatePrefs()
    private val installer get() = context.packageManager.packageInstaller
    private val currentCode get() = PackageInfoCompat.getLongVersionCode(context.installed())
    @Volatile private var prepared: String? = null

    override fun handleOnResume() {
        foreground = WeakReference(activity)
        showConfirmation()
    }

    override fun handleOnPause() {
        foreground.clear()
    }

    private fun snapshot(error: String? = null): JSObject {
        val info = context.installed()
        val code = PackageInfoCompat.getLongVersionCode(info)
        val result = JSObject().apply { put("current", info.versionName) }
        val version = context.candidate()
        var stage = prefs.getString("stage", "idle")
        if (version != null) {
            val id = prefs.getInt("session", -1)
            if (id >= 0 && code >= version.code) {
                context.finishInstall(if (code == version.code && info.versionName == version.name) "success" else "current")
                context.packageFile(false).delete()
                stage = prefs.getString("stage", "current")
            } else if (id >= 0 && installer.getSessionInfo(id) == null &&
                System.currentTimeMillis() - prefs.getLong("submitted", 0L) > 15000) {
                context.finishInstall("cancelled")
                stage = "cancelled"
            }
            result.put("latest", version.name)
            if (version.code > code) {
                result.put("target", version.target)
                result.put("notes", version.notes)
                result.put("total", version.size)
                result.put("bytes", context.packageFile(true).length())
                if (stage == "downloading" || stage == "wifi") {
                    val cm = context.getSystemService(ConnectivityManager::class.java)
                    stage = if (cm.activeNetwork == null) "offline" else if (context.eligible(cm.activeNetwork, version)) "downloading" else "wifi"
                }
            } else if (stage != "success") stage = "current"
        } else if (context.packageName != APP_ID) stage = "unsupported"
        result.put("stage", error ?: stage)
        return result
    }

    private fun run(call: PluginCall, task: () -> JSObject) {
        serial.execute {
            try {
                call.resolve(task())
            } catch (e: Exception) {
                val stage = when {
                    prefs.getLong("retry", 0) > System.currentTimeMillis() -> "limited"
                    context.getSystemService(ConnectivityManager::class.java).activeNetwork == null -> "offline"
                    e is IllegalArgumentException -> "invalid"
                    else -> "failed"
                }
                val state = runCatching { snapshot(stage) }.getOrElse {
                    JSObject().apply { put("stage", "failed"); put("current", "") }
                }
                call.resolve(state)
            }
        }
    }

    @PluginMethod fun status(call: PluginCall) = run(call) { snapshot() }

    @PluginMethod fun check(call: PluginCall) = run(call) {
        val prior = snapshot()
        if (context.packageName != APP_ID || prior.getString("stage") in listOf("installing", "success")) {
            if (prior.getString("stage") == "success") context.mark("current")
            return@run prior
        }
        val manual = call.getBoolean("manual", false) == true
        val now = System.currentTimeMillis()
        val age = now - prefs.getLong("checked", 0)
        if (!manual && age in 0 until SIX_HOURS) return@run prior
        val json = context.latest()
        val release = Release.parse(json)
        val previous = context.candidate()
        val same = release.target == previous?.target
        if (!same) {
            synchronized(downloadLock) {
                context.packageFile(true).delete()
                context.packageFile(false).delete()
                prefs.edit().remove("data").remove("tag").putString("stage", "idle")
                    .putString("release", json.toString()).commit()
            }
        }
        prefs.edit().putLong("checked", now).putString("release", json.toString()).commit()
        if (release.code <= currentCode) {
            context.mark("current")
            context.packageFile(false).delete()
            context.packageFile(true).delete()
        }
        else if (same && context.packageFile(false).isFile) context.mark("ready")
        else {
            context.mark("wifi")
            context.schedule(release, !same || prior.getString("stage") in listOf("failed", "storage", "invalid"))
        }
        snapshot()
    }

    private fun target(call: PluginCall): Release {
        val release = requireNotNull(context.candidate())
        require(context.packageName == APP_ID && release.code > currentCode && release.target == call.getString("target"))
        require(prefs.getInt("session", -1) < 0)
        return release
    }

    @PluginMethod fun allowData(call: PluginCall) = run(call) {
        val release = target(call)
        if (!context.packageFile(false).isFile) {
            prefs.edit().putString("data", release.target).commit()
            context.schedule(release, true)
        }
        snapshot()
    }

    @PluginMethod fun prepare(call: PluginCall) = run(call) {
        val version = target(call)
        if (!context.packageManager.canRequestPackageInstalls()) {
            activity.runOnUiThread {
                activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")))
            }
            return@run snapshot("permission")
        }
        require(Release.parse(context.latest()).target == version.target)
        val manager = context.getSystemService(StorageManager::class.java)
        val available = runCatching { manager.getAllocatableBytes(manager.getUuidForPath(context.noBackupFilesDir)) }
            .getOrElse { context.noBackupFilesDir.usableSpace }
        if (available < version.size + 8388608L) return@run snapshot("storage")
        val apk = context.packageFile(false)
        try {
            context.verify(apk, version)
        } catch (e: IllegalArgumentException) {
            apk.delete()
            context.mark("invalid")
            throw e
        }
        require(foreground.get() != null)
        prepared = version.target
        AiQueueWorker.updating = true
        snapshot("ready")
    }

    @PluginMethod fun release(call: PluginCall) {
        prepared = null
        AiQueueWorker.updating = false
        call.resolve()
    }

    @PluginMethod fun install(call: PluginCall) = run(call) {
        val version = target(call)
        require(prepared == version.target && context.packageManager.canRequestPackageInstalls() && foreground.get() != null)
        prepared = null
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(context.packageName)
            setSize(version.size)
            if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED)
        }
        val id = try {
            installer.createSession(params)
        } catch (_: java.io.IOException) {
            return@run snapshot("storage")
        }
        try {
            installer.openSession(id).use { session ->
                session.openWrite("base.apk", 0, version.size).use { out ->
                    context.packageFile(false).inputStream().use { it.copyTo(out) }
                    session.fsync(out)
                }
                val intent = Intent(context, InstallResult::class.java).setAction("${context.packageName}.update.$id")
                val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
                val sender = PendingIntent.getBroadcast(context, id, intent, flags).intentSender
                check(prefs.edit().putInt("session", id).putLong("submitted", System.currentTimeMillis())
                    .putString("stage", "installing").commit())
                session.commit(sender)
            }
            snapshot()
        } catch (e: Exception) {
            runCatching { installer.abandonSession(id) }
            if (e is java.io.IOException) {
                context.finishInstall("storage")
                return@run snapshot("storage")
            }
            context.finishInstall("failed")
            throw e
        }
    }
}
