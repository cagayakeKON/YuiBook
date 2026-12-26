package app.yuibook.reader.audio

import android.util.Base64
import app.yuibook.reader.SpaceScope
import app.yuibook.reader.requests.AiQueueStore
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.io.File
import java.io.RandomAccessFile
import java.util.UUID

/**
 * 原生 Media3 Transformer 音频拼接与压缩插件：
 * 所有输入与输出路径严格校验在本空间沙箱目录（或同空间 AI 批次输出目录）内，拒绝任意路径读取。
 */
@CapacitorPlugin(name = "YuiBookAudio")
class AudioPlugin : Plugin() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun handleOnDestroy() {
        scope.cancel()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun concatAndCompress(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val aiJobId = call.getString("aiJobId")?.trim().orEmpty()
        val itemIdsArr = call.getArray("itemIds")
        val pathsArr = call.getArray("inputPaths")
        val base64Arr = call.getArray("inputBase64")
        val outputName = call.getString("outputName", "chapter-${UUID.randomUUID()}.m4a") ?: "chapter.m4a"
        val safeName = SpaceScope.safeId(outputName)
        val returnBase64 = call.getBoolean("returnBase64", false) ?: false

        scope.launch {
            val tempFiles = mutableListOf<File>()
            try {
                val inputs = mutableListOf<File>()
                if (aiJobId.isNotEmpty() && itemIdsArr != null) {
                    val manifest = AiQueueStore.loadManifest(context, space, aiJobId)
                    if (manifest == null) {
                        call.reject("AI batch not found in space")
                        return@launch
                    }
                    val jobRoot = AiQueueStore.jobDir(context, space, aiJobId)
                    val byId = manifest.items.associateBy { it.itemId }
                    for (i in 0 until itemIdsArr.length()) {
                        val itemId = itemIdsArr.optString(i, "")
                        val item = byId[itemId] ?: continue
                        val f = SpaceScope.requireInsideDir(jobRoot, File(item.outputFile))
                        if (f.exists() && f.length() > 0L) inputs.add(f)
                    }
                }
                if (pathsArr != null) {
                    for (i in 0 until pathsArr.length()) {
                        val p = pathsArr.optString(i, "")
                        if (p.isEmpty()) continue
                        val f = SpaceScope.requireInsideSpace(context, space, File(p))
                        inputs.add(f)
                    }
                }
                if (base64Arr != null) {
                    val tmpDir = File(context.cacheDir, "audio_tmp_${SpaceScope.spaceSegment(space)}").apply { mkdirs() }
                    for (i in 0 until base64Arr.length()) {
                        val b64 = base64Arr.optString(i, "")
                        if (b64.isEmpty()) continue
                        val f = File(tmpDir, "seg-${UUID.randomUUID()}.wav")
                        f.writeBytes(Base64.decode(b64, Base64.DEFAULT))
                        tempFiles.add(f)
                        inputs.add(f)
                    }
                }
                if (inputs.isEmpty()) {
                    call.reject("aiJobId+itemIds, inputPaths or inputBase64 is required")
                    return@launch
                }

                val outFile = SpaceScope.resolveInSpace(context, space, "audio", safeName)
                val outcome = AudioTranscoder.concatAndCompress(context, inputs, outFile)

                val segments = JSArray()
                for (seg in outcome.segments) {
                    segments.put(JSObject().put("startMs", seg.startMs).put("endMs", seg.endMs))
                }
                val ret = JSObject()
                    .put("outputPath", outcome.outputPath)
                    .put("uri", "file://${outFile.absolutePath}")
                    .put("handle", safeName)
                    .put("sizeBytes", outcome.sizeBytes)
                    .put("durationMs", outcome.durationMs)
                    .put("mimeType", "audio/mp4")
                    .put("segments", segments)
                if (returnBase64 && outFile.length() <= 16 * 1024 * 1024) {
                    ret.put("base64", Base64.encodeToString(outFile.readBytes(), Base64.NO_WRAP))
                }
                call.resolve(ret)
            } catch (e: Exception) {
                call.reject("Audio transcode failed: ${e.message}", e)
            } finally {
                for (f in tempFiles) f.delete()
            }
        }
    }

    @PluginMethod
    fun remuxVbrMp3(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val inputPath = call.getString("inputPath").orEmpty()
        val inputBase64 = call.getString("inputBase64").orEmpty()
        val outputName = call.getString("outputName", "audio-${UUID.randomUUID()}.m4a") ?: "audio.m4a"
        val safeName = SpaceScope.safeId(outputName)
        if (inputPath.isEmpty() && inputBase64.isEmpty()) {
            call.reject("inputPath or inputBase64 is required")
            return
        }

        scope.launch {
            var tempInput: File? = null
            try {
                val srcFile = if (inputPath.isNotEmpty()) {
                    SpaceScope.requireInsideSpace(context, space, File(inputPath))
                } else {
                    val tmpDir = File(context.cacheDir, "audio_tmp_${SpaceScope.spaceSegment(space)}").apply { mkdirs() }
                    File(tmpDir, "vbr-${UUID.randomUUID()}.mp3").also {
                        it.writeBytes(Base64.decode(inputBase64, Base64.DEFAULT))
                        tempInput = it
                    }
                }
                val outFile = SpaceScope.resolveInSpace(context, space, "audio", safeName)
                val outcome = AudioTranscoder.remuxVbrMp3(context, srcFile, outFile)
                call.resolve(
                    JSObject()
                        .put("outputPath", outcome.outputPath)
                        .put("uri", "file://${outFile.absolutePath}")
                        .put("handle", safeName)
                        .put("sizeBytes", outcome.sizeBytes)
                        .put("durationMs", outcome.durationMs)
                        .put("mimeType", "audio/mp4"),
                )
            } catch (e: Exception) {
                call.reject("VBR MP3 remux failed: ${e.message}", e)
            } finally {
                tempInput?.delete()
            }
        }
    }

    @PluginMethod
    fun readAudioFileChunk(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val handle = call.getString("handle")?.trim().orEmpty()
        val offset = call.data.optLong("offset", 0L).coerceAtLeast(0L)
        val length = (call.getInt("length", 512 * 1024) ?: (512 * 1024)).coerceIn(1, 2 * 1024 * 1024)
        if (handle.isEmpty()) {
            call.reject("handle is required")
            return
        }
        try {
            val file = SpaceScope.resolveInSpace(context, space, "audio", handle)
            if (!file.exists()) {
                call.resolve(JSObject().put("exists", false))
                return
            }
            val totalSize = file.length()
            if (offset >= totalSize) {
                call.resolve(JSObject().put("exists", true).put("totalBytes", totalSize).put("eof", true).put("base64", ""))
                return
            }
            val toRead = minOf(length.toLong(), totalSize - offset).toInt()
            val buf = ByteArray(toRead)
            RandomAccessFile(file, "r").use { raf ->
                raf.seek(offset)
                raf.readFully(buf)
            }
            call.resolve(
                JSObject()
                    .put("exists", true)
                    .put("totalBytes", totalSize)
                    .put("offset", offset)
                    .put("readBytes", toRead)
                    .put("eof", offset + toRead >= totalSize)
                    .put("base64", Base64.encodeToString(buf, Base64.NO_WRAP)),
            )
        } catch (e: Exception) {
            call.reject("Failed to read audio chunk", e)
        }
    }
}
