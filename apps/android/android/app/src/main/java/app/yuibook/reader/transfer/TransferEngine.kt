package app.yuibook.reader.transfer

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.io.RandomAccessFile
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

data class TransferAuth(
    val server: String,
    val accountId: String,
    val sessionToken: String,
)

internal fun TransferJobSpec.canRecover(digest: String): Boolean =
    digest.isNotEmpty() && digest == inputDigest &&
        (status == "pending" || status == "running" || status == "waiting_network")

data class TransferJobSpec(
    val jobId: String,
    val direction: String, // "download" | "upload"
    val bookId: String,
    val title: String,
    val server: String,
    val remotePath: String,
    val localPath: String,
    val mimeType: String,
    val totalBytes: Long,
    val parts: List<String>,
    val epoch: String = "",
    val seq: Long = 0L,
    val fromSeq: Long = -1L,
    val wifiOnly: Boolean = true,
    val space: String = "",
    val accountId: String = "",
    val credentialVersion: Long = 0L,
    val status: String = "pending", // pending | running | paused | waiting_network | done | failed | cancelled
    val errorCode: String = "",
    val doneBytes: Long = 0L,
    val updatedAt: Long = System.currentTimeMillis(),
    val handle: String = "",
    val inputDigest: String = "",
    val otherJson: String = "",
    val progressBase: Long = 0,
    val bookBytes: Long = 0,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("jobId", jobId)
        put("direction", direction)
        put("bookId", bookId)
        put("title", title)
        put("server", server)
        put("remotePath", remotePath)
        put("localPath", localPath)
        put("mimeType", mimeType)
        put("totalBytes", totalBytes)
        put("parts", JSONArray(parts))
        put("epoch", epoch)
        put("seq", seq)
        put("fromSeq", fromSeq)
        put("wifiOnly", wifiOnly)
        put("space", space)
        put("accountId", accountId)
        put("credentialVersion", credentialVersion)
        put("status", status)
        put("errorCode", errorCode)
        put("doneBytes", doneBytes)
        put("progressBase", progressBase)
        put("bookBytes", bookBytes)
        put("updatedAt", updatedAt)
        if (handle.isNotEmpty()) put("handle", handle)
        if (inputDigest.isNotEmpty()) put("inputDigest", inputDigest)
        if (otherJson.isNotEmpty()) put("otherJson", otherJson)
    }

    companion object {
        fun fromJson(obj: JSONObject): TransferJobSpec {
            val arr = obj.optJSONArray("parts")
            val parts = mutableListOf<String>()
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val h = arr.optString(i, "")
                    if (h.isNotEmpty()) parts.add(h)
                }
            }
            return TransferJobSpec(
                jobId = obj.getString("jobId"),
                direction = obj.getString("direction"),
                bookId = obj.optString("bookId", ""),
                title = obj.optString("title", "YuiBook"),
                server = obj.getString("server"),
                remotePath = obj.optString("remotePath", ""),
                localPath = obj.getString("localPath"),
                mimeType = obj.optString("mimeType", "application/octet-stream"),
                totalBytes = obj.optLong("totalBytes", 0L),
                parts = parts,
                epoch = obj.optString("epoch", ""),
                seq = obj.optLong("seq", 0L),
                fromSeq = obj.optLong("fromSeq", -1L),
                wifiOnly = obj.optBoolean("wifiOnly", true),
                space = obj.optString("space", ""),
                accountId = obj.optString("accountId", ""),
                credentialVersion = obj.optLong("credentialVersion", 0L),
                status = obj.optString("status", "pending"),
                errorCode = obj.optString("errorCode", ""),
                doneBytes = obj.optLong("doneBytes", 0L),
                progressBase = obj.optLong("progressBase", 0L).coerceAtLeast(0L),
                bookBytes = obj.optLong("bookBytes", 0L).coerceAtLeast(0L),
                updatedAt = obj.optLong("updatedAt", 0L),
                handle = obj.optString("handle", ""),
                inputDigest = obj.optString("inputDigest", ""),
                otherJson = obj.optString("otherJson", ""),
            )
        }
    }
}

sealed class TransferOutcome {
    data class Completed(val localPath: String, val bytes: Long, val seq: Long = 0L, val epoch: String = "", val fromSeq: Long = -1L) : TransferOutcome()
    data class Conflict(val otherJson: String) : TransferOutcome()
    data class Failed(val code: String, val message: String, val retryable: Boolean) : TransferOutcome()
    data object Paused : TransferOutcome()
    data object Cancelled : TransferOutcome()
}

private data class ChunkMeta(
    val hash: String,
    val offset: Long,
    val length: Int,
)

/**
 * 与 apps/server/src/sync/cloud.ts 一致的 SHA-256 分片传输引擎（每片 4 MiB）。
 * 上传采用流式分片读取与按偏移回读，内存占用恒定 <= 1 个分片，支持 300+ MiB 大文件而不 OOM。
 */
