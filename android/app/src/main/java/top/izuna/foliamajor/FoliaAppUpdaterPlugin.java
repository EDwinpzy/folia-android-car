package top.izuna.foliamajor;

import android.content.Context;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;

import javax.xml.parsers.DocumentBuilderFactory;
import java.io.StringReader;
import org.xml.sax.InputSource;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * Car APK updater backed by GitHub Releases on EDwinpzy/folia-android-car.
 *
 * Web code never supplies a URL: it asks to check, download the release selected by this plugin,
 * and install that verified file. Verification covers size, GitHub's SHA-256 digest, package name,
 * newer versionCode and an exact signing-certificate match with the running app.
 */
@CapacitorPlugin(name = "FoliaAppUpdater")
public class FoliaAppUpdaterPlugin extends Plugin {
    private static final String TAG = "FoliaAppUpdater";
    private static final String PREFS = "folia_app_updater";
    private static final String KEY_LAST_CHECK = "last_auto_check_at";
    private static final String KEY_SNOOZE_TAG = "snooze_tag";

    private static final OkHttpClient CLIENT = new OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build();

    private static final class Candidate {
        String tag;
        String versionName;
        FoliaAppUpdaterPolicy.Version version;
        String notes = "";
        String assetName = "";
        String downloadUrl = "";
        String sha256 = "";
        long bytes = 0;
    }

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean checking = new AtomicBoolean(false);
    private final AtomicBoolean downloading = new AtomicBoolean(false);
    private volatile Candidate candidate;
    private volatile File verifiedFile;
    private volatile String state = "idle";
    private volatile int percent = 0;
    private volatile String errorMessage = "";
    private volatile boolean awaitingInstallPermission = false;
    private volatile boolean destroyed = false;
    private volatile boolean activityStarted = false;
    private final AtomicBoolean autoCancelled = new AtomicBoolean(false);

    @Override
    public void load() {
        super.load();
        activityStarted = true;
        // Hashing the APK on the main thread can stall cold start; verify asynchronously.
        executor.execute(this::restoreVerifiedFile);
    }

    @Override
    protected void handleOnStart() {
        super.handleOnStart();
        activityStarted = true;
        autoCancelled.set(false);
        String pendingTag = prefs().getString("verified_tag", "");
        if ("ready".equals(state) && !pendingTag.isEmpty()
            && !pendingTag.equals(prefs().getString("last_prompted_tag", ""))) {
            launchInstallerInternal();
        }
    }

    @Override
    protected void handleOnStop() {
        activityStarted = false;
        super.handleOnStop();
    }

    @Override
    protected void handleOnDestroy() {
        destroyed = true;
        executor.shutdownNow();
        super.handleOnDestroy();
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(buildStatus());
    }

    @PluginMethod
    public void checkNow(PluginCall call) {
        boolean manual = call.getBoolean("manual", false);
        long requestedInterval = call.getDouble("intervalMs", 900_000d).longValue();
        long intervalMs = manual ? 0L : Math.max(60_000L, requestedInterval);
        SharedPreferences prefs = prefs();
        long now = System.currentTimeMillis();
        if (!manual && now - prefs.getLong(KEY_LAST_CHECK, 0L) < intervalMs) {
            JSObject status = buildStatus();
            status.put("skipped", true);
            call.resolve(status);
            return;
        }
        if (!checking.compareAndSet(false, true)) {
            call.resolve(buildStatus());
            return;
        }
        executor.execute(() -> {
            try {
                setState("checking", 0, "");
                Candidate found = findLatestCandidate();
                prefs.edit().putLong(KEY_LAST_CHECK, System.currentTimeMillis()).apply();
                candidate = found;
                boolean newer = found != null && isNewerThanInstalled(found);
                if (!newer) {
                    verifiedFile = null;
                    setState("up-to-date", 100, "");
                    emitStatus();
                    call.resolve(buildStatus());
                    return;
                }
                // A previously verified download for the exact release can be reused immediately.
                if (restoreVerifiedFileFor(found)) {
                    setState("ready", 100, "");
                    emitStatus();
                    call.resolve(buildStatus());
                    return;
                }
                setState("available", 0, "");
                emitStatus();
                call.resolve(buildStatus());
            } catch (Exception error) {
                if (destroyed) return;
                String message = error.getMessage() == null ? "Update check failed" : error.getMessage();
                Log.w(TAG, "update check failed", error);
                setState("error", 0, message);
                emitStatus();
                call.resolve(buildStatus());
            } finally {
                checking.set(false);
            }
        });
    }

