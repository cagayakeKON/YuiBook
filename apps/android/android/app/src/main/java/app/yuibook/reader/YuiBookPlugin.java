package app.yuibook.reader;

import android.content.ContentResolver;
import android.content.Intent;
import android.content.ContentValues;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.webkit.WebView;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.PickVisualMediaRequest;
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia;
import com.getcapacitor.JSArray;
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
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

@CapacitorPlugin(name = "YuiBook")
public class YuiBookPlugin extends Plugin implements TextToSpeech.OnInitListener {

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

    private TextToSpeech tts;
    private volatile boolean ttsReady = false;
    private volatile String activeUtteranceId = null;

    @Override
    public void load() {
        super.load();
        initTts();
    }

    private synchronized void initTts() {
        if (tts != null) return;
        try {
            tts = new TextToSpeech(getContext().getApplicationContext(), this);
            tts.setOnUtteranceProgressListener(
                new UtteranceProgressListener() {
                    @Override
                    public void onStart(String utteranceId) {
                        if (!utteranceId.equals(activeUtteranceId)) return;
                        JSObject data = new JSObject();
                        data.put("type", "start");
                        data.put("id", utteranceId);
                        notifyListeners("speechEvent", data);
                    }

                    @Override
                    public void onDone(String utteranceId) {
                        if (!utteranceId.equals(activeUtteranceId)) return;
                        JSObject data = new JSObject();
                        data.put("type", "end");
                        data.put("id", utteranceId);
                        notifyListeners("speechEvent", data);
                    }

                    @Override
                    @Deprecated
                    public void onError(String utteranceId) {
                        onError(utteranceId, TextToSpeech.ERROR);
                    }

                    @Override
                    public void onError(String utteranceId, int errorCode) {
                        if (!utteranceId.equals(activeUtteranceId)) return;
                        JSObject data = new JSObject();
                        data.put("type", "error");
                        data.put("id", utteranceId);
                        data.put("reason", "tts-" + errorCode);
                        notifyListeners("speechEvent", data);
                    }
                }
            );
        } catch (Exception ignored) {
            ttsReady = false;
        }
    }

    @Override
    public void onInit(int status) {
        ttsReady = (status == TextToSpeech.SUCCESS);
        JSObject data = new JSObject();
        data.put("ready", ttsReady);
        notifyListeners("voicesChanged", data);
    }

    @Override
    protected void handleOnDestroy() {
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception ignored) {}
            tts = null;
            ttsReady = false;
        }
        super.handleOnDestroy();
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
        } catch (Exception ignored) {
            ret.put("appVersion", "");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void getVoices(PluginCall call) {
        JSArray list = new JSArray();
        if (tts != null && ttsReady) {
            try {
                Set<Voice> voices = tts.getVoices();
                if (voices != null) {
                    for (Voice v : voices) {
                        if (v == null || v.getLocale() == null) continue;
                        JSObject item = new JSObject();
                        item.put("name", v.getName());
                        item.put("lang", v.getLocale().toLanguageTag());
                        list.put(item);
                    }
                }
            } catch (Exception ignored) {}
        }
        JSObject ret = new JSObject();
        ret.put("ready", ttsReady);
        ret.put("voices", list);
        call.resolve(ret);
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        String lang = call.getString("lang", "en");
        Double rateVal = call.getDouble("rate", 1.0);
        float rate = rateVal != null ? rateVal.floatValue() : 1.0f;

        if (tts == null || !ttsReady || text == null || text.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            call.resolve(ret);
            return;
        }

        Locale locale = Locale.forLanguageTag(lang.replace('_', '-'));
        int langStatus = tts.setLanguage(locale);
        if (langStatus == TextToSpeech.LANG_MISSING_DATA || langStatus == TextToSpeech.LANG_NOT_SUPPORTED) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("reason", "language-unavailable");
            call.resolve(ret);
            return;
        }

        tts.setSpeechRate(Math.max(0.25f, Math.min(3.0f, rate)));
        String id = UUID.randomUUID().toString();
        activeUtteranceId = id;
        int queued = tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, id);
        JSObject ret = new JSObject();
        ret.put("started", queued == TextToSpeech.SUCCESS);
        ret.put("id", id);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopSpeech(PluginCall call) {
        activeUtteranceId = null;
        if (tts != null) {
            try {
                tts.stop();
            } catch (Exception ignored) {}
        }
        call.resolve();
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
