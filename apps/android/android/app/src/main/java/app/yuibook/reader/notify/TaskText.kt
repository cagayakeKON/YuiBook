package app.yuibook.reader.notify

import android.content.Context
import app.yuibook.reader.requests.AiActivity
import app.yuibook.reader.requests.AiBatchManifest
import app.yuibook.reader.transfer.TransferJobSpec
import org.json.JSONObject
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.math.RoundingMode
import java.util.Date
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

data class TaskProgress(val stage: String, val detail: String, val percent: Int?)

/** 与网页相同，按当前步骤计量。没有可显示的百分比时使用不定进度条。 */
class TaskText(private val strings: JSONObject, private val locale: Locale) {
    companion object {
        private val cache = ConcurrentHashMap<String, TaskText>()

        fun of(context: Context): TaskText {
            val fallback = if (Locale.getDefault().language == "zh") "zh-Hans" else "en"
            val language = context.getSharedPreferences("notifications", Context.MODE_PRIVATE)
                .getString("language", fallback) ?: fallback
            return cache.getOrPut(language) {
                val json = context.assets.open("$language/jobs.json").bufferedReader().use { it.readText() }
                TaskText(JSONObject(json), Locale.forLanguageTag(language))
            }
        }
    }

    fun text(key: String, vararg args: Pair<String, Any>): String {
        val template = if ("." in key) strings.getJSONObject(key.substringBefore('.')).getString(key.substringAfter('.')) else strings.getString(key)
        return args.fold(template) { line, (k, v) ->
            line.replace("{{$k}}", v.toString())
        }
    }

    private fun measure(stage: String, unit: String, done: Long, total: Long, extra: String = "", verifying: Boolean = false): TaskProgress {
        val percent = if (!verifying && total > 0) ((done * 100) / total).toInt().takeIf { it in 1..99 } else null
        val format = NumberFormat.getInstance(locale).apply {
            maximumFractionDigits = 1
            roundingMode = RoundingMode.HALF_UP
        }
        fun count(n: Long) = if (unit == "bytes") format.format(n / 1e6) else format.format(n)
        val amount = if (total > 0) text("amount.$unit", "done" to count(done), "total" to count(total)) else ""
        val pct = percent?.let { NumberFormat.getPercentInstance(locale).format(it / 100.0) }.orEmpty()
        return TaskProgress(stage, listOf(amount, pct, extra).filter { it.isNotEmpty() }.joinToString(" · "), percent)
    }

    fun transfer(spec: TransferJobSpec, bytes: Long): TaskProgress {
        val done = bytes.coerceAtLeast(spec.doneBytes)
        val key = if (spec.totalBytes > 0 && done >= spec.totalBytes) "verify" else spec.direction
        val total = maxOf(spec.bookBytes, spec.progressBase + spec.totalBytes)
        return measure(text("stage.$key"), "bytes", spec.progressBase + done, total, verifying = key == "verify")
    }

    fun ai(manifest: AiBatchManifest, done: Int, activity: AiActivity): TaskProgress {
        val (sending, waiting, retryAt) = activity
        val retry = if (retryAt > 0) text("retryTime", "time" to SimpleDateFormat("HH:mm:ss", locale).format(Date(retryAt))) else ""
        val stage = when {
            done == manifest.items.size -> text("stage.receive")
            retryAt > 0 && sending + waiting == 0 -> retry
            manifest.kind == "speech" -> text("stage.speech")
            manifest.kind != "align" -> text("stage.explain")
            sending > 0 && waiting > 0 -> text("parallel", "sending" to sending, "waiting" to waiting)
            sending > 0 -> text("sending", "sending" to sending, "waiting" to waiting)
            waiting > 0 -> text("awaiting", "waiting" to waiting)
            else -> text("stage.recognize")
        }
        val unit = when (manifest.kind) {
            "align" -> "segments"
            "speech" -> "lines"
            else -> "batches"
        }
        val base = manifest.progressBase.toLong()
        return measure(stage, unit, base + done, base + manifest.items.size, if (stage == retry) "" else retry)
    }

}
