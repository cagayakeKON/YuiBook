package app.yuibook.reader.transfer

import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okio.Buffer
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.RandomAccessFile

class TransferEngineTest {

    @get:Rule
    val tempFolder = TemporaryFolder()

    @Test
    fun recoverOnlyMatchingUnfinishedTransfer() {
        val spec = TransferJobSpec("upload1", "upload", "a", "a", "https://example.org",
            "books/a/audio/a", "audio", "audio/mp4", 1, emptyList(), inputDigest = "version1")
        for (status in listOf("running", "pending", "waiting_network")) {
            assertTrue(spec.copy(status = status).canRecover("version1"))
        }
        for (status in listOf("paused", "failed", "done", "cancelled")) {
            assertTrue(!spec.copy(status = status).canRecover("version1"))
        }
        assertTrue(!spec.canRecover("version2"))
        assertTrue(!spec.copy(inputDigest = "").canRecover(""))
    }

    @Test
    fun downloadVerifiesSha256AndAssemblesFile() {
        val part1 = "hello-yuibook-part-1".toByteArray()
        val part2 = "-and-part-2".toByteArray()
        val hash1 = TransferEngine.sha256Hex(part1)
        val hash2 = TransferEngine.sha256Hex(part2)

        val server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse = when (request.path) {
                "/api/files/parts/$hash1" -> MockResponse().setResponseCode(200).setBody(Buffer().write(part1))
                "/api/files/parts/$hash2" -> MockResponse().setResponseCode(200).setBody(Buffer().write(part2))
                else -> MockResponse().setResponseCode(404)
            }
        }
        server.start()
        try {
            val outFile = File(tempFolder.root, "book.mp3")
            val piecesDir = File(tempFolder.root, "pieces")
            val spec = TransferJobSpec(
                jobId = "dl-1",
                direction = "download",
                bookId = "yume",
                title = "夢十夜",
                server = server.url("").toString().trimEnd('/'),
                remotePath = "books/yume/audio/1.mp3",
                localPath = outFile.absolutePath,
                mimeType = "audio/mpeg",
                totalBytes = (part1.size + part2.size).toLong(),
                parts = listOf(hash1, hash2),
            )
            val auth = TransferAuth(spec.server, "acc-1", "tok-1")
            val outcome = TransferEngine().download(spec, auth, piecesDir, { false }, { _, _ -> })
            assertTrue(outcome is TransferOutcome.Completed)
            assertArrayEquals(part1 + part2, outFile.readBytes())
        } finally {
            server.shutdown()
        }
    }

    @Test
    fun uploadSendsMissingPartsAndCompletesOnSecondSave() {
        val content = ByteArray(100) { it.toByte() }
        val localFile = File(tempFolder.root, "chapter.m4a").apply { writeBytes(content) }
        val uploaded = mutableSetOf<String>()

        val server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.path.orEmpty()
                if (path == "/api/files/save") {
                    val body = JSONObject(request.body.readUtf8())
                    val parts = body.getJSONArray("parts")
                    val missing = mutableListOf<String>()
                    for (i in 0 until parts.length()) {
                        val h = parts.getString(i)
                        if (!uploaded.contains(h)) missing.add(h)
                    }
                    return if (missing.isEmpty()) {
                        MockResponse().setResponseCode(200).setBody("""{"state":"saved","seq":42,"from":41}""")
                    } else {
                        MockResponse().setResponseCode(200).setBody(
                            JSONObject().put("state", "missing").put("parts", JSONArray(missing)).toString(),
                        )
                    }
                }
                if (path.startsWith("/api/files/parts/") && request.method == "PUT") {
                    uploaded.add(path.removePrefix("/api/files/parts/"))
                    return MockResponse().setResponseCode(204)
                }
                return MockResponse().setResponseCode(404)
            }
        }
        server.start()
        try {
            val spec = TransferJobSpec(
                jobId = "up-1",
                direction = "upload",
                bookId = "yume",
                title = "夢十夜",
                server = server.url("").toString().trimEnd('/'),
                remotePath = "books/yume/audio/ch1.m4a",
                localPath = localFile.absolutePath,
                mimeType = "audio/mp4",
                totalBytes = content.size.toLong(),
                parts = emptyList(),
                epoch = "ep1",
                seq = 0,
            )
            val auth = TransferAuth(spec.server, "acc-1", "tok-1")
            val outcome = TransferEngine(partSize = 40).upload(spec, auth, { false }, { _, _ -> })
            assertTrue(outcome is TransferOutcome.Completed)
            val completed = outcome as TransferOutcome.Completed
            assertEquals(42L, completed.seq)
            assertEquals(41L, completed.fromSeq)
            assertEquals(3, uploaded.size)
        } finally {
            server.shutdown()
        }
    }

    @Test
    fun resumedUploadCountsStoredAndDuplicatePartsOncePerPosition() {
        val localFile = File(tempFolder.root, "resume.bin").apply { writeText("AAAABBBBAAAACC") }
        val hash = TransferEngine.sha256Hex("AAAA".toByteArray())
        val server = MockWebServer()
        server.enqueue(MockResponse().setBody("""{"state":"missing","parts":["$hash","$hash"]}"""))
        server.enqueue(MockResponse().setResponseCode(204))
        server.enqueue(MockResponse().setBody("""{"state":"saved","seq":8,"from":7}"""))
        server.start()
        try {
            val url = server.url("/").toString().trimEnd('/')
            val spec = TransferJobSpec("resume", "upload", "a", "a", url, "books/a/audio/a",
                localFile.absolutePath, "audio/mp4", localFile.length(), emptyList())
            val progress = mutableListOf<Long>()
            val outcome = TransferEngine(partSize = 4).upload(spec, TransferAuth(url, "a", "tok"), { false }, { done, total ->
                assertEquals(14L, total)
                progress.add(done)
            })
            assertTrue(outcome is TransferOutcome.Completed)
            assertEquals(listOf(6L, 14L), progress)
            assertEquals(3, server.requestCount)
        } finally {
            server.shutdown()
        }
    }

    @Test
    fun upload300MiBFileStreamsWithoutOom() {
        val large = File(tempFolder.root, "large.bin")
        RandomAccessFile(large, "rw").use { it.setLength(300L * 1024 * 1024) }
        val server = MockWebServer()
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"state":"saved","seq":3,"from":2}"""))
        server.start()
        try {
            val url = server.url("/").toString().trimEnd('/')
            val spec = TransferJobSpec(
                jobId = "up-large",
                direction = "upload",
                bookId = "yume",
                title = "YuiBook",
                server = url,
                remotePath = "recording",
                localPath = large.absolutePath,
                mimeType = "audio/mpeg",
                totalBytes = large.length(),
                parts = emptyList(),
            )
            val outcome = TransferEngine().upload(spec, TransferAuth(url, "a", "test"), { false }, { _, _ -> })
            assertTrue(outcome is TransferOutcome.Completed)
        } finally {
            server.shutdown()
        }
    }

    @Test
    fun uploadReturnsConflictWhenServerRespondsOther() {
        val localFile = File(tempFolder.root, "conflict.m4a").apply { writeBytes(ByteArray(32) { 1 }) }
        val server = MockWebServer()
        server.enqueue(
            MockResponse().setResponseCode(200)
                .setBody("""{"state":"other","file":{"path":"books/yume/audio/1.m4a","seq":9,"file":{"size":32,"type":"audio/mp4","parts":[]}}}"""),
        )
        server.start()
        try {
            val url = server.url("/").toString().trimEnd('/')
            val spec = TransferJobSpec(
                jobId = "up-conflict",
                direction = "upload",
                bookId = "yume",
                title = "YuiBook",
                server = url,
                remotePath = "books/yume/audio/1.m4a",
                localPath = localFile.absolutePath,
                mimeType = "audio/mp4",
                totalBytes = 32L,
                parts = emptyList(),
            )
            val outcome = TransferEngine().upload(spec, TransferAuth(url, "a", "tok"), isCancelled = { false }, onProgress = { _, _ -> }, isPaused = { false })
            assertTrue(outcome is TransferOutcome.Conflict)
            assertTrue((outcome as TransferOutcome.Conflict).otherJson.contains("\"state\":\"other\""))
        } finally {
            server.shutdown()
        }
    }

    @Test
    fun downloadDistinguishesRecoverablePauseFromPermanentCancel() {
        val outFile = File(tempFolder.root, "paused.mp3")
        val piecesDir = File(tempFolder.root, "pieces-paused")
        val spec = TransferJobSpec(
            jobId = "dl-pause",
            direction = "download",
            bookId = "yume",
            title = "YuiBook",
            server = "https://sync.example.test",
            remotePath = "books/yume/audio/1.mp3",
            localPath = outFile.absolutePath,
            mimeType = "audio/mpeg",
            totalBytes = 10L,
            parts = listOf("a".repeat(64)),
        )
        val pausedOutcome = TransferEngine().download(spec, TransferAuth(spec.server, "a", "tok"), piecesDir, isCancelled = { false }, isPaused = { true }, onProgress = { _, _ -> })
        assertTrue(pausedOutcome is TransferOutcome.Paused)
    }
}
