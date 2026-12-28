package app.yuibook.reader.update

import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.pm.PackageInfoCompat
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

internal const val APP_ID = "app.yuibook.reader"
private const val REPO = "cagayakeKON/YuiBook"
private const val BASE = "https://github.com/$REPO/releases/download/"
private const val RELEASE = "https://api.github.com/repos/$REPO/releases/latest"

internal fun Context.updatePrefs() = getSharedPreferences("yuibook-updates", Context.MODE_PRIVATE)
internal fun Context.packageFile(part: Boolean) = File(noBackupFilesDir, if (part) "update.part.apk" else "update.apk")
internal fun Context.installed(): PackageInfo = packageManager.getPackageInfo(packageName, signatureFlag())

internal data class Release(val name: String, val code: Long, val size: Long, val digest: String, val notes: JSONObject) {
    val target get() = "$code-$digest"
    val url get() = "${BASE}v$name/YuiBook-$name.apk"
    companion object {
        fun parse(json: JSONObject): Release {
            val name = json.getString("versionName")
            val code = json.getLong("versionCode")
            val size = json.getLong("sizeBytes")
            val digest = json.getString("sha256")
            require(json.getInt("schemaVersion") == 1 && json.getString("packageName") == APP_ID)
            require(name.matches(Regex("""\d{1,9}\.\d{1,9}\.\d{1,9}""")) && json.getString("apkName") == "YuiBook-$name.apk")
            require(code in 1..2100000000L && size in 1..536870912L && digest.matches(Regex("[a-f0-9]{64}")))
            val notes = JSONObject()
            for (lang in listOf("zh-Hans", "en")) notes.put(lang, json.optJSONObject("notes")?.optString(lang)?.take(500) ?: "")
            return Release(name, code, size, digest, notes)
        }
    }
}

internal fun storedRelease(raw: String): Release? = runCatching { Release.parse(JSONObject(raw)) }.getOrNull()

internal fun Context.candidate(): Release? {
    val prefs = updatePrefs()
    val raw = prefs.getString("release", null) ?: return null
    val release = storedRelease(raw)
    if (release == null) {
        // 升级后损坏或不再兼容的清单不应影响启动，下一次检查重新获取。
        prefs.edit().remove("release").remove("session").remove("data").remove("checked")
            .remove("tag").putString("stage", "invalid").apply()
    }
    return release
}
internal fun allowedHost(url: HttpUrl): Boolean =
    url.isHttps && url.port == 443 && url.username.isEmpty() && url.password.isEmpty() &&
        url.host in setOf("github.com", "api.github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com")

internal val policy = OkHttpClient.Builder()
    .followRedirects(false).followSslRedirects(false)
    .connectTimeout(12, TimeUnit.SECONDS).readTimeout(25, TimeUnit.SECONDS)
    .build()

// 不接收 WebView 的地址、Cookie 或认证信息。每次重定向都重新构建请求。
internal fun Context.openAsset(http: OkHttpClient, start: String, offset: Long = 0, tag: String? = null): Response {
    var url = start.toHttpUrl()
    repeat(6) {
        require(allowedHost(url))
        val request = Request.Builder().url(url).header("Accept-Encoding", "identity").header("Cache-Control", "no-cache")
        if (offset > 0 && tag != null) request.header("Range", "bytes=$offset-").header("If-Range", tag)
        val response = http.newCall(request.build()).execute()
        if (response.code == 429 || response.code == 403) {
            val now = System.currentTimeMillis()
            val next = response.header("Retry-After")?.toLongOrNull()?.let { now + 1000 * it }
                ?: response.header("X-RateLimit-Reset")?.toLongOrNull()?.times(1000) ?: (now + 60000)
            updatePrefs().edit().putLong("retry", next.coerceIn(now + 1000, now + 86400000)).apply()
            response.close()
            throw IOException("rate")
        }
        if (!response.isRedirect) return response
        val path = response.header("Location")
        response.close()
        url = requireNotNull(path?.let { url.resolve(it) })
    }
    throw IOException("redirect")
}

private fun Context.readJson(url: String, limit: Long): JSONObject = openAsset(policy, url).use { response ->
    if (response.code != 200) throw IOException("release")
    val source = requireNotNull(response.body).source()
    require(!source.request(limit + 1))
    JSONObject(source.readUtf8())
}

internal fun validateAssets(release: JSONObject, doc: JSONObject): Release {
    val candidate = Release.parse(doc)
    val tag = "v${candidate.name}"
    require(!release.getBoolean("draft") && !release.getBoolean("prerelease") && release.getString("tag_name") == tag)
    val list = release.getJSONArray("assets")
    val assets = (0 until list.length()).map { list.getJSONObject(it) }
    fun asset(name: String) = assets.single { it.getString("name") == name }.also {
        require(it.getString("state") == "uploaded" && it.getString("browser_download_url") == "$BASE$tag/$name")
    }
    asset("update.json")
    val apk = asset("YuiBook-${candidate.name}.apk")
    require(apk.getLong("size") == candidate.size && apk.getString("digest") == "sha256:${candidate.digest}")
    return candidate
}

internal fun Context.latest(): JSONObject {
    if (updatePrefs().getLong("retry", 0) > System.currentTimeMillis()) throw IOException("rate")
    val release = readJson(RELEASE, 524288)
    val tag = release.getString("tag_name")
    require(tag.matches(Regex("""v\d{1,9}\.\d{1,9}\.\d{1,9}""")))
    val doc = readJson("$BASE$tag/update.json", 16384)
    validateAssets(release, doc)
    return doc
}

@Suppress("DEPRECATION")
private fun signatureFlag() = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES

@Suppress("DEPRECATION")
private fun PackageInfo.certs() = (if (Build.VERSION.SDK_INT >= 28) signingInfo?.apkContentsSigners else signatures)?.toSet().orEmpty()

internal fun Context.verify(file: File, release: Release) {
    require(file.length() == release.size)
    val hash = MessageDigest.getInstance("SHA-256")
    file.inputStream().buffered().use { input ->
        val buffer = ByteArray(65536)
        while (true) {
            val n = input.read(buffer)
            if (n < 0) break
            hash.update(buffer, 0, n)
        }
    }
    require(hash.digest().joinToString("") { "%02x".format(it) } == release.digest)
    val archive = requireNotNull(packageManager.getPackageArchiveInfo(file.absolutePath, signatureFlag()))
    val current = installed()
    require(packageName == APP_ID && archive.packageName == packageName && archive.versionName == release.name)
    require(PackageInfoCompat.getLongVersionCode(archive) == release.code && release.code > PackageInfoCompat.getLongVersionCode(current))
    require(archive.certs().isNotEmpty() && archive.certs() == current.certs())
}
