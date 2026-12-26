package app.yuibook.reader.vault

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import org.json.JSONObject
import java.io.File
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

data class SecretRecord(
    val value: String,
    val version: Long,
)

data class SyncSession(
    val space: String,
    val server: String,
    val accountId: String,
    val token: String,
    val version: Long,
)

/**
 * 使用 Android Keystore (AES-256-GCM) 按数据空间 (spaceKey) 隔离保存 AI 密钥与跨站同步会话。
 * 访客空间使用 ""，登录账号空间使用 "s1"/"s2" 等，互不可见；每次写入递增 version，防止旧任务误用新账号凭据。
 */
class SecureVault(private val context: Context) {

    companion object {
        private const val KEYSTORE_PROVIDER = "AndroidKeyStore"
        private const val KEY_ALIAS = "yuibook_vault_master_v1"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val IV_LENGTH = 12
        private const val TAG_BITS = 128
        private const val FILE_NAME = "yuibook_vault.enc"
        private const val FIELD_SECRETS_BY_SPACE = "secretsBySpace"
        private const val FIELD_SESSIONS_BY_SPACE = "sessionsBySpace"
        private const val FIELD_SEQ = "versionSeq"

        @Volatile
        private var instance: SecureVault? = null

        fun getInstance(context: Context): SecureVault =
            instance ?: synchronized(this) {
                instance ?: SecureVault(context.applicationContext).also { instance = it }
            }
    }

    private val lock = Any()
    private val vaultFile: File get() = File(context.filesDir, FILE_NAME)

    private fun getOrCreateKey(): SecretKey {
        val ks = KeyStore.getInstance(KEYSTORE_PROVIDER).apply { load(null) }
        val existing = ks.getKey(KEY_ALIAS, null) as? SecretKey
        if (existing != null) return existing
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER)
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        gen.init(spec)
        return gen.generateKey()
    }

    private fun readRoot(): JSONObject {
        val file = vaultFile
        if (!file.exists()) return JSONObject()
        return try {
            val raw = file.readBytes()
            if (raw.size <= IV_LENGTH) return JSONObject()
            val iv = raw.copyOfRange(0, IV_LENGTH)
            val encrypted = raw.copyOfRange(IV_LENGTH, raw.size)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(TAG_BITS, iv))
            val plain = cipher.doFinal(encrypted)
            JSONObject(String(plain, StandardCharsets.UTF_8))
        } catch (_: Exception) {
            file.delete()
            JSONObject()
        }
    }

    private fun writeRoot(root: JSONObject) {
        val plain = root.toString().toByteArray(StandardCharsets.UTF_8)
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val iv = cipher.iv
        val encrypted = cipher.doFinal(plain)
        val combined = ByteArray(iv.size + encrypted.size)
        System.arraycopy(iv, 0, combined, 0, iv.size)
        System.arraycopy(encrypted, 0, combined, iv.size, encrypted.size)
        val tmp = File(context.filesDir, "$FILE_NAME.tmp")
        tmp.writeBytes(combined)
        if (!tmp.renameTo(vaultFile)) {
            vaultFile.writeBytes(combined)
            tmp.delete()
        }
    }

    private fun nextVersion(root: JSONObject): Long {
        val next = root.optLong(FIELD_SEQ, 0L) + 1L
        root.put(FIELD_SEQ, next)
        return next
    }

    fun putSecret(service: String, secret: String, space: String = ""): Long = synchronized(lock) {
        val root = readRoot()
        val version = nextVersion(root)
        val allSpaces = root.optJSONObject(FIELD_SECRETS_BY_SPACE) ?: JSONObject()
        val spaceObj = allSpaces.optJSONObject(space) ?: JSONObject()
        spaceObj.put(service, JSONObject().put("value", secret).put("version", version))
        allSpaces.put(space, spaceObj)
        root.put(FIELD_SECRETS_BY_SPACE, allSpaces)
        writeRoot(root)
        version
    }

    fun getSecretRecord(service: String, space: String = ""): SecretRecord? = synchronized(lock) {
        val spaceObj = readRoot().optJSONObject(FIELD_SECRETS_BY_SPACE)?.optJSONObject(space) ?: return null
        val entry = spaceObj.optJSONObject(service) ?: return null
        val value = entry.optString("value", "")
        val version = entry.optLong("version", 0L)
        if (value.isEmpty()) null else SecretRecord(value, version)
    }

    fun getSecret(service: String, space: String = ""): String? = getSecretRecord(service, space)?.value

    fun removeSecret(service: String, space: String = "") = synchronized(lock) {
        val root = readRoot()
        val allSpaces = root.optJSONObject(FIELD_SECRETS_BY_SPACE) ?: return
        val spaceObj = allSpaces.optJSONObject(space) ?: return
        spaceObj.remove(service)
        allSpaces.put(space, spaceObj)
        root.put(FIELD_SECRETS_BY_SPACE, allSpaces)
        writeRoot(root)
    }

    fun hasSecret(service: String, space: String = ""): Boolean = getSecretRecord(service, space) != null

    fun putSession(server: String, accountId: String, token: String, space: String = ""): Long = synchronized(lock) {
        val normalized = server.trimEnd('/')
        val root = readRoot()
        val version = nextVersion(root)
        val allSpaces = root.optJSONObject(FIELD_SESSIONS_BY_SPACE) ?: JSONObject()
        val spaceObj = allSpaces.optJSONObject(space) ?: JSONObject()
        spaceObj.put(
            normalized,
            JSONObject()
                .put("accountId", accountId)
                .put("token", token)
                .put("version", version),
        )
        allSpaces.put(space, spaceObj)
        root.put(FIELD_SESSIONS_BY_SPACE, allSpaces)
        writeRoot(root)
        version
    }

    fun getSession(server: String, space: String = ""): SyncSession? = synchronized(lock) {
        val normalized = server.trimEnd('/')
        val spaceObj = readRoot().optJSONObject(FIELD_SESSIONS_BY_SPACE)?.optJSONObject(space) ?: return null
        val entry = spaceObj.optJSONObject(normalized) ?: return null
        val accountId = entry.optString("accountId", "")
        val token = entry.optString("token", "")
        val version = entry.optLong("version", 0L)
        if (accountId.isEmpty() || token.isEmpty()) null else SyncSession(space, normalized, accountId, token, version)
    }

    fun removeSession(server: String, space: String = "") = synchronized(lock) {
        val normalized = server.trimEnd('/')
        val root = readRoot()
        val allSpaces = root.optJSONObject(FIELD_SESSIONS_BY_SPACE) ?: return
        val spaceObj = allSpaces.optJSONObject(space) ?: return
        spaceObj.remove(normalized)
        allSpaces.put(space, spaceObj)
        root.put(FIELD_SESSIONS_BY_SPACE, allSpaces)
        writeRoot(root)
    }
}
