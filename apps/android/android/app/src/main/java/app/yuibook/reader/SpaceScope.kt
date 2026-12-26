package app.yuibook.reader

import android.content.Context
import java.io.File
import java.nio.charset.StandardCharsets
import java.security.MessageDigest

/**
 * 统一的空间与任务隔离辅助：
 * - 使用长度安全前缀 + SHA-256 截断摘要构造无碰撞的复合键，贯穿目录、清单、WorkManager、UIDT、通知与文件句柄
 * - 所有文件读写强制限定在 filesDir/spaces/<spaceSegment>/ 根目录下，防止跨空间与路径穿越
 */
object SpaceScope {
    fun safeId(raw: String): String = raw.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifEmpty { "default" }

    fun shortHash(input: String): String {
        val md = MessageDigest.getInstance("SHA-256")
        val bytes = md.digest(input.toByteArray(StandardCharsets.UTF_8))
        val sb = StringBuilder(16)
        for (i in 0 until 8) {
            sb.append(String.format("%02x", bytes[i]))
        }
        return sb.toString()
    }

    fun spaceSegment(space: String): String {
        if (space.isEmpty()) return "guest"
        return "${safeId(space).take(24)}_${shortHash("space:$space")}"
    }

    fun compositeKey(space: String, jobId: String): String {
        val seg = spaceSegment(space)
        val safeJob = safeId(jobId).take(32)
        return "${seg}__${safeJob}_${shortHash("$space\u0000$jobId")}"
    }

    fun workName(prefix: String, space: String, jobId: String): String =
        "${prefix}_${compositeKey(space, jobId)}"

    fun uidtTag(space: String, jobId: String): String =
        "uidt:${compositeKey(space, jobId)}"

    fun notifyTag(kind: String, space: String, jobId: String): String =
        "$kind:${compositeKey(space, jobId)}"

    fun spaceRoot(context: Context, space: String): File =
        File(context.filesDir, "spaces/${spaceSegment(space)}").canonicalFile.apply { mkdirs() }

    fun resolveInSpace(context: Context, space: String, subPath: String, fileName: String): File {
        val root = spaceRoot(context, space)
        val parent = File(root, subPath).canonicalFile
        val rootPrefix = root.canonicalPath + File.separator
        require(parent.path == root.canonicalPath || parent.path.startsWith(rootPrefix)) {
            "Subpath escapes space root: $subPath"
        }
        parent.mkdirs()
        val target = File(parent, safeId(fileName)).canonicalFile
        require(target.path.startsWith(parent.canonicalPath + File.separator)) {
            "File escapes space subdir: $fileName"
        }
        return target
    }

    fun requireInsideDir(root: File, candidate: File): File {
        val canonicalRoot = root.canonicalFile
        val canonicalCandidate = candidate.canonicalFile
        val prefix = canonicalRoot.path + File.separator
        require(canonicalCandidate.path.startsWith(prefix)) {
            "Path escapes allowed sandbox root"
        }
        return canonicalCandidate
    }

    fun requireInsideSpace(context: Context, space: String, candidate: File): File =
        requireInsideDir(spaceRoot(context, space), candidate)
}
