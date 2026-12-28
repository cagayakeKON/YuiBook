package app.yuibook.reader.notify

import app.yuibook.reader.requests.AiActivity
import app.yuibook.reader.requests.AiBatchItem
import app.yuibook.reader.requests.AiBatchManifest
import app.yuibook.reader.transfer.TransferJobSpec
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.Locale

class TaskTextTest {
    private fun strings(language: String) = TaskText(
        JSONObject(File("build/generated/taskLocales/$language/jobs.json").readText()),
        Locale.forLanguageTag(language),
    )
    private val items = List(89) { AiBatchItem("piece_$it", "deepgram", "listen", bodyFile = "", outputFile = "") }

    @Test
    fun savedAndNewSegmentsHaveOneDenominator() {
        val manifest = AiBatchManifest("a", "align", "b", "test", items = items, progressBase = 1)
        val restored = AiBatchManifest.fromJson(manifest.toJson())
        val zh = strings("zh-Hans")
        val event = zh.ai(restored, 1, AiActivity(sending = 2, waiting = 1))
        assertEquals("2 段发往 Deepgram，1 段等识别结果", event.stage)
        assertEquals("已识别 2 / 90 段 · 2%", event.detail)
        assertEquals(2, event.percent)
        assertTrue(zh.ai(restored, 2, AiActivity(retryAt = 10000)).stage.contains("重试"))
        assertTrue(strings("en").ai(restored, 2, AiActivity(waiting = 1)).detail.contains("Segments transcribed 3 / 90"))
        val old = AiBatchManifest.fromJson(manifest.toJson().apply { remove("progressBase") })
        assertNull(zh.ai(old, 0, AiActivity(sending = 3)).percent)
        assertNull(zh.ai(restored, items.size, AiActivity()).percent)
        assertTrue(zh.ai(old.copy(kind = "explain"), 2, AiActivity()).detail.contains("批解释"))
        assertTrue(zh.ai(old.copy(kind = "speech"), 2, AiActivity()).detail.contains("句"))
    }

    @Test
    fun wholeBookBytesAndResume() {
        val spec = TransferJobSpec("x", "upload", "b", "test", "", "", "", "", 400000000, emptyList(),
            progressBase = 9000000, bookBytes = 435000000, doneBytes = 184000000)
        val restored = TransferJobSpec.fromJson(spec.toJson())
        val event = strings("zh-Hans").transfer(restored, 4000000)
        assertEquals("正在上传云端备份", event.stage)
        assertEquals("193 / 435 MB · 44%", event.detail)
        assertEquals(44, event.percent)
        assertNull(strings("en").transfer(restored, spec.totalBytes).percent)
    }
}
