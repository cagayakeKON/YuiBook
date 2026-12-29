package app.yuibook.reader.player

import android.content.ComponentName
import android.net.Uri
import android.os.Looper
import android.util.Base64
import androidx.core.content.ContextCompat
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import app.yuibook.reader.SpaceScope
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.common.util.concurrent.ListenableFuture
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

private data class AudioStageSession(
    val space: String,
    val bookId: String,
    val fileKey: String,
    val tempFile: File,
    val targetFile: File,
    val expectedSize: Long,
    val progressive: ProgressiveAudio? = null,
    var writtenBytes: Long = 0L,
)

@CapacitorPlugin(name = "YuiBookPlayer")
class PlayerPlugin : Plugin() {

    private var controllerFuture: ListenableFuture<MediaController>? = null
    private val stageSessions = ConcurrentHashMap<String, AudioStageSession>()
    private val listener: (NativePlayerState) -> Unit = { state ->
        notifyListeners("playerState", state.toJsObject())
    }

    override fun load() {
        super.load()
        YuiBookPlaybackService.addStateListener(listener)
    }

    override fun handleOnDestroy() {
        YuiBookPlaybackService.removeStateListener(listener)
        for (sess in stageSessions.values) {
            try {
                sess.progressive?.abort() ?: sess.tempFile.delete()
            } catch (_: Exception) {}
        }
        stageSessions.clear()
        controllerFuture?.let { MediaController.releaseFuture(it) }
        controllerFuture = null
        super.handleOnDestroy()
    }

    private fun ensureServiceConnected(onReady: (YuiBookPlaybackService) -> Unit, onError: (String) -> Unit) {
        val existing = YuiBookPlaybackService.activeInstance
        if (existing != null) {
            onReady(existing)
            return
        }
        val token = SessionToken(context, ComponentName(context, YuiBookPlaybackService::class.java))
        // 插件方法跑在 Capacitor 自己的线程上，界面销毁跑在主线程。控制器只认创建时指定的线程，不写明就会在销毁时崩溃
        val future = MediaController.Builder(context, token).setApplicationLooper(Looper.getMainLooper()).buildAsync()
        controllerFuture = future
        future.addListener(
            {
                try {
                    future.get()
                    val svc = YuiBookPlaybackService.activeInstance
                    if (svc != null) onReady(svc)
                    else onError("Playback service unavailable")
                } catch (e: Exception) {
                    onError(e.message ?: "Failed to connect playback service")
                }
            },
            ContextCompat.getMainExecutor(context),
        )
    }

    private fun normalizeMediaUri(raw: String, space: String): String {
        val trimmed = raw.trim()
        if (trimmed.startsWith("/samples/")) {
            return "asset:///public$trimmed"
        }
        if (trimmed.startsWith("https://localhost/samples/")) {
            return "asset:///public${trimmed.removePrefix("https://localhost")}"
        }
        if (trimmed.startsWith("file://")) {
            val path = Uri.parse(trimmed).path ?: throw IllegalArgumentException("Invalid file URI")
            val checked = SpaceScope.requireInsideSpace(context, space, File(path))
            return "file://${checked.absolutePath}"
        }
        return trimmed
    }

