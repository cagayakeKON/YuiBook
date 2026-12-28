package app.yuibook.reader.update

import okhttp3.HttpUrl.Companion.toHttpUrl
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class ReleaseTest {
    private val hash = "ab".repeat(32)
    private val name = "YuiBook-1.0.10.apk"
    private fun metadata() = JSONObject().put("schemaVersion",1).put("versionName","1.0.10")
        .put("versionCode",11).put("packageName",APP_ID).put("apkName",name).put("sizeBytes",1234).put("sha256",hash)
    private fun asset(file:String) = JSONObject().put("name",file).put("size",1234).put("state","uploaded")
        .put("digest","sha256:$hash").put("browser_download_url","https://github.com/cagayakeKON/YuiBook/releases/download/v1.0.10/$file")
    private fun release() = JSONObject().put("tag_name","v1.0.10").put("prerelease",false).put("draft",false)
        .put("assets",JSONArray().put(asset(name)).put(asset("update.json")))

    @Test fun requiresUniqueOfficialAssets() {
        assertNull(storedRelease("{"))
        assertNull(storedRelease(metadata().put("packageName","app.yuibook.reader.e2e").toString()))
        assertEquals(11L,storedRelease(metadata().toString())?.code)
        assertEquals("11-$hash",validateAssets(release(),metadata()).target)
        for (bad in listOf(release().put("draft",true), release().put("prerelease",true),
            release().put("tag_name","v1.0.11"), release().apply { getJSONArray("assets").put(asset(name)) },
            release().apply { getJSONArray("assets").remove(0) },
            release().apply { getJSONArray("assets").getJSONObject(0).put("browser_download_url","https://example.org/app.apk") })) {
            assertTrue(runCatching { validateAssets(bad,metadata()) }.isFailure)
        }
        for ((key, value) in mapOf("sizeBytes" to 1235, "sha256" to "a".repeat(64), "versionCode" to 0,
            "packageName" to "app.example", "apkName" to "../$name", "versionName" to "1.0.x")) {
            assertTrue(runCatching { validateAssets(release(),metadata().put(key,value)) }.isFailure)
        }
    }

    @Test fun redirectsAndMetering() {
        assertTrue(allowedHost("https://release-assets.githubusercontent.com/a".toHttpUrl()))
        for (url in listOf("https://github.com.example.org","http://github.com","https://github.com:8080","https://x@github.com")) {
            assertFalse(allowedHost(url.toHttpUrl()))
        }
        for (wifi in listOf(true,false)) for(unmetered in listOf(true,false)){
            assertEquals(wifi && unmetered,wifiAllowed(wifi,unmetered,false))
            assertTrue(wifiAllowed(wifi,unmetered,true))
        }
    }

    @Test fun onlyAppendIdenticalStrongRanges(){
        val tag = "\"known\""
        assertTrue(validPartial(22,100,tag,tag,"bytes 22-99/100",78))
        assertFalse(validPartial(22,100,tag,tag,"bytes 0-99/100",100))
        assertFalse(validPartial(22,100,tag,tag,"bytes 22-99/100",77))
        assertFalse(validPartial(22,100,tag,null,"bytes 22-99/100",78))
        assertFalse(validPartial(22,100,tag,"other","bytes 22-99/100",78))
    }
}
