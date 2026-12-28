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
import java.io.File;
import java.io.FileOutputStream;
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

    void turnPage(long session, int delta) {
        JSObject data = new JSObject();
        data.put("session", session);
        data.put("delta", delta);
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
        String content = call.getString("content", "");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        if (rawName == null || rawName.trim().isEmpty()) {
            rawName = "yuibook-export.txt";
        }
        String safeName = rawName.replaceAll("[\\\\/:*?\"<>|]", "_");
        byte[] bytes = (content != null ? content : "").getBytes(StandardCharsets.UTF_8);

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = getContext().getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/YuiBook");
                values.put(MediaStore.Downloads.IS_PENDING, 1);
                Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) {
                    call.reject("Failed to create download entry");
                    return;
                }
                try (OutputStream out = resolver.openOutputStream(uri)) {
                    if (out == null) {
                        call.reject("Failed to open output stream");
                        return;
                    }
                    out.write(bytes);
                }
                ContentValues ready = new ContentValues();
                ready.put(MediaStore.Downloads.IS_PENDING, 0);
                resolver.update(uri, ready, null, null);
                JSObject ret = new JSObject();
                ret.put("saved", true);
                ret.put("fileName", safeName);
                ret.put("uri", uri.toString());
                call.resolve(ret);
            } else {
                File dir = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (dir == null) dir = getContext().getFilesDir();
                if (!dir.exists()) dir.mkdirs();
                File outFile = new File(dir, safeName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                }
                JSObject ret = new JSObject();
                ret.put("saved", true);
                ret.put("fileName", safeName);
                ret.put("uri", Uri.fromFile(outFile).toString());
                call.resolve(ret);
            }
        } catch (Exception e) {
            call.reject("Failed to save file", e);
        }
    }
}
