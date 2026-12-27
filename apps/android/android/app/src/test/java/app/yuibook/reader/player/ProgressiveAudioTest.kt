package app.yuibook.reader.player

import java.io.File
import java.io.IOException
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ProgressiveAudioTest {
    @get:Rule val dir = TemporaryFolder()

    @Test fun seekPrioritizesRequestedBlockAndPublishesOnlyCompleteFile() {
        val file = File(dir.root, "audio")
        val stage = ProgressiveAudio(dir.newFile(), file, 10, 2)
        assertSame(stage, ProgressiveAudio.find(file.path))
        assertEquals(2L, stage.write(0, "01".toByteArray()))
        assertEquals(1, stage.readable(1, 9))
        assertFalse(file.exists())
        val reader = CompletableFuture<Int>()
        val thread = Thread { reader.complete(stage.readable(8, 10)) }.apply { start() }
        val until = System.nanoTime() + TimeUnit.SECONDS.toNanos(2)
        while (thread.state != Thread.State.TIMED_WAITING && System.nanoTime() < until) Thread.sleep(2)
        assertFalse(reader.isDone)
        assertEquals(8L, stage.write(2, "23".toByteArray()))
        assertEquals(4L, stage.write(8, "89".toByteArray()))
        assertEquals(2, reader.get(2, TimeUnit.SECONDS))
        assertThrows(IllegalStateException::class.java) { stage.commit() }
        assertEquals(6L, stage.write(4, "45".toByteArray()))
        assertEquals(-1L, stage.write(6, "67".toByteArray()))
        stage.commit()
        assertNull(ProgressiveAudio.find(file.path))
        assertEquals("0123456789", file.readText())
    }

    @Test fun abortDoesNotReplaceExistingAudioOrExposeHoles() {
        val old = dir.newFile().apply { writeText("old") }
        val temp = dir.newFile()
        val stage = ProgressiveAudio(temp, old, 5, 2)
        assertThrows(IllegalArgumentException::class.java) { stage.write(3, byteArrayOf(0)) }
        stage.write(4, byteArrayOf(4))
        assertThrows(IllegalArgumentException::class.java) { stage.write(4, byteArrayOf(4)) }
        stage.abort()
        assertThrows(IOException::class.java) { stage.readable(0, 1) }
        assertNull(ProgressiveAudio.find(old.path))
        assertFalse(temp.exists())
        assertEquals("old", old.readText())
    }
}
