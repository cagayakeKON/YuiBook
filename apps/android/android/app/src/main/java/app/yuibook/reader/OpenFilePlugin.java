package app.yuibook.reader;

import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

/** 文件管理器的“打开方式”。冷启动和已在运行的 singleTask 都由 Capacitor 转发到这里。 */
@CapacitorPlugin(name = "OpenFile")
public class OpenFilePlugin extends Plugin {
    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (!Intent.ACTION_VIEW.equals(intent.getAction()) ||
            (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        Uri uri = intent.getData();
        if (uri == null || !ContentResolver.SCHEME_CONTENT.equals(uri.getScheme()) ||
            uri.getAuthority() == null || uri.getAuthority().contains("@") ||
            (getContext().getPackageName() + ".fileprovider").equals(uri.getAuthority())) return;

        // 只查名称和大小，不把整本录音放进桥接消息。监听尚未注册时保留事件。
        String type = intent.getType();
        bridge.execute(() -> notifyListeners("fileOpened", describe(uri, type), true));
    }

    private JSObject describe(Uri uri, String type) {
        JSObject file = new JSObject();
        ContentResolver resolver = getContext().getContentResolver();
        String[] columns = { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE };
        try (Cursor cursor = resolver.query(uri, columns, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int name = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                int size = cursor.getColumnIndex(OpenableColumns.SIZE);
                if (name >= 0 && !cursor.isNull(name)) file.put("name", cursor.getString(name));
                if (size >= 0 && !cursor.isNull(size)) file.put("size", cursor.getLong(size));
            }
        } catch (SecurityException denied) {
            return new JSObject();
        } catch (RuntimeException ignored) {
            // 有的提供方只允许打开流，不提供元数据。
        }
        if (!file.has("name")) file.put("name", uri.getLastPathSegment());
        file.put("type", type);
        file.put("uri", uri.toString());
        return file;
    }
}
