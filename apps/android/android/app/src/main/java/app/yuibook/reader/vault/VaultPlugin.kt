package app.yuibook.reader.vault

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * 按数据空间隔离的凭据写入镜像插件：仅允许写入、删除与查询是否存在/版本，不向 WebView 暴露明文读取接口。
 */
@CapacitorPlugin(name = "YuiBookVault")
class VaultPlugin : Plugin() {

    private val vault: SecureVault get() = SecureVault.getInstance(context)

    @PluginMethod
    fun putSecret(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val service = call.getString("service")?.trim().orEmpty()
        val secret = call.getString("secret").orEmpty()
        if (service.isEmpty() || secret.isEmpty()) {
            call.reject("service and secret are required")
            return
        }
        try {
            val version = vault.putSecret(service, secret, space)
            call.resolve(JSObject().put("ok", true).put("version", version))
        } catch (e: Exception) {
            call.reject("Failed to store secret", e)
        }
    }

    @PluginMethod
    fun removeSecret(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val service = call.getString("service")?.trim().orEmpty()
        try {
            if (service.isNotEmpty()) vault.removeSecret(service, space)
            call.resolve(JSObject().put("ok", true))
        } catch (e: Exception) {
            call.reject("Failed to remove secret", e)
        }
    }

    @PluginMethod
    fun hasSecret(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val service = call.getString("service")?.trim().orEmpty()
        val rec = if (service.isNotEmpty()) vault.getSecretRecord(service, space) else null
        call.resolve(JSObject().put("has", rec != null).put("version", rec?.version ?: 0L))
    }

    @PluginMethod
    fun putSession(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val server = call.getString("server")?.trim().orEmpty()
        val accountId = call.getString("accountId")?.trim().orEmpty()
        val token = call.getString("token").orEmpty()
        if (server.isEmpty() || accountId.isEmpty() || token.isEmpty()) {
            call.reject("server, accountId and token are required")
            return
        }
        try {
            val version = vault.putSession(server, accountId, token, space)
            call.resolve(JSObject().put("ok", true).put("version", version))
        } catch (e: Exception) {
            call.reject("Failed to store session", e)
        }
    }

    @PluginMethod
    fun removeSession(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val server = call.getString("server")?.trim().orEmpty()
        try {
            if (server.isNotEmpty()) vault.removeSession(server, space)
            call.resolve(JSObject().put("ok", true))
        } catch (e: Exception) {
            call.reject("Failed to remove session", e)
        }
    }

    @PluginMethod
    fun hasSession(call: PluginCall) {
        val space = call.getString("space", "") ?: ""
        val server = call.getString("server")?.trim().orEmpty()
        val sess = if (server.isNotEmpty()) vault.getSession(server, space) else null
        call.resolve(JSObject().put("has", sess != null).put("version", sess?.version ?: 0L))
    }
}
