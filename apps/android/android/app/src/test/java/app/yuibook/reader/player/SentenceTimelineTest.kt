package app.yuibook.reader.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SentenceTimelineTest {

    private fun sampleTimeline(): SentenceTimeline {
        val books = listOf(
            BookQueueItem(
                id = "yume",
                title = "夢十夜",
                author = "夏目漱石",
                cover = "",
                files = listOf("file:///a.mp3", "file:///b.mp3"),
            ),
        )
        val cues = listOf(
            SentenceCue("c001-0001", book = 0, file = 0, startMs = 0, endMs = 2000),
            SentenceCue("c001-0002", book = 0, file = 0, startMs = 2100, endMs = 5000),
            SentenceCue("c002-0001", book = 0, file = 1, startMs = 500, endMs = 3000),
        )
        return SentenceTimeline(books, cues)
    }

    @Test
    fun continuousSentencesAdvanceWithoutSeeking() {
        val tl = sampleTimeline()
        assertEquals(TimelineAction.Continue, tl.onPosition(0, 1000))
        assertEquals(0, tl.currentIndex)

        // 接近第一句末尾，第二句紧挨着，无缝推进
        val action = tl.onPosition(0, 1980)
        assertEquals(TimelineAction.Continue, action)
        assertEquals(1, tl.currentIndex)
    }

    @Test
    fun crossFileSentenceTriggersSeekToNextFile() {
        val tl = sampleTimeline()
        tl.jumpTo(1)
        val action = tl.onPosition(0, 4980)
        assertEquals(TimelineAction.Seek(2, 1, 500), action)
        assertEquals(2, tl.currentIndex)
    }

    @Test
    fun repeatSentenceLoopsBackToStart() {
        val tl = sampleTimeline()
        tl.repeatMode = RepeatMode.SENTENCE
        val action = tl.onPosition(0, 1990)
        assertEquals(TimelineAction.Seek(0, 0, 0), action)
        assertEquals(0, tl.currentIndex)
    }

    @Test
    fun playOnlyPausesAtEndOfSentence() {
        val tl = sampleTimeline()
        tl.playOnlyIndex = 0
        val action = tl.onPosition(0, 1990)
        assertEquals(TimelineAction.PauseAtEnd, action)
        assertNull(tl.playOnlyIndex)
    }

    @Test
    fun gapModeWaitsBeforeAdvancing() {
        val tl = sampleTimeline()
        tl.gapEnabled = true
        tl.speed = 1.0f
        val action = tl.onPosition(0, 1990)
        assertTrue(action is TimelineAction.WaitGap)
        val wait = action as TimelineAction.WaitGap
        assertEquals(1, wait.nextSentenceIndex)
        assertEquals(2000L, wait.delayMs)
    }

    @Test
    fun crossFileTransitionBetweenPollsRelocatesToNextFileSentence() {
        val tl = SentenceTimeline(
            emptyList(),
            listOf(
                SentenceCue("a", book = 0, file = 0, startMs = 0, endMs = 2000),
                SentenceCue("b", book = 0, file = 1, startMs = 0, endMs = 2000),
            ),
        )
        tl.onPosition(0, 1930)
        tl.onPosition(1, 50)
        assertEquals("b", tl.current()?.id)
    }
}