    /** Download + install pipeline. Re-uses an already verified APK for the same release. */
    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        final boolean automatic = call.getBoolean("auto", false);
        if (!automatic) autoCancelled.set(false);
        Candidate target = candidate;
        if (target == null || !isNewerThanInstalled(target) || target.sha256.isEmpty()) {
            setState(target != null ? "up-to-date" : "idle", 0, "");
            emitStatus();
            call.resolve(buildStatus());
            return;
        }
        if (!downloading.compareAndSet(false, true)) {
            call.resolve(buildStatus());
            return;
        }
        final Candidate requested = target;
        executor.execute(() -> {
            try {
                File existing = restoreVerifiedFileFor(requested) ? verifiedFile : null;
                if (existing == null) {
                    clearStalePackages(requested.tag);
                    File downloaded = downloadCandidate(requested);
                    verifyApk(downloaded, requested);
                    verifiedFile = downloaded;
                    persistVerifiedFile(requested);
                }
                setState("ready", 100, "");
                emitStatus();
                if (automatic) {
                    if (autoCancelled.get() || destroyed || !activityStarted) {
                        // Foreground handleOnStart() opens the installer when the user returns with auto enabled.
                    } else if (!requested.tag.equals(prefs().getString("last_prompted_tag", ""))) {
                        launchInstallerInternal();
                    }
                } else if (!destroyed) {
                    launchInstallerInternal();
                }
                call.resolve(buildStatus());
            } catch (Exception error) {
                if (destroyed) return;
                String message = error.getMessage() == null ? "Download failed" : error.getMessage();
                Log.w(TAG, "download/install failed", error);
                setState("error", 0, message);
                emitStatus();
                JSObject status = buildStatus();
                status.put("failed", true);
                call.resolve(status);
            } finally {
                downloading.set(false);
            }
        });
    }

    @PluginMethod
    public void openInstaller(PluginCall call) {
        if (verifiedFile == null || !verifiedFile.isFile()) {
            setState("idle", 0, "");
            emitStatus();
            call.resolve(buildStatus());
            return;
        }
        executor.execute(() -> {
            try {
                Candidate expected = candidate;
                if (expected == null) throw new IOException("No candidate metadata");
                // Re-verify right before opening the installer (TOCTOU guard).
                verifyApk(verifiedFile, expected);
                if (!isNewerThanInstalled(expected)) throw new IOException("Already up to date");
                launchInstallerInternal();
                call.resolve(buildStatus());
            } catch (Exception error) {
                Log.w(TAG, "installer verification failed", error);
                setState("error", 0, "安装包校验未通过，请重新下载");
                emitStatus();
                call.resolve(buildStatus());
            }
        });
    }

    /** Frontend reports whether auto-update is currently enabled by the user. */
    @PluginMethod
    public void setAutoEnabled(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", true);
        autoCancelled.set(!enabled);
        call.resolve();
    }

    /** Dismiss a single release version so auto-check can remind on the next version instead. */
    @PluginMethod
    public void snoozeRelease(PluginCall call) {
        String tag = call.getString("tag", "");
        if (!tag.isEmpty()) prefs().edit().putString(KEY_SNOOZE_TAG, tag).apply();
        call.resolve();
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (awaitingInstallPermission) {
            awaitingInstallPermission = false;
            if (canInstallPackages()) {
                launchInstallIntent();
            } else {
                setState("permission-required", 100, "");
                emitStatus();
            }
        } else if ("installing".equals(state)) {
            // User either cancelled the system dialog or installation is restarting this app.
            Candidate current = candidate;
            if (current != null && isNewerThanInstalled(current)) {
                setState("ready", 100, "");
            } else {
                verifiedFile = null;
                candidate = null;
                setState("up-to-date", 100, "");
            }
            emitStatus();
        }
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private String currentVersionName() {
        try {
            PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            return info.versionName == null ? "" : info.versionName;
        } catch (PackageManager.NameNotFoundException error) {
            return "";
        }
    }

    private long currentVersionCode() {
        try {
            PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? info.getLongVersionCode() : info.versionCode;
        } catch (PackageManager.NameNotFoundException error) {
            return 0L;
        }
    }

    private boolean isNewerThanInstalled(Candidate item) {
        FoliaAppUpdaterPolicy.Version installed = FoliaAppUpdaterPolicy.parseTag(currentVersionName());
        return installed == null || item.version.compareTo(installed) > 0;
    }

    private Candidate findLatestCandidate() throws Exception {
        Request request = new Request.Builder()
            .url(FoliaAppUpdaterPolicy.RELEASES_ATOM)
            .header("User-Agent", "Folia-Android-Car")
            .build();
        try (Response response = CLIENT.newCall(request).execute()) {
            if (!response.isSuccessful()) throw new IOException("GitHub HTTP " + response.code());
            ResponseBody body = response.body();
            if (body == null) throw new IOException("GitHub 返回空响应");
            DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
            // Atom feeds carry plain release text; disallow external entities defensively.
            factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
            Document doc = factory.newDocumentBuilder().parse(new InputSource(new StringReader(body.string())));
            NodeList entries = doc.getElementsByTagName("entry");
            Candidate best = null;
            String snoozed = prefs().getString(KEY_SNOOZE_TAG, "");
            for (int i = 0; i < entries.getLength(); i++) {
                Element entry = (Element) entries.item(i);
                String link = "";
                NodeList links = entry.getElementsByTagName("link");
                for (int l = 0; l < links.getLength(); l++) {
                    Element linkEl = (Element) links.item(l);
                    if ("alternate".equals(linkEl.getAttribute("rel"))) link = linkEl.getAttribute("href");
                }
                String tag = link.substring(link.lastIndexOf('/') + 1);
                FoliaAppUpdaterPolicy.Version version = FoliaAppUpdaterPolicy.parseTag(tag);
                if (version == null) continue;
                if (tag.equals(snoozed)) continue;
                if (best != null && version.compareTo(best.version) <= 0) continue;
                String versionName = tag.startsWith("v") ? tag.substring(1) : tag;
                String url = FoliaAppUpdaterPolicy.assetDownloadUrl(tag, versionName);
                if (!FoliaAppUpdaterPolicy.isTrustedDownloadUrl(url)) continue;
                String shaSidecar = fetchReleaseSha256(FoliaAppUpdaterPolicy.shaSidecarUrl(tag, versionName));
                if (shaSidecar.isEmpty()) continue;
                NodeList contents = entry.getElementsByTagName("content");
                String notes = contents.getLength() > 0 ? ((Element) contents.item(0)).getTextContent() : "";
                Candidate item = new Candidate();
                item.tag = tag;
                item.versionName = versionName;
                item.version = version;
                item.notes = notes.length() > 400 ? notes.substring(0, 400) : notes;
                item.assetName = "Folia-Car-" + versionName + ".apk";
                item.downloadUrl = url;
                item.sha256 = shaSidecar;
                item.bytes = 0L;
                best = item;
            }
            return best;
        }
    }

    private String fetchReleaseSha256(String sidecarUrl) {
        if (!FoliaAppUpdaterPolicy.isTrustedDownloadUrl(sidecarUrl)) return "";
        Request request = new Request.Builder()
            .url(sidecarUrl)
            .header("User-Agent", "Folia-Android-Car")
            .build();
        try (Response response = CLIENT.newCall(request).execute()) {
            if (!response.isSuccessful() || response.body() == null) return "";
            String text = response.body().string().trim();
            String firstToken = text.split("\\s+")[0];
            if (firstToken.matches("(?i)[0-9a-f]{64}")) {
                return firstToken.toLowerCase(java.util.Locale.US);
            }
            return FoliaAppUpdaterPolicy.parseSha256Digest(firstToken);
        } catch (Exception error) {
            Log.w(TAG, "sha256 sidecar fetch failed: " + sidecarUrl, error);
            return "";
        }
    }

    private File updateDirectory() throws IOException {
        File dir = new File(getContext().getCacheDir(), "updates");
        if (!dir.isDirectory() && !dir.mkdirs() && !dir.isDirectory()) {
            throw new IOException("无法创建更新缓存目录");
        }
        return dir;
    }

    private void clearStalePackages(String keepTag) {
        try {
            File[] files = updateDirectory().listFiles();
            if (files == null) return;
            for (File file : files) {
                String name = file.getName();
                if (name.endsWith(".apk") || name.endsWith(".apk.part")) {
                    if (!name.equals(keepTag + ".apk")) {
                        //noinspection ResultOfMethodCallIgnored
                        file.delete();
                    }
                }
            }
        } catch (Exception error) {
            Log.w(TAG, "stale update cleanup failed", error);
        }
    }

    private File downloadCandidate(Candidate target) throws IOException {
        File partial = new File(updateDirectory(), target.tag + ".apk.part");
        if (partial.exists() && !partial.delete()) {
            throw new IOException("无法清理未完成的下载");
        }
        Request request = new Request.Builder()
            .url(target.downloadUrl)
            .header("User-Agent", "Folia-Android-Car")
            .build();
        setState("downloading", 0, "");
        emitStatus();
        try (Response response = CLIENT.newCall(request).execute()) {
            if (!response.isSuccessful()) throw new IOException("下载失败 HTTP " + response.code());
            String finalUrl = response.request().url().toString();
            if (!FoliaAppUpdaterPolicy.isTrustedDownloadUrl(finalUrl)) {
                throw new IOException("下载跳转到了不受信任的主机");
            }
            ResponseBody body = response.body();
            if (body == null) throw new IOException("下载响应为空");
            long total = body.contentLength() > 0 ? body.contentLength() : target.bytes;
            if (target.bytes <= 0) target.bytes = total;
            long lastEmit = 0L;
            try (InputStream input = body.byteStream(); FileOutputStream output = new FileOutputStream(partial)) {
                byte[] buffer = new byte[64 * 1024];
                long done = 0L;
                int read;
                while ((read = input.read(buffer)) > 0) {
                    output.write(buffer, 0, read);
                    done += read;
                    long now = System.currentTimeMillis();
                    if (now - lastEmit >= 350L) {
                        lastEmit = now;
                        int value = total > 0 ? (int) Math.min(99L, (done * 100L) / total) : 0;
                        percent = value;
                        emitStatus();
                    }
                }
            }
        }
        File destination = new File(updateDirectory(), target.tag + ".apk");
        if (destination.exists() && !destination.delete()) {
            throw new IOException("无法替换旧安装包");
        }
        if (!partial.renameTo(destination)) {
            throw new IOException("无法保存安装包");
        }
        return destination;
    }

    private void verifyApk(File file, Candidate target) throws Exception {
        if (!file.isFile() || (target.bytes > 0 && file.length() != target.bytes)) {
            throw new IOException("安装包大小不匹配");
        }
        if (target.sha256.isEmpty() || !sha256(file).equalsIgnoreCase(target.sha256)) {
            throw new IOException("安装包 SHA-256 校验失败");
        }
        PackageManager pm = getContext().getPackageManager();
        PackageInfo archive = readArchivePackageInfo(pm, file.getAbsolutePath());
        if (archive == null || !getContext().getPackageName().equals(archive.packageName)) {
            throw new IOException("安装包不是 Folia 应用");
        }
        long code = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? archive.getLongVersionCode() : archive.versionCode;
        if (code <= currentVersionCode()) {
            throw new IOException("安装包版本号不高于当前版本");
        }
        FoliaAppUpdaterPolicy.Version archiveVersion = FoliaAppUpdaterPolicy.parseTag(archive.versionName);
        if (archiveVersion == null || archiveVersion.compareTo(target.version) != 0) {
            throw new IOException("安装包版本与发布标签不一致");
        }
        String currentCert = certificateDigest(pm.getPackageInfo(getContext().getPackageName(),
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES));
        String archiveCert = certificateDigest(archive);
        if (currentCert == null || archiveCert == null || !currentCert.equals(archiveCert)) {
            throw new IOException("安装包签名与当前应用不一致");
        }
    }

    @SuppressWarnings("deprecation")
    private static PackageInfo readArchivePackageInfo(PackageManager pm, String path) {
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
            ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        return pm.getPackageArchiveInfo(path, flags);
    }

    @SuppressWarnings("deprecation")
    private static String certificateDigest(PackageInfo info) throws NoSuchAlgorithmException {
        if (info == null) return null;
        Signature[] signatures;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            SigningInfo signing = info.signingInfo;
            if (signing == null) return null;
            signatures = signing.getApkContentsSigners();
        } else {
            signatures = info.signatures;
        }
        if (signatures == null || signatures.length == 0) return null;
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        return toHex(digest.digest(signatures[0].toByteArray()));
    }

    private static String sha256(File file) throws IOException, NoSuchAlgorithmException {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream input = new FileInputStream(file)) {
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = input.read(buffer)) > 0) digest.update(buffer, 0, read);
        }
        return toHex(digest.digest());
    }

    private static String toHex(byte[] bytes) {
        StringBuilder builder = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) builder.append(String.format(Locale.US, "%02x", value & 0xff));
        return builder.toString();
    }

    private void persistVerifiedFile(Candidate target) {
        prefs().edit()
            .putString("verified_tag", target.tag)
            .putString("verified_sha256", target.sha256)
            .putLong("verified_bytes", target.bytes)
            .apply();
    }

    private boolean restoreVerifiedFile() {
        String tag = prefs().getString("verified_tag", "");
        final String sha256 = prefs().getString("verified_sha256", "");
        long bytes = prefs().getLong("verified_bytes", 0L);
        if (tag.isEmpty() || bytes <= 0) return false;
        File file = new File(new File(getContext().getCacheDir(), "updates"), tag + ".apk");
        try {
            if (!file.isFile() || file.length() != bytes) return false;
            FoliaAppUpdaterPolicy.Version version = FoliaAppUpdaterPolicy.parseTag(tag);
            if (version == null || sha256.isEmpty()) return false;
            Candidate restored = new Candidate();
            restored.version = version;
            restored.versionName = tag.startsWith("v") ? tag.substring(1) : tag;
            restored.sha256 = sha256;
            restored.bytes = bytes;
            restored.tag = tag;
            restored.assetName = file.getName();
            if (!isNewerThanInstalled(restored)) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
                return false;
            }
            verifyApk(file, restored);
            candidate = restored;
            verifiedFile = file;
            if (state.equals("idle") || state.equals("up-to-date")) {
                setState("ready", 100, "");
                emitStatus();
                if (!autoCancelled.get() && activityStarted
                    && !tag.equals(prefs().getString("last_prompted_tag", ""))) {
                    prefs().edit().putString("last_prompted_tag", tag).apply();
                    launchInstallerInternal();
                }
            }
            return true;
        } catch (Exception error) {
            Log.w(TAG, "cached update invalid", error);
            //noinspection ResultOfMethodCallIgnored
            file.delete();
            return false;
        }
    }

    private boolean restoreVerifiedFileFor(Candidate target) {
        if (verifiedFile != null && verifiedFile.isFile() && prefs().getString("verified_tag", "").equals(target.tag)) {
            try {
                verifyApk(verifiedFile, target);
                return true;
            } catch (Exception error) {
                Log.w(TAG, "cached candidate re-verify failed", error);
                verifiedFile = null;
                return false;
            }
        }
        return false;
    }

    private boolean canInstallPackages() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O
            || getContext().getPackageManager().canRequestPackageInstalls();
    }

    private void launchInstallerInternal() {
        if (!canInstallPackages()) {
            setState("permission-required", 100, "");
            emitStatus();
            awaitingInstallPermission = true;
            getActivity().runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName()));
                    getActivity().startActivity(intent);
                } catch (Exception error) {
                    awaitingInstallPermission = false;
                    Log.w(TAG, "unable to open install permission settings", error);
                }
            });
            return;
        }
        launchInstallIntent();
    }

    private void launchInstallIntent() {
        File file = verifiedFile;
        if (file == null || !file.isFile()) return;
        try {
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent intent = new Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            intent.setClipData(ClipData.newRawUri("apk", uri));
            setState("installing", 100, "");
            emitStatus();
            getActivity().runOnUiThread(() -> {
                try {
                    getActivity().startActivity(intent);
                } catch (Exception error) {
                    Log.w(TAG, "package installer failed to open", error);
                    setState("ready", 100, "无法打开系统安装器，请手动点击重试");
                    emitStatus();
                }
            });
        } catch (Exception error) {
            Log.w(TAG, "FileProvider failed", error);
            setState("ready", 100, "无法分享安装包给系统安装器");
            emitStatus();
        }
    }

    private void setState(String next, int nextPercent, String error) {
        state = next;
        percent = nextPercent;
        errorMessage = error == null ? "" : error;
    }

    private JSObject buildStatus() {
        JSObject result = new JSObject();
        result.put("state", state);
        result.put("percent", percent);
        result.put("error", errorMessage);
        result.put("currentVersion", currentVersionName());
        result.put("currentVersionCode", currentVersionCode());
        result.put("canInstall", canInstallPackages());
        Candidate current = candidate;
        if (current != null) {
            result.put("tag", current.tag);
            result.put("versionName", current.versionName);
            result.put("notes", current.notes);
            result.put("assetName", current.assetName);
            result.put("bytes", current.bytes);
        } else if (verifiedFile != null) {
            String savedTag = prefs().getString("verified_tag", "");
            result.put("tag", savedTag);
            result.put("versionName", savedTag.startsWith("v") ? savedTag.substring(1) : savedTag);
            result.put("notes", "");
            result.put("assetName", verifiedFile.getName());
            result.put("bytes", verifiedFile.length());
        } else {
            result.put("tag", "");
            result.put("versionName", "");
            result.put("notes", "");
            result.put("assetName", "");
            result.put("bytes", 0);
        }
        return result;
    }

    private void emitStatus() {
        notifyListeners("updateState", buildStatus());
    }

}
