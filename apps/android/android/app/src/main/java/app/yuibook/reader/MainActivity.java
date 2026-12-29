package app.yuibook.reader;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.KeyEvent;
import app.yuibook.reader.player.YuiBookPlaybackService;
import android.webkit.CookieManager;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.activity.EdgeToEdge;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import app.yuibook.reader.audio.AudioPlugin;
import app.yuibook.reader.notify.NotifyManager;
import app.yuibook.reader.notify.NotifyPlugin;
import app.yuibook.reader.player.PlayerPlugin;
import app.yuibook.reader.requests.AiQueuePlugin;
import app.yuibook.reader.transfer.TransferPlugin;
import app.yuibook.reader.vault.VaultPlugin;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.JSObject;
import java.util.Locale;

public class MainActivity extends BridgeActivity {

    private static final int MIN_WEBVIEW_MAJOR = 123;

    private volatile int lastSystemTop = 0;
    private int lastCutoutTop = 0;
    private volatile int lastSystemBottom = 0;
    private volatile int lastSystemLeft = 0;
    private volatile int lastSystemRight = 0;
    private volatile int lastImeBottom = 0;
    private volatile boolean lastImeVisible = false;
    private volatile Boolean explicitDarkBars = null;

    private final ReaderVolumeKeys volumeKeys = new ReaderVolumeKeys();
    private YuiBookPlugin readerPlugin;
    private long readerSession;

    private final Handler volumeHandler = new Handler(Looper.getMainLooper());
    private final Runnable repeatTurn = this::repeatTurn;

    private boolean canTurn() {
        int width = getResources().getConfiguration().smallestScreenWidthDp;
        return readerPlugin != null && width > 0 && width < 600 && hasWindowFocus() &&
            !lastImeVisible && !YuiBookPlaybackService.ownsVolume();
    }

    private void stopTurns() {
        volumeHandler.removeCallbacks(repeatTurn);
        volumeKeys.stop();
    }

    void turnHandled(long session, long ticket) {
        if (session != readerSession) return;
        long delay = volumeKeys.acknowledge(ticket, SystemClock.uptimeMillis());
        if (delay >= 0) volumeHandler.postDelayed(repeatTurn, delay);
    }

    private void repeatTurn() {
        int delta = volumeKeys.direction();
        if (delta == 0 || !canTurn()) {
            stopTurns();
            return;
        }
        readerPlugin.turnPage(readerSession, delta, volumeKeys.advance(SystemClock.uptimeMillis()));
    }

    void setReaderVolume(long session, boolean enabled, YuiBookPlugin plugin) {
        if (!enabled && readerSession != session) return;
        if (!enabled || readerSession != session) stopTurns();
        readerSession = session;
        readerPlugin = enabled ? plugin : null;
    }

