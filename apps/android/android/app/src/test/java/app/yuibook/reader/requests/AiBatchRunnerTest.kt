package app.yuibook.reader.requests

import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.util.concurrent.atomic.AtomicInteger

class AiBatchRunnerTest {

    @get:Rule
    val tempFolder = TemporaryFolder()

    @Test
    fun skipsAlreadySavedItemsAndRetriesInFlightBudget402() = runTest {
        val reqCalls = AtomicInteger(0)
        val server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val n = reqCalls.incrementAndGet()
                if (n == 1) {
                    return MockResponse()
                        .setResponseCode(402)
                        .setBody("""{"error":{"code":"openrouter_in_flight_budget","message":"too many in-flight"}}""")
                }
                return MockResponse().setResponseCode(200).setBody("""{"ok":true,"n":$n}""")
            }
        }
        server.start()
        try {
            val body1 = File(tempFolder.root, "b1.json").apply { writeText("{}") }
            val out1 = File(tempFolder.root, "o1.json").apply { writeText("""{"cached":true}""") }
            val body2 = File(tempFolder.root, "b2.json").apply { writeText("{}") }
            val out2 = File(tempFolder.root, "o2.json")

            val manifest = AiBatchManifest(
                jobId = "job-1",
                kind = "explain",
                bookId = "yume",
                title = "夢十夜",
                concurrency = 2,
                items = listOf(
                    AiBatchItem("s1", "openrouter", "chat", bodyFile = body1.absolutePath, outputFile = out1.absolutePath),
                    AiBatchItem("s2", "openrouter", "chat", bodyFile = body2.absolutePath, outputFile = out2.absolutePath),
                ),
            )
            val activity = mutableListOf<AiActivity>()
            val runner = AiBatchRunner(
                onActivity = { activity.add(it) },
                keyProvider = { "sk-test-key" },
                endpointResolver = { _, _, _ -> server.url("/chat").toString() },
                sleepFn = {},
            )
            val res = runner.run(manifest, { false }, { false }, { false }, { _, _ -> })
            assertEquals(AiStopReason.COMPLETED, res.reason)
            assertEquals(2, res.done)
            assertTrue(activity.indexOfFirst { it.sending == 1 } < activity.indexOfFirst { it.waiting == 1 })
            assertEquals(2, activity.count { it.sending == 1 })
            assertEquals(2, activity.count { it.waiting == 1 })
            assertEquals(1, activity.count { it.retryAt > 0 })
            assertEquals(AiActivity(), activity.last())
            assertEquals(0, res.failed)
            assertEquals(2, reqCalls.get())
            assertTrue(out2.readText().contains("\"ok\":true"))
        } finally {
            server.shutdown()
        }
    }

    @Test
    fun stopsImmediatelyOnRealBalanceExhausted402() = runTest {
        val server = MockWebServer()
        server.enqueue(MockResponse().setResponseCode(402).setBody("""{"error":{"message":"Insufficient credits"}}"""))
        server.start()
        try {
            val body1 = File(tempFolder.root, "b1.json").apply { writeText("{}") }
            val out1 = File(tempFolder.root, "o1.json")
            val manifest = AiBatchManifest(
                jobId = "job-2",
                kind = "explain",
                bookId = "yume",
                title = "夢十夜",
                concurrency = 1,
                items = listOf(
                    AiBatchItem("s1", "openrouter", "chat", bodyFile = body1.absolutePath, outputFile = out1.absolutePath),
                ),
            )
            val runner = AiBatchRunner(
                keyProvider = { "sk-test-key" },
                endpointResolver = { _, _, _ -> server.url("/chat").toString() },
                sleepFn = {},
            )
            val res = runner.run(manifest, { false }, { false }, { false }, { _, _ -> })
            assertEquals(AiStopReason.BALANCE_EXHAUSTED, res.reason)
            assertEquals(0, res.done)
        } finally {
            server.shutdown()
        }
    }

    @Test
    fun http400DoesNotCountAsCompleted() = runTest {
        val server = MockWebServer()
        server.enqueue(MockResponse().setResponseCode(400).setBody("""{"error":"bad input"}"""))
        server.start()
        try {
            val body = File(tempFolder.root, "input.json").apply { writeText("{}") }
            val out = File(tempFolder.root, "output.json")
            val item = AiBatchItem("s", "openrouter", "speech", bodyFile = body.absolutePath, outputFile = out.absolutePath)
            val runner = AiBatchRunner(
                keyProvider = { "test" },
                endpointResolver = { _, _, _ -> server.url("/speech").toString() },
                sleepFn = {},
            )
            val res = runner.run(AiBatchManifest("ai", "speech", "book", "test", 1, listOf(item)), { false }, { false }, { false }, { _, _ -> })
            assertNotEquals(AiStopReason.COMPLETED, res.reason)
            assertEquals(AiStopReason.PARTIAL_FAILED, res.reason)
            assertEquals(1, res.failed)
            assertFalse(out.exists())
            assertTrue(AiBatchRunner.errorFileFor(out.absolutePath).exists())
        } finally {
            server.shutdown()
        }
    }

    @Test
    fun endpointWhitelistRejectsUnknownServiceOrQueryInjection() {
        assertEquals("https://openrouter.ai/api/v1/chat/completions", AiEndpoints.resolve("openrouter", "chat"))
        assertEquals("https://openrouter.ai/api/v1/audio/speech", AiEndpoints.resolve("openrouter", "speech"))
        assertEquals("https://api.deepgram.com/v1/listen?model=nova-3", AiEndpoints.resolve("deepgram", "listen", "model=nova-3"))
        assertThrows(IllegalArgumentException::class.java) { AiEndpoints.resolve("evil", "chat") }
        assertThrows(IllegalArgumentException::class.java) { AiEndpoints.resolve("openrouter", "chat", "@evil.com") }
    }

    @Test
    fun mixedBatchSingle4xxDoesNotSwallowRetryableItems() = runTest {
        val calls = AtomicInteger(0)
        val server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val n = calls.incrementAndGet()
                return if (n == 1) {
                    MockResponse().setResponseCode(400).setBody("""{"error":"bad item"}""")
                } else {
                    MockResponse().setResponseCode(503).setBody("""{"error":"temporary"}""")
                }
            }
        }
        server.start()
        try {
            val b1 = File(tempFolder.root, "m1.json").apply { writeText("{}") }
            val o1 = File(tempFolder.root, "mo1.json")
            val b2 = File(tempFolder.root, "m2.json").apply { writeText("{}") }
            val o2 = File(tempFolder.root, "mo2.json")
            val manifest = AiBatchManifest(
                jobId = "mixed-1",
                kind = "explain",
                bookId = "yume",
                title = "YuiBook",
                concurrency = 1,
                items = listOf(
                    AiBatchItem("i1", "openrouter", "chat", bodyFile = b1.absolutePath, outputFile = o1.absolutePath),
                    AiBatchItem("i2", "openrouter", "chat", bodyFile = b2.absolutePath, outputFile = o2.absolutePath),
                ),
            )
            val runner = AiBatchRunner(
                keyProvider = { "sk-test" },
                endpointResolver = { _, _, _ -> server.url("/chat").toString() },
                sleepFn = {},
            )
            val res = runner.run(manifest, { false }, { false }, { false }, { _, _ -> })
            // 单项 400 不应吞掉第 2 项的可重试错误
            assertEquals(AiStopReason.NETWORK_RETRY, res.reason)
            assertEquals(1, res.failed)
            assertTrue(AiBatchRunner.errorFileFor(o1.absolutePath).exists())
            assertFalse(o2.exists())
        } finally {
            server.shutdown()
        }
    }

    @Test
    fun workerStatusPolicyDistinguishesWaitingNetworkFromUserPause() {
        assertTrue(AiQueueWorker.shouldRunForStatus("pending"))
        assertTrue(AiQueueWorker.shouldRunForStatus("waiting_network"))
        assertTrue(AiQueueWorker.shouldRunForStatus("running"))
        assertFalse(AiQueueWorker.shouldRunForStatus("paused_user"))
        assertFalse(AiQueueWorker.shouldRunForStatus("paused_timeout"))
        assertFalse(AiQueueWorker.shouldRunForStatus("cancelled"))
        assertFalse(AiQueueWorker.shouldRunForStatus("done"))
    }

    @Test
    fun spaceCompositeKeyIsolatesSameJobIdAcrossSpaces() {
        val kGuest = app.yuibook.reader.SpaceScope.compositeKey("", "job-1")
        val kS1 = app.yuibook.reader.SpaceScope.compositeKey("s1", "job-1")
        val kS2 = app.yuibook.reader.SpaceScope.compositeKey("s2", "job-1")
        val kSep1 = app.yuibook.reader.SpaceScope.compositeKey("s1", "a_b")
        val kSep2 = app.yuibook.reader.SpaceScope.compositeKey("s1_a", "b")
        assertEquals(5, setOf(kGuest, kS1, kS2, kSep1, kSep2).size)
    }
}
