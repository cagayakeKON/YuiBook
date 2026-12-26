package app.yuibook.reader.player

data class BookQueueItem(
    val id: String,
    val title: String,
    val author: String,
    val cover: String,
    val files: List<String>,
)

data class SentenceCue(
    val id: String,
    val book: Int,
    val file: Int,
    val startMs: Long,
    val endMs: Long,
)

enum class RepeatMode {
    OFF,
    SENTENCE,
}

sealed class TimelineAction {
    data object Continue : TimelineAction()
    data class Seek(val sentenceIndex: Int, val fileIndex: Int, val positionMs: Long, val pauseAfterSeek: Boolean = false) : TimelineAction()
    data class WaitGap(val nextSentenceIndex: Int, val delayMs: Long) : TimelineAction()
    data object PauseAtEnd : TimelineAction()
}

/**
 * 独立于 Android Framework 的整书句子时间表状态机，供 Media3 后台服务与 JVM 单测共用。
 */
class SentenceTimeline(
    val books: List<BookQueueItem>,
    val sentences: List<SentenceCue>,
) {
    var currentIndex: Int = 0
        private set
    var repeatMode: RepeatMode = RepeatMode.OFF
    var gapEnabled: Boolean = false
    var playOnlyIndex: Int? = null
    var speed: Float = 1.0f

    companion object {
        const val END_MARGIN_MS = 40L
        const val FLOWING_GAP_MS = 300L
        const val MIN_GAP_MS = 800L
        const val MAX_GAP_MS = 6000L
    }

    fun isEmpty(): Boolean = sentences.isEmpty()

    fun current(): SentenceCue? = sentences.getOrNull(currentIndex)

    fun currentBook(): BookQueueItem? = current()?.let { books.getOrNull(it.book) } ?: books.firstOrNull()

    fun jumpTo(index: Int): SentenceCue? {
        if (sentences.isEmpty()) return null
        currentIndex = index.coerceIn(0, sentences.lastIndex)
        return sentences[currentIndex]
    }

    fun nextIndex(): Int? {
        if (sentences.isEmpty()) return null
        return if (currentIndex + 1 < sentences.size) currentIndex + 1 else null
    }

    fun prevIndex(): Int? {
        if (sentences.isEmpty()) return null
        return if (currentIndex - 1 >= 0) currentIndex - 1 else null
    }

    fun gapDurationMs(cue: SentenceCue): Long {
        val raw = ((cue.endMs - cue.startMs).coerceAtLeast(MIN_GAP_MS) / speed.coerceAtLeast(0.5f)).toLong()
        return raw.coerceIn(MIN_GAP_MS, MAX_GAP_MS)
    }

    /**
     * 根据当前 ExoPlayer 的文件序号与毫秒位置，计算下一步状态机动作。
     */
    fun onPosition(fileIndex: Int, positionMs: Long): TimelineAction {
        val cue = current() ?: return TimelineAction.Continue
        // 播放器已自动跨文件换章或被拖动到其他文件时，立即按新文件位置重定位当前句
        if (cue.file != fileIndex) {
            findSentenceAt(fileIndex, positionMs)
            return TimelineAction.Continue
        }
        if (positionMs + END_MARGIN_MS < cue.endMs) return TimelineAction.Continue

        // 1. 只听这一句：到达句尾直接暂停
        if (playOnlyIndex == currentIndex) {
            playOnlyIndex = null
            return TimelineAction.PauseAtEnd
        }

        // 2. 单句重复：回到本句开头继续播
        if (repeatMode == RepeatMode.SENTENCE) {
            return TimelineAction.Seek(currentIndex, cue.file, cue.startMs)
        }

        val nextIdx = nextIndex() ?: return TimelineAction.PauseAtEnd
        val nextCue = sentences[nextIdx]

        // 3. 跟读模式：每句播完留出跟读停顿
        if (gapEnabled) {
            return TimelineAction.WaitGap(nextIdx, gapDurationMs(cue))
        }

        // 4. 同一文件紧挨着下一句：无缝续播，只更新索引
        currentIndex = nextIdx
        val continuous = nextCue.file == cue.file &&
            nextCue.startMs >= cue.endMs - END_MARGIN_MS &&
            nextCue.startMs - cue.endMs <= FLOWING_GAP_MS
        return if (continuous) {
            TimelineAction.Continue
        } else {
            TimelineAction.Seek(nextIdx, nextCue.file, nextCue.startMs)
        }
    }

    /** 根据文件与位置反向查找最匹配的句子（供外部拖动进度条时对齐） */
    fun findSentenceAt(fileIndex: Int, positionMs: Long): Int? {
        val found = sentences.indexOfFirst { it.file == fileIndex && positionMs >= it.startMs && positionMs < it.endMs }
        if (found >= 0) {
            currentIndex = found
            return found
        }
        val nearest = sentences.indexOfLast { it.file == fileIndex && it.startMs <= positionMs }
        if (nearest >= 0) {
            currentIndex = nearest
            return nearest
        }
        return null
    }
}
