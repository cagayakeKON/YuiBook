package app.yuibook.reader.player

import java.io.File
import java.io.IOException
import java.io.InterruptedIOException
import java.io.RandomAccessFile
import java.util.BitSet
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

/** 读写两端共用分块表。Media3 只等自己正在读的块，不能读到稀疏文件中的空洞。 */
internal class ProgressiveAudio(
    private val temp: File,
    private val target: File,
    val size: Long,
    private val chunkSize: Int,
) {
    companion object {
        private val active = ConcurrentHashMap<String, ProgressiveAudio>()
        fun find(path: String): ProgressiveAudio? = active[path]
    }

    private val lock = ReentrantLock()
    private val changed = lock.newCondition()
    private val ready = BitSet()
    private val count: Int
    private var wanted = -1
    private var cursor = 0
    private var failed = false
    private var committed = false

    init {
        require(chunkSize in 1..1024 * 1024 && size > 0 && (size - 1) / chunkSize < Int.MAX_VALUE)
        count = ((size - 1) / chunkSize + 1).toInt()
        RandomAccessFile(temp, "rw").use { it.setLength(size) }
        check(active.putIfAbsent(target.path, this) == null) { "Recording already being staged" }
    }

    // 打开文件与改名互斥。已打开的文件描述符在改名后仍然有效。
    fun open(reader: (File) -> Long): Long = lock.withLock {
        if (failed) throw IOException("Audio staging aborted")
        reader(if (committed) target else temp)
    }

    fun readable(position: Long, length: Int): Int = lock.withLock {
        if (position >= size || length <= 0) return 0
        val block = (position / chunkSize).toInt()
        var remaining = TimeUnit.SECONDS.toNanos(30)
        while (!ready[block]) {
            if (failed || remaining <= 0) throw IOException("Audio block unavailable")
            wanted = block
            try {
                remaining = changed.awaitNanos(remaining)
            } catch (_: InterruptedException) {
                throw InterruptedIOException("Audio read interrupted")
            }
        }
        minOf(length.toLong(), size - position, chunkSize - position % chunkSize).toInt()
    }

    /** 下一块优先满足跳转和 M4B 尾部索引，再顺序预读。 */
    fun write(offset: Long, bytes: ByteArray): Long = lock.withLock {
        check(!failed && !committed)
        require(offset in 0 until size && offset % chunkSize == 0L)
        val index = (offset / chunkSize).toInt()
        require(!ready[index] && bytes.size.toLong() == minOf(size - offset, chunkSize.toLong()))
        RandomAccessFile(temp, "rw").use {
            it.seek(offset)
            it.write(bytes)
        }
        ready.set(index)
        changed.signalAll()
        if (wanted >= 0 && !ready[wanted]) cursor = wanted
        wanted = -1
        cursor = ready.nextClearBit(cursor)
        if (cursor >= count) cursor = ready.nextClearBit(0)
        if (cursor >= count) -1L else cursor.toLong() * chunkSize
    }

    fun commit() = lock.withLock {
        check(!failed && ready.nextClearBit(0) == count && temp.length() == size)
        check(temp.renameTo(target)) { "Unable to publish audio cache" }
        committed = true
        active.remove(target.path, this)
    }

    fun abort() = lock.withLock {
        failed = true
        active.remove(target.path, this)
        changed.signalAll()
        temp.delete()
    }
}
