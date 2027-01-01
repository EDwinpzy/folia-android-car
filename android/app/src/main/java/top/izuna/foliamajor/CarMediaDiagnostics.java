package top.izuna.foliamajor;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Build;
import android.os.SystemClock;
import android.content.pm.PackageInfo;
import java.util.ArrayDeque;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

// Collects the package-manager view of music entry points and uploads a bounded report on request.
final class CarMediaDiagnostics {
    private static final int MAX_ENTRIES = 80;
    private static final String BROWSER_ACTION = "android.media.browse.MediaBrowserService";

    private static final String CENTER = "com.byd.mediacenter";
    private static final ArrayDeque<Event> recent = new ArrayDeque<>();

    private static final class Event {
        final long time = SystemClock.elapsedRealtime();
        final String kind;
        final String source;

        Event(String kind, String source) {
            this.kind = kind;
            this.source = source;
        }
    }

    // Classify callers locally. Never retain raw controller names or command arguments.
    static synchronized void record(String kind, String pkg) {
        String source = CENTER.equals(pkg) ? "byd" : "com.android.systemui".equals(pkg)
            ? "systemUI" : pkg == null ? "unknown" : "other";
        if (recent.size() >= 32) recent.removeFirst();
        recent.addLast(new Event(kind, source));
    }

    static synchronized JSONArray snapshot() {
        long now = SystemClock.elapsedRealtime();
        JSONArray events = new JSONArray();
        for (Event event : recent) {
            long age = (now - event.time) / 1000;
            if (age <= 900) events.put(new JSONArray().put(age).put(event.kind).put(event.source));
        }
        return events;
    }

