package top.izuna.foliamajor;

import android.content.Context;
import android.content.SharedPreferences;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

/**
 * Native SharedPreferences mirror for lightweight car WebView settings.
 *
 * Android SharedPreferences survive in-place APK upgrades reliably even if a head-unit WebView
 * fails to flush or resets its localStorage database when the package installer replaces the app.
 */
final class CarSettingsBackupStore {
    private static final String PREFS_NAME = "folia_car_settings_backup";
    private static final String KEY_SNAPSHOT = "snapshot";
    private static final String BRIDGE_NAME = "FoliaCarSettingsBridge";
    static final int MAX_SNAPSHOT_CHARS = 65_536;

    private CarSettingsBackupStore() {}

    /** Accepts only bounded JSON object payloads so arbitrary or oversized data is never persisted. */
    static String sanitizeSnapshotJson(String raw) {
        if (raw == null) return null;
        String trimmed = raw.trim();
        if (trimmed.length() < 2 || trimmed.length() > MAX_SNAPSHOT_CHARS) return null;
        if (trimmed.charAt(0) != '{' || trimmed.charAt(trimmed.length() - 1) != '}') return null;
        return trimmed;
    }

    static String read(Context context) {
        if (context == null) return "{}";
        SharedPreferences prefs = context.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String saved = sanitizeSnapshotJson(prefs.getString(KEY_SNAPSHOT, null));
        return saved != null ? saved : "{}";
    }

    static boolean write(Context context, String rawJson, boolean synchronous) {
        if (context == null) return false;
        String sanitized = sanitizeSnapshotJson(rawJson);
        if (sanitized == null) return false;
        SharedPreferences.Editor editor = context.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_SNAPSHOT, sanitized);
        if (synchronous) {
            return editor.commit();
        }
        editor.apply();
        return true;
    }

    static void flushCookiesQuietly() {
        try {
            CookieManager.getInstance().flush();
        } catch (Throwable ignored) {
            // Some head-unit ROMs may not have initialized CookieManager yet.
        }
    }

    static void attachBridge(Context context, WebView webView) {
        if (context == null || webView == null) return;
        webView.addJavascriptInterface(new Bridge(context.getApplicationContext()), BRIDGE_NAME);
    }

    private static final class Bridge {
        private final Context appContext;

        Bridge(Context appContext) {
            this.appContext = appContext;
        }

        @JavascriptInterface
        public String readSnapshot() {
            return read(appContext);
        }

        @JavascriptInterface
        public boolean writeSnapshot(String json) {
            return write(appContext, json, false);
        }

        @JavascriptInterface
        public boolean flushSnapshot(String json) {
            flushCookiesQuietly();
            return write(appContext, json, true);
        }
    }
}