    @Override
    public void onPause() {
        stopTurns();
        readerPlugin = null;
        super.onPause();
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        boolean minus = event.getKeyCode() == KeyEvent.KEYCODE_VOLUME_DOWN;
        if (!minus && event.getKeyCode() != KeyEvent.KEYCODE_VOLUME_UP) return super.dispatchKeyEvent(event);
        if (event.getAction() == KeyEvent.ACTION_UP) {
            if (volumeKeys.up(minus)) {
                if (volumeKeys.direction() == 0) volumeHandler.removeCallbacks(repeatTurn);
                return true;
            }
        } else if (event.getAction() == KeyEvent.ACTION_DOWN) {
            boolean enabled = !event.isCanceled() && canTurn();
            if (!enabled) stopTurns();
            int delta = volumeKeys.down(minus, event.getRepeatCount() > 0, enabled);
            if (delta != ReaderVolumeKeys.SYSTEM) {
                if (delta != 0 && readerPlugin != null) {
                    stopTurns();
                    readerPlugin.turnPage(readerSession, delta, volumeKeys.start(delta, SystemClock.uptimeMillis()));
                }
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // BridgeActivity 会把初始 Intent 再交给插件。恢复旧任务时不重放文件或通知点击。
        String action = getIntent().getAction();
        if (savedInstanceState != null && (Intent.ACTION_VIEW.equals(action) || NotifyManager.ACTION_OPEN_JOBS.equals(action))) {
            setIntent(new Intent(Intent.ACTION_MAIN));
        }
        registerPlugin(OpenFilePlugin.class);
        registerPlugin(YuiBookPlugin.class);
        registerPlugin(app.yuibook.reader.update.UpdatePlugin.class);
        registerPlugin(VaultPlugin.class);
        registerPlugin(NotifyPlugin.class);
        registerPlugin(PlayerPlugin.class);
        registerPlugin(AudioPlugin.class);
        registerPlugin(TransferPlugin.class);
        registerPlugin(AiQueuePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);

        int webViewMajor = readWebViewMajorVersion();
        if (webViewMajor > 0 && webViewMajor < MIN_WEBVIEW_MAJOR) {
            showWebViewUpgradeNotice(webViewMajor);
            return;
        }

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);
            boolean systemDark =
                (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
            applySystemBarAppearance(systemDark, null);

            View content = findViewById(android.R.id.content);
            if (content != null) {
                ViewCompat.setOnApplyWindowInsetsListener(content, (v, windowInsets) -> {
                    Insets bars = windowInsets.getInsets(
                        WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                    );
                    Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                    boolean imeVisible = windowInsets.isVisible(WindowInsetsCompat.Type.ime()) && ime.bottom > 0;

                    lastSystemTop = bars.top;
                    lastCutoutTop = windowInsets.getInsets(WindowInsetsCompat.Type.displayCutout()).top;
                    lastSystemBottom = bars.bottom;
                    lastSystemLeft = bars.left;
                    lastSystemRight = bars.right;
                    lastImeBottom = imeVisible ? ime.bottom : 0;
                    lastImeVisible = imeVisible;

                    // Single-owner IME handling: only android.R.id.content reserves IME bottom space
                    // (Capacitor SystemBars insetsHandling is disabled in capacitor.config.ts).
                    // Top/left/right/bottom system bars are NOT padded on content so the WebView
                    // renders edge-to-edge behind status & nav bars, while CSS safe-area vars keep
                    // interactive elements clear of cutouts and system bars.
                    v.setPadding(0, 0, 0, lastImeBottom);
                    pushSafeAreaToWebView();
                    return WindowInsetsCompat.CONSUMED;
                });
                ViewCompat.requestApplyInsets(content);
            }
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        View content = findViewById(android.R.id.content);
        if (content != null) {
            ViewCompat.requestApplyInsets(content);
        }
        pushSafeAreaToWebView();
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (explicitDarkBars == null) {
            boolean systemDark =
                (newConfig.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
            applySystemBarAppearance(systemDark, null);
        }
        View content = findViewById(android.R.id.content);
        if (content != null) {
            ViewCompat.requestApplyInsets(content);
        }
    }

    private boolean readerImmersive;

    public void setReaderImmersive(boolean hidden) {
        readerImmersive = hidden;
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (hidden) {
            controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            controller.hide(WindowInsetsCompat.Type.systemBars());
        } else {
            controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_DEFAULT);
            controller.show(WindowInsetsCompat.Type.systemBars());
        }
        ViewCompat.requestApplyInsets(findViewById(android.R.id.content));
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (!hasFocus) stopTurns();
        if (hasFocus && readerImmersive) setReaderImmersive(true);
    }

    public void applySystemBarAppearance(boolean dark, String backgroundHex) {
        explicitDarkBars = backgroundHex != null ? dark : null;
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(!dark);
            controller.setAppearanceLightNavigationBars(!dark);
        }
        View content = findViewById(android.R.id.content);
        if (content != null) {
            int fallbackColor = Color.parseColor(dark ? "#131316" : "#FCF8FF");
            if (backgroundHex != null && !backgroundHex.isEmpty()) {
                try {
                    fallbackColor = Color.parseColor(backgroundHex);
                } catch (IllegalArgumentException ignored) {}
            }
            content.setBackgroundColor(fallbackColor);
        }
    }

    public void pushSafeAreaToWebView() {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        WebView webView = getBridge().getWebView();
        float density = Math.max(1f, getResources().getDisplayMetrics().density);
        float topCss = lastSystemTop / density;
        float bottomCss = lastImeVisible ? 0f : (lastSystemBottom / density);
        float leftCss = lastSystemLeft / density;
        float rightCss = lastSystemRight / density;
        String js = String.format(
            Locale.US,
            "(function(){var r=document.documentElement;if(!r)return;"
                + "r.style.setProperty('--safe-top','%.2fpx');"
                + "r.style.setProperty('--cutout-top','%.2fpx');"
                + "r.style.setProperty('--safe-bottom','%.2fpx');"
                + "r.style.setProperty('--safe-left','%.2fpx');"
                + "r.style.setProperty('--safe-right','%.2fpx');"
                + "if(%s){r.dataset.ime='open';}else{delete r.dataset.ime;}"
                + "window.dispatchEvent(new CustomEvent('native-insets',{detail:{imeVisible:%s,imeHeightCss:%.2f,safeTop:%.2f,safeBottom:%.2f}}));"
                + "})();",
            topCss,
            lastCutoutTop / density,
            bottomCss,
            leftCss,
            rightCss,
            lastImeVisible ? "true" : "false",
            lastImeVisible ? "true" : "false",
            lastImeBottom / density,
            topCss,
            bottomCss
        );
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    public JSObject collectLayoutMetrics() {
        float density = Math.max(1f, getResources().getDisplayMetrics().density);
        View decor = getWindow() != null ? getWindow().getDecorView() : null;
        View content = findViewById(android.R.id.content);
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;

        JSObject decorPad = new JSObject();
        decorPad.put("left", decor != null ? decor.getPaddingLeft() : 0);
        decorPad.put("top", decor != null ? decor.getPaddingTop() : 0);
        decorPad.put("right", decor != null ? decor.getPaddingRight() : 0);
        decorPad.put("bottom", decor != null ? decor.getPaddingBottom() : 0);

        JSObject contentPad = new JSObject();
        contentPad.put("left", content != null ? content.getPaddingLeft() : 0);
        contentPad.put("top", content != null ? content.getPaddingTop() : 0);
        contentPad.put("right", content != null ? content.getPaddingRight() : 0);
        contentPad.put("bottom", content != null ? content.getPaddingBottom() : 0);

        JSObject systemBars = new JSObject();
        systemBars.put("left", lastSystemLeft);
        systemBars.put("top", lastSystemTop);
        systemBars.put("right", lastSystemRight);
        systemBars.put("bottom", lastSystemBottom);

        JSObject ret = new JSObject();
        ret.put("density", density);
        ret.put("decorPadding", decorPad);
        ret.put("contentPadding", contentPad);
        ret.put("systemBars", systemBars);
        ret.put("imeBottomPx", lastImeBottom);
        ret.put("imeVisible", lastImeVisible);
        ret.put("safeTopCss", lastSystemTop / density);
        ret.put("safeBottomCss", lastImeVisible ? 0f : (lastSystemBottom / density));
        ret.put("safeLeftCss", lastSystemLeft / density);
        ret.put("safeRightCss", lastSystemRight / density);
        ret.put("webViewWidthPx", webView != null ? webView.getWidth() : 0);
        ret.put("webViewHeightPx", webView != null ? webView.getHeight() : 0);
        ret.put("webViewHeightCss", webView != null ? (webView.getHeight() / density) : 0);
        return ret;
    }

    private int readWebViewMajorVersion() {
        try {
            PackageInfo pkg = WebView.getCurrentWebViewPackage();
            if (pkg == null || pkg.versionName == null) return 0;
            String first = pkg.versionName.split("\\.")[0];
            return Integer.parseInt(first);
        } catch (Exception ignored) {
            return 0;
        }
    }

    private void showWebViewUpgradeNotice(int currentVersion) {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.parseColor("#FCF8FF"));
        int pad = Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, 28, getResources().getDisplayMetrics()));
        root.setPadding(pad, pad, pad, pad);