    // Resolve standard intents without starting, binding or sending anything to the OEM app.
    private static JSONObject center(PackageManager pm) throws JSONException {
        JSONObject info = new JSONObject();
        try {
            PackageInfo pkg = pm.getPackageInfo(CENTER, 0);
            info.put("version", clean(pkg.versionName, 80));
            info.put("code", String.valueOf(Build.VERSION.SDK_INT >= 28 ? pkg.getLongVersionCode() : pkg.versionCode));
            JSONArray interfaces = new JSONArray();
            info.put("interfaces", interfaces);
            Intent[] probes = {
                new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_MUSIC),
                new Intent("android.intent.action.MUSIC_PLAYER"),
                new Intent("android.media.action.MEDIA_PLAY_FROM_SEARCH"),
                new Intent(Intent.ACTION_VIEW).setDataAndType(android.net.Uri.parse("content://media/external/audio/media/1"), "audio/mpeg"),
                new Intent(BROWSER_ACTION),
                new Intent(Intent.ACTION_MEDIA_BUTTON)
            };
            String[] names = {"music", "player", "search", "viewAudio", "browser", "mediaButton"};
            JSONArray failed = new JSONArray();
            for (int i = 0; i < probes.length; i++) {
                try {
                    Intent intent = probes[i].setPackage(CENTER);
                    List<ResolveInfo> matches = i == 4 ? pm.queryIntentServices(intent, 0)
                        : i == 5 ? pm.queryBroadcastReceivers(intent, 0) : pm.queryIntentActivities(intent, 0);
                    for (ResolveInfo match : matches) {
                        android.content.pm.ComponentInfo component = i == 4 ? match.serviceInfo : match.activityInfo;
                        if (component != null && component.exported && CENTER.equals(component.packageName)) {
                            interfaces.put(names[i]);
                            break;
                        }
                    }
                } catch (RuntimeException restricted) {
                    failed.put(names[i]);
                }
            }
            info.put("failed", failed);
            info.put("status", "ok");
        } catch (PackageManager.NameNotFoundException | RuntimeException unavailable) {
            return new JSONObject().put("status", "unavailable");
        }
        return info;
    }

    private static String clean(CharSequence value, int limit) {
        if (value == null) return "";
        String text = value.toString().replaceAll("\\p{Cntrl}", " ").trim();
        return text.length() > limit ? text.substring(0, limit) : text;
    }

    private static boolean systemApp(ApplicationInfo info) {
        return info != null && (info.flags & (ApplicationInfo.FLAG_SYSTEM | ApplicationInfo.FLAG_UPDATED_SYSTEM_APP)) != 0;
    }

    private static JSONObject entry(String pkg, String name, ApplicationInfo app, CharSequence label)
        throws JSONException {
        JSONObject item = new JSONObject();
        item.put("packageName", clean(pkg, 200));
        item.put("component", clean(name, 300));
        item.put("label", clean(label, 100));
        item.put("system", systemApp(app));
        return item;
    }

    private static JSONArray entries(Map<String, JSONObject> values) {
        JSONArray result = new JSONArray();
        for (JSONObject item : values.values()) {
            if (result.length() == MAX_ENTRIES) break;
            result.put(item);
        }
        return result;
    }

    static JSONObject collect(Context context, JSONObject state) throws JSONException {
        PackageManager pm = context.getPackageManager();
        JSONObject report = new JSONObject();
        report.put("schemaVersion", 2);
        report.put("center", center(pm));
        report.put("events", state.getJSONArray("events"));
        try {
            report.put("appVersion", clean(pm.getPackageInfo(context.getPackageName(), 0).versionName, 80));
        } catch (PackageManager.NameNotFoundException ignored) {
            report.put("appVersion", "");
        }
        JSONObject device = new JSONObject();
        device.put("manufacturer", clean(Build.MANUFACTURER, 80));
        device.put("model", clean(Build.MODEL, 100));
        device.put("androidRelease", clean(Build.VERSION.RELEASE, 80));
        device.put("sdk", Build.VERSION.SDK_INT);
        device.put("build", clean(Build.DISPLAY, 120));
        report.put("device", device);

        Intent music = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_MUSIC);
        Map<String, JSONObject> apps = new TreeMap<>();
        try {
            List<ResolveInfo> matches = pm.queryIntentActivities(music, 0);
            for (ResolveInfo match : matches) {
                if (match.activityInfo == null) continue;
                String pkg = match.activityInfo.packageName;
                String name = match.activityInfo.name;
                apps.put(pkg + "/" + name, entry(pkg, name, match.activityInfo.applicationInfo, match.loadLabel(pm)));
            }
            report.put("musicQuery", apps.size() > MAX_ENTRIES ? "truncated" : "ok");
        } catch (RuntimeException unavailable) {
            report.put("musicQuery", "unavailable");
        }
        report.put("musicApps", entries(apps));
        try {
            ResolveInfo resolved = pm.resolveActivity(music, PackageManager.MATCH_DEFAULT_ONLY);
            if (resolved == null || resolved.activityInfo == null) {
                report.put("defaultMusic", "unavailable");
            } else if ("android".equals(resolved.activityInfo.packageName)
                && (resolved.activityInfo.name.endsWith(".ResolverActivity")
                    || resolved.activityInfo.name.endsWith(".ChooserActivity"))) {
                report.put("defaultMusic", "chooser");
            } else {
                report.put("defaultMusic", clean(resolved.activityInfo.packageName + "/" + resolved.activityInfo.name, 500));
            }
        } catch (RuntimeException unavailable) {
            report.put("defaultMusic", "unavailable");
        }

        Map<String, JSONObject> services = new TreeMap<>();
        try {
            for (ResolveInfo match : pm.queryIntentServices(new Intent(BROWSER_ACTION), 0)) {
                if (match.serviceInfo == null) continue;
                String pkg = match.serviceInfo.packageName;
                String name = match.serviceInfo.name;
                JSONObject item = entry(pkg, name, match.serviceInfo.applicationInfo, match.loadLabel(pm));
                item.put("exported", match.serviceInfo.exported);
                item.put("permission", clean(match.serviceInfo.permission, 200));
                services.put(pkg + "/" + name, item);
            }
            report.put("browserQuery", services.size() > MAX_ENTRIES ? "truncated" : "ok");
        } catch (RuntimeException unavailable) {
            report.put("browserQuery", "unavailable");
        }
        report.put("browserServices", entries(services));
        report.put("browserClients", state.optJSONArray("browserClients"));
        report.put("foliaSession", state.optString("foliaSession", "foregroundPlayback=false"));
        return report;
    }

    static final class UploadResult {
        final String status;
        final String reportId;

        UploadResult(String status, String reportId) {
            this.status = status;
            this.reportId = reportId;
        }
    }

    // A successful HTTP response must contain the receipt issued after cloud storage succeeds.
    static UploadResult upload(Context context, JSONObject report) {
        String endpoint = context.getString(R.string.car_media_diagnostics_endpoint).trim();
        if (endpoint.isEmpty()) return new UploadResult("unconfigured", "");
        UploadResult failed = new UploadResult("failed", "");
        HttpURLConnection connection = null;
        try {
            URL url = new URL(endpoint);
            if (!"https".equalsIgnoreCase(url.getProtocol())) return failed;
            connection = (HttpURLConnection) url.openConnection();
            connection.setRequestMethod("POST");
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(15000);
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            byte[] body = report.toString().getBytes(StandardCharsets.UTF_8);
            connection.setFixedLengthStreamingMode(body.length);
            try (OutputStream output = connection.getOutputStream()) {
                output.write(body);
            }
            if (connection.getResponseCode() < 200 || connection.getResponseCode() >= 300) return failed;
            StringBuilder response = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                connection.getInputStream(), StandardCharsets.UTF_8))) {
                char[] buffer = new char[256];
                int count;
                while ((count = reader.read(buffer)) != -1) {
                    if (response.length() + count > 2048) return failed;
                    response.append(buffer, 0, count);
                }
            }
            JSONObject receipt = new JSONObject(response.toString());
            String reportId = receipt.optString("reportId");
            if (!receipt.optBoolean("ok") || !reportId.matches(
                "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")) return failed;
            return new UploadResult("uploaded", reportId);
        } catch (Exception unavailable) {
            return failed;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
}
