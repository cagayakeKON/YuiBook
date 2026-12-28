package app.yuibook.reader.update

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import okhttp3.ConnectionPool
import okhttp3.Dispatcher
import okhttp3.Dns
import java.io.FileOutputStream
import java.io.IOException
import java.net.InetAddress

internal fun wifiAllowed(wifi: Boolean, unmetered: Boolean, consent: Boolean) = consent || (wifi && unmetered)
internal fun Context.eligible(network: Network?, release: Release): Boolean {
    val cm = getSystemService(ConnectivityManager::class.java)
    if (network == null || network != cm.activeNetwork) return false
    val caps = cm.getNetworkCapabilities(network)
    return wifiAllowed(caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true,
        caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) == true && !cm.isActiveNetworkMetered,
        updatePrefs().getString("data", null) == release.target)
}

private const val WORK = "yuibook.release"
internal fun Context.schedule(release: Release, replace: Boolean) {
    val prefs = updatePrefs()
    val metered = prefs.getString("data", null) == release.target
    val job = OneTimeWorkRequestBuilder<DownloadWorker>().setInputData(workDataOf("id" to release.target))
        .setConstraints(Constraints.Builder().setRequiredNetworkType(if (metered) NetworkType.CONNECTED else NetworkType.UNMETERED).build())
        .build()
    WorkManager.getInstance(this).enqueueUniqueWork(WORK, if (replace) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP, job)
}

internal fun validPartial(offset: Long, size: Long, original: String?, etag: String?, range: String?, length: Long) =
    offset in 1 until size && original?.startsWith('"') == true && original == etag &&
        range == "bytes $offset-${size - 1}/$size" && length == size - offset

internal val downloadLock = Any()
internal fun Context.mark(value: String) { updatePrefs().edit().putString("stage", value).apply() }

class DownloadWorker(context: Context, parameters: WorkerParameters) : Worker(context, parameters) {
    private val ctx = applicationContext
    private val cm = ctx.getSystemService(ConnectivityManager::class.java)
    private val prefs = ctx.updatePrefs()
    private val part = ctx.packageFile(true)
    private val httpDispatcher = Dispatcher()

    override fun onStopped() {
        httpDispatcher.cancelAll()
        super.onStopped()
    }

    override fun doWork(): Result = synchronized(downloadLock) {
        val release = ctx.candidate()
        if (release == null || release.target != inputData.getString("id") || isStopped) return Result.success()
        val network = cm.activeNetwork
        if (network == null || !ctx.eligible(network, release)) {
            ctx.mark("wifi")
            return Result.retry()
        }
        // 连接和 DNS 都固定到原网络，丢失 Wi-Fi 时绝不透明切换到蜂窝网络。
        val watcher = object : ConnectivityManager.NetworkCallback() {
            override fun onLost(lost: Network) { if (lost == network) httpDispatcher.cancelAll() }
            override fun onCapabilitiesChanged(net: Network, caps: NetworkCapabilities) {
                if (net != network || !ctx.eligible(net, release)) httpDispatcher.cancelAll()
            }
        }
        cm.registerDefaultNetworkCallback(watcher)
        try {
            if (ctx.noBackupFilesDir.usableSpace < release.size - part.length() + 8388608L) {
                ctx.mark("storage")
                return Result.failure()
            }
            ctx.mark("downloading")
            if (part.length() != release.size) download(release, network)
            if (isStopped) return Result.retry()
            ctx.mark("verifying")
            ctx.verify(part, release)
            check(part.renameTo(ctx.packageFile(false)))
            prefs.edit().putString("stage", "ready").remove("tag").commit()
            Result.success()
        } catch (_: IllegalArgumentException) {
            part.delete()
            ctx.mark("invalid")
            Result.failure()
        } catch (_: Exception) {
            if (!ctx.eligible(cm.activeNetwork, release)) ctx.mark("wifi")
            else if (runAttemptCount >= 3) {
                ctx.mark("failed")
                return Result.failure()
            }
            Result.retry()
        } finally {
            cm.unregisterNetworkCallback(watcher)
        }
    }

    private fun download(release: Release, network: Network) {
        val http = policy.newBuilder().socketFactory(network.socketFactory).dispatcher(httpDispatcher)
            .connectionPool(ConnectionPool()).dns(object : Dns {
                override fun lookup(hostname: String): List<InetAddress> = network.getAllByName(hostname).toList()
            }).build()
        fun ensureNetwork() {
            if (isStopped || !ctx.eligible(network, release)) throw IOException("network")
        }
        val original = prefs.getString("tag", null)
        val offset = if (original != null) part.length() else 0L
        ensureNetwork()
        ctx.openAsset(http, release.url, offset, original).use { response ->
            ensureNetwork()
            val etag = response.header("ETag")?.takeIf { it.startsWith('"') && it.endsWith('"') }
            val body = requireNotNull(response.body)
            val append = response.code == 206
            if (response.code == 416 || (append && !validPartial(offset, release.size, original, etag, response.header("Content-Range"), body.contentLength()))) {
                part.delete()
                prefs.edit().remove("tag").commit()
                throw IOException("restart")
            }
            if (!append && response.code != 200) throw IOException("download")
            if (!append) require(body.contentLength() == release.size)
            FileOutputStream(part, append).use { out ->
                prefs.edit().putString("tag", etag).commit()
                var received = if (append) offset else 0L
                val buf = ByteArray(131072)
                val input = body.byteStream()
                while (true) {
                    ensureNetwork()
                    val n = input.read(buf)
                    if (n < 0) break
                    received += n
                    require(received <= release.size)
                    out.write(buf, 0, n)
                }
                out.fd.sync()
                if (received != release.size) throw IOException("incomplete")
            }
        }
    }
}