        boolean zh = "zh".equals(Locale.getDefault().getLanguage());

        TextView title = new TextView(this);
        title.setText(zh ? "需要更新系统 WebView" : "Update Android System WebView");
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        title.setTextColor(Color.parseColor("#1D1B20"));
        title.setGravity(Gravity.CENTER);
        root.addView(title);

        TextView body = new TextView(this);
        body.setText(
            zh
                ? "\nYuiBook 需要 Android System WebView " + MIN_WEBVIEW_MAJOR + " 及以上版本（当前版本：" + currentVersion + "）。\n"
                    + "请先更新系统 WebView 组件后再重新打开应用。"
                : "\nYuiBook requires Android System WebView " + MIN_WEBVIEW_MAJOR + "+ (detected: " + currentVersion + ").\n"
                    + "Please update Android System WebView and reopen the app."
        );
        body.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        body.setTextColor(Color.parseColor("#49454F"));
        body.setGravity(Gravity.CENTER);
        root.addView(body);

        Button btn = new Button(this);
        btn.setText(zh ? "前往更新" : "Update WebView");
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        lp.topMargin = pad;
        btn.setLayoutParams(lp);
        btn.setOnClickListener(v -> {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.google.android.webview")));
            } catch (Exception e) {
                startActivity(
                    new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=com.google.android.webview"))
                );
            }
        });
        root.addView(btn);

        setContentView(root);
    }
}