    @PluginMethod
    fun load(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val booksArr = call.getArray("books")
        val sentencesArr = call.getArray("sentences")
        val startAt = call.getObject("startAt")
        if (booksArr == null || sentencesArr == null) {
            call.reject("books and sentences are required")
            return
        }

        val books = mutableListOf<BookQueueItem>()
        try {
            for (i in 0 until booksArr.length()) {
                val obj = booksArr.optJSONObject(i) ?: continue
                val filesArr = obj.optJSONArray("files")
                val files = mutableListOf<String>()
                if (filesArr != null) {
                    for (j in 0 until filesArr.length()) {
                        val f = filesArr.optString(j, "")
                        if (f.isNotEmpty() && !f.startsWith("blob:")) {
                            files.add(normalizeMediaUri(f, space))
                        }
                    }
                }
                books.add(
                    BookQueueItem(
                        id = obj.optString("id", ""),
                        title = obj.optString("title", "YuiBook"),
                        author = obj.optString("author", ""),
                        cover = obj.optString("cover", ""),
                        files = files,
                    ),
                )
            }
        } catch (e: Exception) {
            call.reject("Rejected media URI: ${e.message}", e)
            return
        }

        val sentences = mutableListOf<SentenceCue>()
        for (i in 0 until sentencesArr.length()) {
            val obj = sentencesArr.optJSONObject(i) ?: continue
            sentences.add(
                SentenceCue(
                    id = obj.optString("id", ""),
                    book = obj.optInt("book", 0),
                    file = obj.optInt("file", 0),
                    startMs = (obj.optDouble("start", 0.0) * 1000.0).toLong(),
                    endMs = (obj.optDouble("end", 0.0) * 1000.0).toLong(),
                ),
            )
        }

        val startSentence = startAt?.optInt("sentence", 0) ?: 0
        val offsetMs = ((startAt?.optDouble("offset", 0.0) ?: 0.0) * 1000.0).toLong()
        val timeline = SentenceTimeline(books, sentences)

        ensureServiceConnected(
            onReady = { svc ->
                svc.loadQueue(timeline, startSentence, offsetMs, space) { sid ->
                    call.resolve(JSObject().put("ok", true).put("playbackSessionId", sid))
                }
            },
            onError = { msg -> call.reject(msg) },
        )
    }

    @PluginMethod
    fun hasLocalAudio(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val bookId = call.getString("bookId")?.trim().orEmpty()
        val fileKey = call.getString("fileKey")?.trim().orEmpty()
        val expectedSize = call.data.optLong("expectedSize", 0L)
        if (bookId.isEmpty() || fileKey.isEmpty()) {
            call.resolve(JSObject().put("exists", false))
            return
        }
        try {
            val target = SpaceScope.resolveInSpace(context, space, "audio/${SpaceScope.safeId(bookId)}", fileKey)
            val ok = target.exists() && target.length() > 0L && (expectedSize <= 0L || target.length() == expectedSize)
            call.resolve(
                JSObject()
                    .put("exists", ok)
                    .put("uri", if (ok) "file://${target.absolutePath}" else "")
                    .put("sizeBytes", if (ok) target.length() else 0L),
            )
        } catch (_: Exception) {
            call.resolve(JSObject().put("exists", false))
        }
    }

    @PluginMethod
    fun beginStageAudio(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val bookId = call.getString("bookId")?.trim().orEmpty()
        val fileKey = call.getString("fileKey")?.trim().orEmpty()
        val expectedSize = call.data.optLong("expectedSize", 0L)
        if (bookId.isEmpty() || fileKey.isEmpty()) {
            call.reject("bookId and fileKey are required")
            return
        }
        try {
            val sessionId = UUID.randomUUID().toString()
            val target = SpaceScope.resolveInSpace(context, space, "audio/${SpaceScope.safeId(bookId)}", fileKey)
            val temp = SpaceScope.resolveInSpace(context, space, "audio_tmp/${SpaceScope.safeId(bookId)}", "${SpaceScope.safeId(fileKey)}_${SpaceScope.safeId(sessionId)}.part")
            if (temp.exists()) temp.delete()
            temp.createNewFile()
            val chunkSize = call.data.optInt("progressiveChunkSize", 0)
            val progressive = if (chunkSize > 0) {
                try {
                    ProgressiveAudio(temp, target, expectedSize, chunkSize)
                } catch (e: Exception) {
                    temp.delete()
                    throw e
                }
            } else null
            stageSessions[sessionId] = AudioStageSession(space, bookId, fileKey, temp, target, expectedSize, progressive)
            val result = JSObject().put("sessionId", sessionId)
            if (progressive != null) result.put("uri", "file://${target.absolutePath}")
            call.resolve(result)
        } catch (e: Exception) {
            call.reject("Failed to begin audio staging", e)
        }
    }

