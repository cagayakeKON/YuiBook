package app.yuibook.reader;

import android.content.ContentResolver;
import android.content.Intent;
import android.content.ContentValues;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.webkit.WebView;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.PickVisualMediaRequest;
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "YuiBook")
public class YuiBookPlugin extends Plugin {

    // 单选系统照片，旧设备由 AndroidX 回退到系统文档选择器。只临时读取用户选中的 URI。
    @PluginMethod
    public void pickLookupImage(PluginCall call) {
        try {
            PickVisualMediaRequest request = new PickVisualMediaRequest.Builder()
                .setMediaType(PickVisualMedia.ImageOnly.INSTANCE)
                .build();
            Intent intent = new PickVisualMedia().createIntent(getContext(), request);
            startActivityForResult(call, intent, "lookupImagePicked");
        } catch (RuntimeException error) {
            call.reject("Image picker unavailable", error);
        }
    }

    @ActivityCallback
    private void lookupImagePicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = new PickVisualMedia().parseResult(result.getResultCode(), result.getData());
        if (uri == null) {
            call.resolve(new JSObject());
        } else if (ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) {
            JSObject selected = new JSObject();
            selected.put("uri", uri.toString());
            call.resolve(selected);
        } else {
            call.reject("Invalid image URI");
        }
    }

    @PluginMethod
    public void getInfo(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("sdkInt", Build.VERSION.SDK_INT);
        PackageInfo webView = WebView.getCurrentWebViewPackage();
        ret.put("webViewVersion", webView != null && webView.versionName != null ? webView.versionName : "");
        try {
            PackageInfo pkg = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            ret.put("appVersion", pkg.versionName != null ? pkg.versionName : "");
            ret.put("versionCode", androidx.core.content.pm.PackageInfoCompat.getLongVersionCode(pkg));
        } catch (Exception ignored) {
            ret.put("appVersion", "");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void setReaderVolume(PluginCall call) {
        if (!(getActivity() instanceof MainActivity)) {
            call.reject("Reader activity unavailable");
            return;
        }
        MainActivity activity = (MainActivity) getActivity();
        long session = call.getLong("session", 0L);
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        activity.runOnUiThread(() -> {
            activity.setReaderVolume(session, enabled, this);
            call.resolve();
        });
    }

    @PluginMethod
    public void readerTurnHandled(PluginCall call) {
        if (getActivity() instanceof MainActivity activity) {
            long session = call.getLong("session", 0L);
            // Android JSON stores small tickets as Integer, which PluginCall.getLong ignores.
            long ticket = call.getData().optLong("ticket", -1L);
            activity.runOnUiThread(() -> activity.turnHandled(session, ticket));
        }
        call.resolve();
    }

    void turnPage(long session, int delta, long ticket) {
        JSObject data = new JSObject();
        data.put("session", session);
        data.put("delta", delta);
        data.put("ticket", ticket);
        notifyListeners("readerTurn", data);
    }

    @PluginMethod
    public void getLayoutMetrics(PluginCall call) {
        if (getActivity() instanceof MainActivity) {
            MainActivity activity = (MainActivity) getActivity();
            activity.runOnUiThread(() -> {
                activity.pushSafeAreaToWebView();
                call.resolve(activity.collectLayoutMetrics());
            });
            return;
        }
        call.resolve(new JSObject());
    }

    @PluginMethod
    public void setReaderImmersive(PluginCall call) {
        boolean hidden = Boolean.TRUE.equals(call.getBoolean("hidden", false));
        if (getActivity() instanceof MainActivity activity) {
            activity.runOnUiThread(() -> {
                activity.setReaderImmersive(hidden);
                call.resolve();
            });
        } else {
            call.resolve();
        }
    }

    @PluginMethod
    public void setSystemBarStyle(PluginCall call) {
        boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", false));
        String background = call.getString("background");
        if (getActivity() instanceof MainActivity) {
            MainActivity activity = (MainActivity) getActivity();
            activity.runOnUiThread(() -> {
                activity.applySystemBarAppearance(dark, background);
                call.resolve();
            });
            return;
        }
        call.resolve();
    }

    @PluginMethod
    public void saveFile(PluginCall call) {
        String rawName = call.getString("name", "yuibook-export.txt");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        if (rawName == null || rawName.trim().isEmpty()) {
            rawName = "yuibook-export.txt";
        }
        String safeName = rawName.replaceAll("[\\\\/:*?\"<>|]", "_");
        if (safeName.endsWith(".lrc")) {
            String type = android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension("lrc");
            mimeType = type != null ? type : "application/octet-stream";
        }
        try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(mimeType)
                    .putExtra(Intent.EXTRA_TITLE, safeName);
                startActivityForResult(call, intent, "exportPicked");
                return;
            }
            ContentResolver resolver = getContext().getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
            values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
            values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            values.put(MediaStore.Downloads.IS_PENDING, 1);
            Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new IOException("Cannot create download");
            try {
                writeExport(call, uri);
                ContentValues ready = new ContentValues();
                ready.put(MediaStore.Downloads.IS_PENDING, 0);
                if (resolver.update(uri, ready, null, null) != 1) throw new IOException("Cannot publish download");
            } catch (Exception error) {
                resolver.delete(uri, null, null);
                throw error;
            }
            resolveExport(call, uri, safeName, true);
        } catch (Exception e) {
            call.reject("Failed to save file", e);
        }
    }

    @ActivityCallback
    private void exportPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != android.app.Activity.RESULT_OK) {
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }
        try {
            Uri uri = result.getData() == null ? null : result.getData().getData();
            if (uri == null) throw new IOException("No destination");
            writeExport(call, uri);
            resolveExport(call, uri, call.getString("name"), false);
        } catch (Exception error) {
            call.reject("Failed to save file", error);
        }
    }

    private void writeExport(PluginCall call, Uri uri) throws IOException {
        try (OutputStream out = getContext().getContentResolver().openOutputStream(uri)) {
            if (out == null) throw new IOException("Cannot open destination");
            out.write(call.getString("content", "").getBytes(StandardCharsets.UTF_8));
        }
    }

    private void resolveExport(PluginCall call, Uri uri, String name, boolean downloaded) {
        String column = android.provider.OpenableColumns.DISPLAY_NAME;
        try (android.database.Cursor cursor = getContext().getContentResolver().query(uri, new String[]{column}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && !cursor.isNull(0)) name = cursor.getString(0);
        } catch (RuntimeException ignored) {
            // Some document providers allow writing but cannot return the display name.
        }
        JSObject ret = new JSObject();
        ret.put("saved", true);
        ret.put("fileName", name);
        ret.put("downloaded", downloaded);
        ret.put("uri", uri.toString());
        call.resolve(ret);
    }
}
