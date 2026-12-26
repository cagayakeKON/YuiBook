package app.yuibook.reader.audio

import android.content.Context
import android.media.MediaMetadataRetriever
import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.transformer.Composition
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import java.io.File
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

data class SegmentTiming(
    val startMs: Long,
    val endMs: Long,
)

data class TranscodeOutcome(
    val outputPath: String,
    val sizeBytes: Long,
    val durationMs: Long,
    val segments: List<SegmentTiming>,
)

/**
 * 基于 Media3 Transformer 的原生音频处理：
 * 1. 将多段 AI 朗读 WAV/PCM 拼接并压缩为 M4A（AAC-LC）
 * 2. 将变码率 (VBR) MP3 转为带精确 seek 表的 M4A，解决按句跳转不准的问题
 */
@OptIn(UnstableApi::class)
object AudioTranscoder {

    private fun probeDurationMs(file: File): Long {
        val retriever = MediaMetadataRetriever()
        return try {
            retriever.setDataSource(file.absolutePath)
            retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
        } catch (_: Exception) {
            0L
        } finally {
            try {
                retriever.release()
            } catch (_: Exception) {}
        }
    }

    suspend fun concatAndCompress(
        context: Context,
        inputs: List<File>,
        outputFile: File,
    ): TranscodeOutcome {
        require(inputs.isNotEmpty()) { "At least one input audio file is required" }
        outputFile.parentFile?.mkdirs()
        if (outputFile.exists()) outputFile.delete()

        val timings = mutableListOf<SegmentTiming>()
        var cursor = 0L
        val editedItems = inputs.map { file ->
            val dur = probeDurationMs(file)
            timings.add(SegmentTiming(cursor, cursor + dur))
            cursor += dur
            EditedMediaItem.Builder(MediaItem.fromUri(Uri.fromFile(file)))
                .setRemoveVideo(true)
                .build()
        }

        val sequence = EditedMediaItemSequence.Builder(editedItems).build()
        val composition = Composition.Builder(sequence).build()

        val exportResult = runTransformer(context, outputFile) { transformer ->
            transformer.start(composition, outputFile.absolutePath)
        }

        return TranscodeOutcome(
            outputPath = outputFile.absolutePath,
            sizeBytes = outputFile.length(),
            durationMs = if (exportResult.durationMs > 0) exportResult.durationMs else cursor,
            segments = timings,
        )
    }

    suspend fun remuxVbrMp3(
        context: Context,
        inputFile: File,
        outputFile: File,
    ): TranscodeOutcome {
        require(inputFile.exists()) { "Input file does not exist: ${inputFile.absolutePath}" }
        outputFile.parentFile?.mkdirs()
        if (outputFile.exists()) outputFile.delete()

        val edited = EditedMediaItem.Builder(MediaItem.fromUri(Uri.fromFile(inputFile)))
            .setRemoveVideo(true)
            .build()

        val exportResult = runTransformer(context, outputFile) { transformer ->
            transformer.start(edited, outputFile.absolutePath)
        }

        val dur = if (exportResult.durationMs > 0) exportResult.durationMs else probeDurationMs(outputFile)
        return TranscodeOutcome(
            outputPath = outputFile.absolutePath,
            sizeBytes = outputFile.length(),
            durationMs = dur,
            segments = listOf(SegmentTiming(0L, dur)),
        )
    }

    private suspend fun runTransformer(
        context: Context,
        outputFile: File,
        startBlock: (Transformer) -> Unit,
    ): ExportResult = withContext(Dispatchers.Main) {
        suspendCancellableCoroutine { cont ->
            val transformer = Transformer.Builder(context.applicationContext)
                .setAudioMimeType(MimeTypes.AUDIO_AAC)
                .addListener(object : Transformer.Listener {
                    override fun onCompleted(composition: Composition, exportResult: ExportResult) {
                        if (cont.isActive) cont.resume(exportResult)
                    }

                    override fun onError(
                        composition: Composition,
                        exportResult: ExportResult,
                        exportException: ExportException,
                    ) {
                        outputFile.delete()
                        if (cont.isActive) cont.resumeWithException(exportException)
                    }
                })
                .build()

            cont.invokeOnCancellation {
                transformer.cancel()
                outputFile.delete()
            }

            try {
                startBlock(transformer)
            } catch (e: Exception) {
                outputFile.delete()
                if (cont.isActive) cont.resumeWithException(e)
            }
        }
    }
}