    @PluginMethod
    fun writeStageAudioChunk(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val sessionId = call.getString("sessionId")?.trim().orEmpty()
        val base64 = call.getString("base64").orEmpty()
        val sess = stageSessions[sessionId]
        if (sess == null || sess.space != space || base64.isEmpty()) {
            call.reject("Invalid audio staging session")
            return
        }
        try {
            val bytes = Base64.decode(base64, Base64.DEFAULT)
            val next = sess.progressive?.write(call.data.optLong("offset", -1L), bytes)
            if (next == null) FileOutputStream(sess.tempFile, true).use { it.write(bytes) }
            sess.writtenBytes += bytes.size
            val result = JSObject().put("ok", true).put("writtenBytes", sess.writtenBytes)
            if (next != null) result.put("nextOffset", next)
            call.resolve(result)
        } catch (e: Exception) {
            call.reject("Failed to write audio chunk", e)
        }
    }

    @PluginMethod
    fun commitStageAudio(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val sessionId = call.getString("sessionId")?.trim().orEmpty()
        val sess = stageSessions[sessionId]
        if (sess == null || sess.space != space || !stageSessions.remove(sessionId, sess)) {
            call.reject("Invalid audio staging session")
            return
        }
        try {
            check(sess.expectedSize <= 0L || sess.writtenBytes == sess.expectedSize) { "Staged audio size mismatch" }
            if (sess.progressive != null) {
                sess.progressive.commit()
            } else if (!sess.tempFile.renameTo(sess.targetFile)) {
                sess.tempFile.copyTo(sess.targetFile, overwrite = true)
                sess.tempFile.delete()
            }
            call.resolve(JSObject().put("ok", true).put("uri", "file://${sess.targetFile.absolutePath}").put("sizeBytes", sess.targetFile.length()))
        } catch (e: Exception) {
            sess.progressive?.abort() ?: sess.tempFile.delete()
            call.reject("Failed to commit staged audio", e)
        }
    }