class TransferEngine(
    private val client: OkHttpClient = defaultClient(),
    private val partSize: Int = PART_SIZE,
) {
    companion object {
        const val PART_SIZE = 4 * 1024 * 1024
        private val OCTET = "application/octet-stream".toMediaType()
        private val JSON_TYPE = "application/json; charset=utf-8".toMediaType()

        fun defaultClient(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .writeTimeout(60, TimeUnit.SECONDS)
            .followRedirects(false)
            .build()

        fun sha256Hex(bytes: ByteArray, length: Int = bytes.size): String {
            val md = MessageDigest.getInstance("SHA-256")
            md.update(bytes, 0, length)
            val digest = md.digest()
            val sb = StringBuilder(digest.size * 2)
            for (b in digest) sb.append(String.format("%02x", b))
            return sb.toString()
        }
    }

    private fun Request.Builder.withAuth(auth: TransferAuth): Request.Builder = this
        .header("x-yuibook-session", auth.sessionToken)
        .header("x-yuibook-account", auth.accountId)
        .header("x-yuibook-device", "android")
        .header("origin", "https://localhost")

    fun download(
        spec: TransferJobSpec,
        auth: TransferAuth,
        piecesDir: File,
        isCancelled: () -> Boolean,
        onProgress: (doneBytes: Long, totalBytes: Long) -> Unit,
        isPaused: () -> Boolean = { false },
    ): TransferOutcome {
        piecesDir.mkdirs()
        val server = auth.server.trimEnd('/')
        var doneBytes = 0L

        for ((index, hash) in spec.parts.withIndex()) {
            if (isCancelled()) return TransferOutcome.Cancelled
            if (isPaused()) return TransferOutcome.Paused
            val pieceFile = File(piecesDir, "${index}_$hash.part")
            if (pieceFile.exists() && sha256Hex(pieceFile.readBytes()) == hash) {
                doneBytes += pieceFile.length()
                onProgress(doneBytes, spec.totalBytes.coerceAtLeast(doneBytes))
                continue
            }

            val req = Request.Builder()
                .url("$server/api/files/parts/$hash")
                .get()
                .withAuth(auth)
                .build()

            try {
                client.newCall(req).execute().use { resp ->
                    if (resp.code == 401 || resp.code == 403) {
                        return TransferOutcome.Failed("signedOut", "Authentication expired", retryable = false)
                    }
                    if (!resp.isSuccessful) {
                        return TransferOutcome.Failed("http_${resp.code}", "Download failed (${resp.code})", retryable = resp.code >= 500 || resp.code == 429)
                    }
                    val bytes = resp.body?.bytes() ?: return TransferOutcome.Failed("empty", "Empty part response", retryable = true)
                    if (sha256Hex(bytes) != hash) {
                        return TransferOutcome.Failed("checksum", "SHA-256 mismatch for part $index", retryable = true)
                    }
                    pieceFile.writeBytes(bytes)
                    doneBytes += bytes.size
                    onProgress(doneBytes, spec.totalBytes.coerceAtLeast(doneBytes))
                }
            } catch (e: IOException) {
                return TransferOutcome.Failed("network", e.message ?: "Network error", retryable = true)
            }
        }

        if (isCancelled()) return TransferOutcome.Cancelled
        if (isPaused()) return TransferOutcome.Paused

        val outFile = File(spec.localPath)
        outFile.parentFile?.mkdirs()
        val tmpOut = File(outFile.parentFile, "${outFile.name}.tmp")
        val copyBuf = ByteArray(64 * 1024)
        FileOutputStream(tmpOut).use { fos ->
            for ((index, hash) in spec.parts.withIndex()) {
                val pieceFile = File(piecesDir, "${index}_$hash.part")
                FileInputStream(pieceFile).use { fis ->
                    while (true) {
                        val n = fis.read(copyBuf)
                        if (n <= 0) break
                        fos.write(copyBuf, 0, n)
                    }
                }
            }
        }
        if (spec.totalBytes > 0L && tmpOut.length() != spec.totalBytes) {
            tmpOut.delete()
            return TransferOutcome.Failed("sizeMismatch", "Downloaded size mismatch", retryable = true)
        }
        if (outFile.exists()) outFile.delete()
        if (!tmpOut.renameTo(outFile)) {
            tmpOut.copyTo(outFile, overwrite = true)
            tmpOut.delete()
        }
        piecesDir.deleteRecursively()
        return TransferOutcome.Completed(outFile.absolutePath, outFile.length(), spec.seq, spec.epoch)
    }

    private fun scanChunks(localFile: File, isCancelled: () -> Boolean, isPaused: () -> Boolean): List<ChunkMeta>? {
        val totalSize = localFile.length()
        val chunks = mutableListOf<ChunkMeta>()
        val buf = ByteArray(partSize)
        var offset = 0L
        FileInputStream(localFile).use { fis ->
            while (offset < totalSize) {
                if (isCancelled() || isPaused()) return null
                var filled = 0
                while (filled < partSize) {
                    val read = fis.read(buf, filled, partSize - filled)
                    if (read <= 0) break
                    filled += read
                }
                if (filled <= 0) break
                val hash = sha256Hex(buf, filled)
                chunks.add(ChunkMeta(hash, offset, filled))
                offset += filled
            }
        }
        return chunks
    }

    fun upload(
        spec: TransferJobSpec,
        auth: TransferAuth,
        isCancelled: () -> Boolean,
        onProgress: (doneBytes: Long, totalBytes: Long) -> Unit,
        isPaused: () -> Boolean = { false },
    ): TransferOutcome {
        val localFile = File(spec.localPath)
        if (!localFile.exists()) {
            return TransferOutcome.Failed("missingFile", "Local file not found", retryable = false)
        }
        val totalSize = localFile.length()
        val chunks = scanChunks(localFile, isCancelled, isPaused)
            ?: return if (isCancelled()) TransferOutcome.Cancelled else TransferOutcome.Paused

        val server = auth.server.trimEnd('/')
        val hashes = chunks.map { it.hash }
        val byHash = chunks.groupBy { it.hash }

        for (attempt in 0 until 3) {
            if (isCancelled()) return TransferOutcome.Cancelled
            if (isPaused()) return TransferOutcome.Paused
            val saveBody = JSONObject().apply {
                put("epoch", spec.epoch)
                put("path", spec.remotePath)
                put("seq", spec.seq)
                put("size", totalSize)
                put("type", spec.mimeType)
                put("parts", JSONArray(hashes))
            }
            val saveReq = Request.Builder()
                .url("$server/api/files/save")
                .post(saveBody.toString().toRequestBody(JSON_TYPE))
                .withAuth(auth)
                .build()

            val missingHashes = try {
                client.newCall(saveReq).execute().use { resp ->
                    if (resp.code == 401 || resp.code == 403) {
                        return TransferOutcome.Failed("signedOut", "Authentication expired", retryable = false)
                    }
                    if (resp.code == 413) {
                        return TransferOutcome.Failed("full", "Cloud storage full", retryable = false)
                    }
                    if (!resp.isSuccessful) {
                        return TransferOutcome.Failed("http_${resp.code}", "Save manifest failed (${resp.code})", retryable = resp.code >= 500)
                    }
                    val bodyStr = resp.body?.string().orEmpty()
                    val json = JSONObject(bodyStr)
                    when (json.optString("state")) {
                        "saved" -> return TransferOutcome.Completed(
                            spec.localPath,
                            totalSize,
                            json.optLong("seq", spec.seq),
                            json.optString("epoch", spec.epoch),
                            if (json.has("from")) json.optLong("from", -1L) else -1L,
                        )
                        "missing" -> {
                            val arr = json.optJSONArray("parts") ?: JSONArray()
                            List(arr.length()) { idx -> arr.getString(idx) }.toSet()
                        }
                        "other" -> return TransferOutcome.Conflict(bodyStr)
                        else -> return TransferOutcome.Failed("conflict", "Server rejected file manifest", retryable = false)
                    }
                }
            } catch (e: IOException) {
                return TransferOutcome.Failed("network", e.message ?: "Network error", retryable = true)
            }

            // 续传以服务端仍缺的分片为准。内容相同的分片只传一次，但每个位置都计入文件大小。
            var uploadedBytes = chunks.sumOf { if (it.hash in missingHashes) 0L else it.length.toLong() }
            if (uploadedBytes > 0) onProgress(uploadedBytes, totalSize)
            RandomAccessFile(localFile, "r").use { raf ->
                for (hash in missingHashes) {
                    if (isCancelled()) return TransferOutcome.Cancelled
                    if (isPaused()) return TransferOutcome.Paused
                    val equalChunks = byHash[hash] ?: continue
                    val meta = equalChunks.first()
                    val chunkBytes = ByteArray(meta.length)
                    raf.seek(meta.offset)
                    raf.readFully(chunkBytes)
                    val putReq = Request.Builder()
                        .url("$server/api/files/parts/$hash")
                        .put(chunkBytes.toRequestBody(OCTET))
                        .withAuth(auth)
                        .build()
                    try {
                        client.newCall(putReq).execute().use { resp ->
                            if (resp.code == 401 || resp.code == 403) {
                                return TransferOutcome.Failed("signedOut", "Authentication expired", retryable = false)
                            }
                            if (!resp.isSuccessful) {
                                return TransferOutcome.Failed("http_${resp.code}", "Upload part failed (${resp.code})", retryable = resp.code >= 500)
                            }
                        }
                    } catch (e: IOException) {
                        return TransferOutcome.Failed("network", e.message ?: "Network error", retryable = true)
                    }
                    uploadedBytes += equalChunks.sumOf { it.length.toLong() }
                    onProgress(uploadedBytes.coerceAtMost(totalSize), totalSize)
                }
            }
        }
        return TransferOutcome.Failed("broken", "Exceeded upload verification turns", retryable = true)
    }
}