    @PluginMethod
    fun abortStageAudio(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val sessionId = call.getString("sessionId")?.trim().orEmpty()
        val sess = stageSessions[sessionId]
        if (sess != null && sess.space == space) {
            stageSessions.remove(sessionId)
            sess.progressive?.abort() ?: sess.tempFile.delete()
        }
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun pruneAudioCache(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val bookId = call.getString("bookId")?.trim().orEmpty()
        val keepArr = call.getArray("keepKeys")
        val keep = mutableSetOf<String>()
        if (keepArr != null) {
            for (i in 0 until keepArr.length()) {
                val k = keepArr.optString(i, "")
                if (k.isNotEmpty()) keep.add(SpaceScope.safeId(k))
            }
        }
        val evicted = com.getcapacitor.JSArray()
        if (bookId.isNotEmpty()) {
            try {
                val dir = File(SpaceScope.spaceRoot(context, space), "audio/${SpaceScope.safeId(bookId)}").canonicalFile
                if (dir.exists() && dir.isDirectory) {
                    dir.listFiles()?.forEach { f ->
                        if (f.isFile && !keep.contains(f.name)) {
                            if (f.delete()) evicted.put(f.name)
                        }
                    }
                }
            } catch (_: Exception) {}
        }
        call.resolve(JSObject().put("ok", true).put("evictedKeys", evicted))
    }

    @PluginMethod
    fun stageLocalAudio(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val bookId = call.getString("bookId")?.trim().orEmpty()
        val fileKey = call.getString("fileKey")?.trim().orEmpty()
        val base64 = call.getString("base64").orEmpty()
        if (bookId.isEmpty() || fileKey.isEmpty() || base64.isEmpty()) {
            call.reject("bookId, fileKey and base64 are required")
            return
        }
        try {
            val target = SpaceScope.resolveInSpace(context, space, "audio/${SpaceScope.safeId(bookId)}", fileKey)
            val tmp = SpaceScope.resolveInSpace(context, space, "audio_tmp/${SpaceScope.safeId(bookId)}", "${SpaceScope.safeId(fileKey)}_${UUID.randomUUID()}.part")
            tmp.writeBytes(Base64.decode(base64, Base64.DEFAULT))
            if (target.exists()) target.delete()
            if (!tmp.renameTo(target)) {
                tmp.copyTo(target, overwrite = true)
                tmp.delete()
            }
            call.resolve(JSObject().put("uri", "file://${target.absolutePath}").put("sizeBytes", target.length()))
        } catch (e: Exception) {
            call.reject("Failed to stage local audio", e)
        }
    }

    @PluginMethod
    fun play(call: PluginCall) {
        ensureServiceConnected(
            onReady = { svc ->
                svc.play()
                call.resolve(JSObject().put("ok", true))
            },
            onError = { msg -> call.reject(msg) },
        )
    }

    @PluginMethod
    fun pause(call: PluginCall) {
        YuiBookPlaybackService.activeInstance?.pause("user")
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun stopSpace(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val svc = YuiBookPlaybackService.activeInstance
        if (svc == null) {
            call.resolve(JSObject().put("ok", true))
            return
        }
        svc.stopSpace(space) {
            call.resolve(JSObject().put("ok", true))
        }
    }

    @PluginMethod
    fun seek(call: PluginCall) {
        val sentence = call.getInt("sentence", 0) ?: 0
        val offsetMs = ((call.getDouble("offset", 0.0) ?: 0.0) * 1000.0).toLong()
        YuiBookPlaybackService.activeInstance?.seekToSentence(sentence, offsetMs)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun playOnly(call: PluginCall) {
        val sentence = call.getInt("sentence", 0) ?: 0
        ensureServiceConnected(
            onReady = { svc ->
                svc.playOnlySentence(sentence)
                call.resolve(JSObject().put("ok", true))
            },
            onError = { msg -> call.reject(msg) },
        )
    }

    @PluginMethod
    fun setSpeed(call: PluginCall) {
        val rate = (call.getDouble("rate", 1.0) ?: 1.0).toFloat()
        YuiBookPlaybackService.activeInstance?.setSpeed(rate)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun setRepeat(call: PluginCall) {
        val mode = if (call.getString("mode") == "sentence") RepeatMode.SENTENCE else RepeatMode.OFF
        YuiBookPlaybackService.activeInstance?.setRepeat(mode)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun setGap(call: PluginCall) {
        val on = call.getBoolean("on", false) ?: false
        YuiBookPlaybackService.activeInstance?.setGap(on)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun getState(call: PluginCall) {
        val svc = YuiBookPlaybackService.activeInstance
        if (svc == null) {
            call.resolve(JSObject().put("active", false))
            return
        }
        ContextCompat.getMainExecutor(context).execute {
            val state = svc.snapshotState()
            call.resolve(state.toJsObject().put("active", true))
        }
    }

    @PluginMethod
    fun getPendingProgress(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val raw = YuiBookPlaybackService.readPendingProgress(context, space)
        if (raw == null) {
            call.resolve(JSObject().put("has", false))
        } else {
            call.resolve(
                JSObject()
                    .put("has", true)
                    .put("space", raw.optString("space", space))
                    .put("bookId", raw.optString("bookId", ""))
                    .put("sentenceIndex", raw.optInt("sentenceIndex", 0))
                    .put("sentenceId", raw.optString("sentenceId", ""))
                    .put("positionMs", raw.optLong("positionMs", 0L))
                    .put("updatedAt", raw.optLong("updatedAt", 0L)),
            )
        }
    }

    @PluginMethod
    fun clearPendingProgress(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val expectedUpdatedAt = call.data.optLong("expectedUpdatedAt", 0L)
        val cleared = YuiBookPlaybackService.clearPendingProgress(context, space, expectedUpdatedAt)
        call.resolve(JSObject().put("ok", true).put("cleared", cleared))
    }

    private fun NativePlayerState.toJsObject(): JSObject = JSObject()
        .put("space", space)
        .put("playbackSessionId", playbackSessionId)
        .put("bookId", bookId)
        .put("sentenceIndex", sentenceIndex)
        .put("sentenceId", sentenceId)
        .put("position", positionMs / 1000.0)
        .put("playing", playing)
        .put("buffering", buffering)
        .put("waitingGap", waitingGap)
        .put("ended", ended)
        .put("error", error)
        .put("pauseReason", pauseReason)
        .put("speed", speed.toDouble())
        .put("repeat", if (repeatMode == RepeatMode.SENTENCE) "sentence" else "off")
        .put("gap", gapEnabled)
}
