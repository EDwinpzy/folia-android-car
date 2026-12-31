package top.izuna.foliamajor;

import android.content.Context;
import android.content.ClipData;
import android.app.Activity;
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

import java.util.List;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Locale;
import java.util.Map;
import java.util.Queue;
import java.util.concurrent.CompletionService;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorCompletionService;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import okhttp3.Call;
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
    private static final String KEY_LAST_PROMPTED_TAG = "last_prompted_tag";

    private static final OkHttpClient CLIENT = new OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build();
    // Metadata requests give GitHub a short head start, then race mirrors under one shared budget.
    private static final OkHttpClient METADATA_CLIENT = CLIENT.newBuilder()
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(8, TimeUnit.SECONDS)
        .callTimeout(10, TimeUnit.SECONDS)
        .build();
    private static final OkHttpClient DOWNLOAD_CLIENT = CLIENT.newBuilder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .callTimeout(300, TimeUnit.SECONDS)
        .build();
    private static final long METADATA_TOTAL_BUDGET_MS = 15_000L;
    private static final long GITHUB_HEAD_START_MS = 2_000L;
    private static final long MAX_METADATA_BYTES = 1024 * 1024L;
    private static final long MAX_APK_BYTES = 512L * 1024 * 1024;

    /** Deterministic verification failure that must never be retried on another mirror. */
    private static final class VerifyException extends IOException {
        VerifyException(String code) {
            super(code);
        }
    }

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
    private final ExecutorService metadataExecutor = Executors.newCachedThreadPool(runnable -> {
        Thread thread = new Thread(runnable, "folia-updater-metadata");
        thread.setDaemon(true);
        return thread;
    });
    private final Queue<Call> activeMetadataCalls = new ConcurrentLinkedQueue<>();
    private final AtomicBoolean checking = new AtomicBoolean(false);
    private final AtomicBoolean downloading = new AtomicBoolean(false);
    private volatile Candidate candidate;
    private volatile File verifiedFile;
    private volatile String state = "idle";
    private volatile int percent = 0;
    private volatile String errorCode = "";
    private volatile boolean awaitingInstallPermission = false;
    private volatile boolean destroyed = false;
    private boolean activityResumed;
    private volatile boolean automaticEnabled;
    private volatile String pendingAutomaticTag = "";
    private volatile Call automaticDownloadCall;
    private Candidate pendingManualCandidate;

    @Override
    public void load() {
        super.load();
        // Hashing the APK on the main thread can stall cold start; verify asynchronously.
        queueUpdateWork(null, this::restoreVerifiedFile);
    }

    @Override
    protected void handleOnPause() {
        activityResumed = false;
        super.handleOnPause();
    }

    @Override
    protected void handleOnDestroy() {
        destroyed = true;
        Call activeDownload = automaticDownloadCall;
        if (activeDownload != null) activeDownload.cancel();
        cancelActiveMetadataCalls();
        executor.shutdownNow();
        metadataExecutor.shutdownNow();
        super.handleOnDestroy();
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(buildStatus());
    }

    @PluginMethod
    public void checkNow(PluginCall call) {
        boolean manual = call.getBoolean("manual", false);
        long requestedInterval = call.getDouble("intervalMs", 3_600_000d).longValue();
        long intervalMs = manual ? 0L : Math.max(60_000L, requestedInterval);
        SharedPreferences prefs = prefs();
        long now = System.currentTimeMillis();
        boolean busy = downloading.get() || "installing".equals(state) || awaitingInstallPermission;
        long remaining = intervalMs - (now - prefs.getLong(KEY_LAST_CHECK, 0L));
        if (busy || (!manual && remaining > 0L)) {
            JSObject status = buildStatus();
            status.put("skipped", true);
            status.put("retryAfterMs", busy ? 60_000L : remaining);
            call.resolve(status);
            return;
        }
        if (!checking.compareAndSet(false, true)) {
            call.resolve(buildStatus());
            return;
        }
        queueUpdateWork(call, () -> {
            try {
                setState("checking", 0, "");
                emitStatus();
                Candidate found = findLatestCandidate(System.currentTimeMillis() + METADATA_TOTAL_BUDGET_MS);
                prefs.edit().putLong(KEY_LAST_CHECK, System.currentTimeMillis()).apply();
                Candidate previous = candidate;
                if (previous != null && isNewerThanInstalled(previous)
                    && (found == null || previous.version.compareTo(found.version) > 0)
                    && restoreVerifiedFileFor(previous)) {
                    setState("ready", 100, "");
                    emitStatus();
                    call.resolve(buildStatus());
                    return;
                }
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
                verifiedFile = null;
                setState("available", 0, "");
                emitStatus();
                call.resolve(buildStatus());
            } catch (Exception error) {
                if (destroyed) return;
                String code = FoliaAppUpdaterPolicy.classifyErrorCode(error.getMessage(), false);
                Log.w(TAG, "update check failed", error);
                if (candidate != null && isNewerThanInstalled(candidate) && restoreVerifiedFileFor(candidate)) {
                    setState("ready", 100, "");
                } else {
                    setState("error", 0, code);
                }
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
        if ((automatic && !automaticEnabled) || awaitingInstallPermission || "installing".equals(state)) {
            call.resolve(buildStatus());
            return;
        }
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
        queueUpdateWork(call, () -> {
            try {
                if (candidate != requested || (automatic && !automaticEnabled)) {
                    call.resolve(buildStatus());
                    return;
                }
                File existing = restoreVerifiedFileFor(requested) ? verifiedFile : null;
                if (existing == null) {
                    verifiedFile = downloadVerifiedCandidate(requested, automatic);
                    requested.bytes = verifiedFile.length();
                    persistVerifiedFile(requested);
                    clearStalePackages(requested.tag);
                }
                setState("ready", 100, "");
                emitStatus();
                if (automatic) {
                    if (!destroyed && automaticEnabled) {
                        pendingAutomaticTag = requested.tag;
                        getActivity().runOnUiThread(this::maybeOpenAutomaticInstaller);
                    }
                } else if (!destroyed) {
                    launchInstallerInternal(verifiedFile, requested, false);
                }
                call.resolve(buildStatus());
            } catch (Exception error) {
                if (destroyed) return;
                if (automatic && !automaticEnabled) {
                    setState("available", 0, "");
                    emitStatus();
                    call.resolve(buildStatus());
                    return;
                }
                String code = FoliaAppUpdaterPolicy.classifyErrorCode(error.getMessage(), true);
                Log.w(TAG, "download/install failed", error);
                setState("error", 0, code);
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
        Candidate expected = candidate;
        File file = verifiedFile;
        queueUpdateWork(call, () -> {
            try {
                if (candidate != expected || verifiedFile != file || awaitingInstallPermission
                    || "installing".equals(state) || "checking".equals(state)) {
                    call.resolve(buildStatus());
                    return;
                }
                if (expected == null || file == null) throw new VerifyException("checksum_mismatch");
                // Re-verify right before opening the installer (TOCTOU guard).
                verifyApk(file, expected);
                if (!isNewerThanInstalled(expected)) throw new VerifyException("version_too_low");
                launchInstallerInternal(file, expected, false);
                call.resolve(buildStatus());
            } catch (Exception error) {
                Log.w(TAG, "installer verification failed", error);
                setState("error", 0, FoliaAppUpdaterPolicy.classifyErrorCode(error.getMessage(), false));
                emitStatus();
                call.resolve(buildStatus());
            }
        });
    }

    /** Frontend reports whether auto-update is currently enabled by the user. */
    @PluginMethod
    public void setAutoEnabled(PluginCall call) {
        automaticEnabled = call.getBoolean("enabled", true);
        if (!automaticEnabled) {
            pendingAutomaticTag = "";
            Call activeDownload = automaticDownloadCall;
            if (activeDownload != null) activeDownload.cancel();
        }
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
        activityResumed = true;
        if (awaitingInstallPermission) {
            awaitingInstallPermission = false;
            if (canInstallPackages()) {
                launchInstallerInternal(verifiedFile, candidate, false);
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
        Candidate manual = pendingManualCandidate;
        pendingManualCandidate = null;
        if (manual != null && manual == candidate) {
            File file = verifiedFile;
            if (file != null) {
                queueUpdateWork(null, () -> {
                    try {
                        verifyApk(file, manual);
                        launchInstallerInternal(file, manual, false);
                    } catch (Exception error) {
                        Log.w(TAG, "deferred installer verification failed", error);
                        if (destroyed || candidate != manual || verifiedFile != file) return;
                        setState("error", 0, FoliaAppUpdaterPolicy.classifyErrorCode(error.getMessage(), false));
                        emitStatus();
                    }
                });
                return;
            }
        }
        maybeOpenAutomaticInstaller();
    }

    private void queueUpdateWork(PluginCall call, Runnable work) {
        try {
            executor.execute(work);
        } catch (RejectedExecutionException closing) {
            if (!destroyed) throw closing;
            if (call != null) call.resolve(buildStatus());
        }
    }

    // Only automatic downloads verified for the current candidate can open the installer here.
    private void maybeOpenAutomaticInstaller() {
        String tag = pendingAutomaticTag;
        if (destroyed || !activityResumed || !automaticEnabled || tag.isEmpty()) return;
        pendingAutomaticTag = "";
        Candidate current = candidate;
        if (!"ready".equals(state) || current == null || !tag.equals(current.tag)
            || alreadyPrompted(current)) return;
        File file = verifiedFile;
        if (file == null) return;
        if (!canInstallPackages()) {
            setState("permission-required", 100, "");
            emitStatus();
            return;
        }
        queueUpdateWork(null, () -> {
            try {
                verifyApk(file, current);
                getActivity().runOnUiThread(() -> {
                    if (destroyed || !automaticEnabled || candidate != current || verifiedFile != file
                        || !"ready".equals(state) || alreadyPrompted(current)) return;
                    if (!activityResumed) {
                        pendingAutomaticTag = tag;
                    } else if (canInstallPackages()) {
                        launchInstallerInternal(file, current, true);
                    } else {
                        setState("permission-required", 100, "");
                        emitStatus();
                    }
                });
            } catch (Exception error) {
                if (destroyed || candidate != current || verifiedFile != file) return;
                Log.w(TAG, "automatic installer verification failed", error);
                setState("error", 0, FoliaAppUpdaterPolicy.classifyErrorCode(error.getMessage(), false));
                emitStatus();
            }
        });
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
        return isNewerThanInstalled(item.version);
    }

    private boolean isNewerThanInstalled(FoliaAppUpdaterPolicy.Version version) {
        FoliaAppUpdaterPolicy.Version installed = FoliaAppUpdaterPolicy.parseTag(currentVersionName());
        return installed == null || version.compareTo(installed) > 0;
    }

    private Candidate findLatestCandidate() throws Exception {
        return findLatestCandidate(System.currentTimeMillis() + METADATA_TOTAL_BUDGET_MS);
    }

    private Candidate findLatestCandidate(long deadline) throws Exception {
        String atomXml;
        try {
            atomXml = readMetadataRacing(
                FoliaAppUpdaterPolicy.RELEASES_ATOM,
                FoliaAppUpdaterPolicy.mirrorUrls(FoliaAppUpdaterPolicy.RELEASES_ATOM),
                true,
                deadline
            );
        } catch (Exception error) {
            Log.w(TAG, "atom feed failed on all endpoints", error);
            throw error;
        }
        if (atomXml == null) throw new IOException("无法读取更新版本列表");
        List<FoliaAppUpdaterPolicy.AtomRelease> entries = FoliaAppUpdaterPolicy.parseAtomReleases(atomXml);
        String snoozed = prefs().getString(KEY_SNOOZE_TAG, "");
        FoliaAppUpdaterPolicy.AtomRelease latest = null;
        for (FoliaAppUpdaterPolicy.AtomRelease entry : entries) {
            if (entry.tag.equals(snoozed) || FoliaAppUpdaterPolicy.parseTag(entry.tag) == null) continue;
            if (latest == null || entry.version.compareTo(latest.version) > 0) latest = entry;
        }
        if (latest == null) return null;
        String versionName = latest.tag.startsWith("v") ? latest.tag.substring(1) : latest.tag;
        String url = FoliaAppUpdaterPolicy.assetDownloadUrl(latest.tag, versionName);
        if (!FoliaAppUpdaterPolicy.isTrustedDownloadUrl(url)) return null;
        String sha256 = fetchReleaseSha256(FoliaAppUpdaterPolicy.shaSidecarUrl(latest.tag, versionName), deadline);
        if (sha256 == null || sha256.isEmpty()) {
            // Never report "up-to-date" when the newest release exists but its checksum cannot be read.
            throw new IOException("无法获取最新版本的校验信息");
        }
        Candidate item = new Candidate();
        item.tag = latest.tag;
        item.versionName = versionName;
        item.version = latest.version;
        String notes = latest.notes;
        item.notes = notes.length() > 400 ? notes.substring(0, 400) : notes;
        item.assetName = "Folia-Car-" + versionName + ".apk";
        item.downloadUrl = url;
        item.sha256 = sha256;
        item.bytes = 0L;
        return item;
    }

    private String fetchReleaseSha256(String sidecarUrl, long deadline) {
        if (!FoliaAppUpdaterPolicy.isTrustedDownloadUrl(sidecarUrl)) return "";
        try {
            String text = readMetadataRacing(
                sidecarUrl,
                FoliaAppUpdaterPolicy.mirrorUrls(sidecarUrl),
                false,
                deadline
            );
            String hex = FoliaAppUpdaterPolicy.parseSha256Sidecar(text);
            return hex == null ? "" : hex;
        } catch (Exception error) {
            Log.w(TAG, "sha256 sidecar fetch failed on all endpoints: " + sidecarUrl, error);
            return "";
        }
    }

    /**
     * Give GitHub a short head start so an older cached mirror feed cannot win and hide a newer release.
     * If GitHub does not finish in that window, race the mirrors concurrently while GitHub keeps running.
     * A mirror result that reports no newer release is held back until GitHub also finishes or times out.
     */
    private String readMetadataRacing(String githubUrl, List<String> mirrorUrls, boolean atomFeed, long deadline) throws Exception {
        if (githubUrl == null) throw new IOException("untrusted_url");
        final String cacheBust = "&_cb=" + System.currentTimeMillis();
        final String githubUrlNoCache = githubUrl + (githubUrl.contains("?") ? "&" : "?") + cacheBust;
        Queue<Call> raceCalls = new ConcurrentLinkedQueue<>();
        CompletionService<String> completion = new ExecutorCompletionService<>(metadataExecutor);
        Map<Future<String>, Boolean> taskOrigin = new ConcurrentHashMap<>();
        AtomicReference<String> recordedError = new AtomicReference<>(null);
        long githubCutoff = Math.min(deadline, System.currentTimeMillis() + GITHUB_HEAD_START_MS);
        String fallbackResult = null;
        try {
            Future<String> githubTask = completion.submit(() -> fetchMetadataOnce(githubUrlNoCache, atomFeed, deadline, raceCalls));
            taskOrigin.put(githubTask, Boolean.TRUE);
            long remainingGithub = githubCutoff - System.currentTimeMillis();
            while (remainingGithub > 0) {
                Future<String> done = completion.poll(remainingGithub, TimeUnit.MILLISECONDS);
                if (done == null) break;
                taskOrigin.remove(done);
                try {
                    String value = done.get();
                    if (value != null) return value;
                } catch (ExecutionException error) {
                    recordMetadataFailure(error.getCause(), recordedError);
                    Log.w(TAG, "GitHub fast path failed, racing mirrors: " + error.getMessage());
                }
                break;
            }
            for (String mirrorUrl : mirrorUrls) {
                if (System.currentTimeMillis() >= deadline) break;
                final String mirrorNoCache = mirrorUrl + (mirrorUrl.contains("?") ? "&" : "?") + cacheBust;
                Future<String> mirrorTask = completion.submit(() -> fetchMetadataOnce(mirrorNoCache, atomFeed, deadline, raceCalls));
                taskOrigin.put(mirrorTask, Boolean.FALSE);
            }
            while (!taskOrigin.isEmpty()) {
                long remaining = deadline - System.currentTimeMillis();
                if (remaining <= 0) {
                    if (fallbackResult != null) return fallbackResult;
                    throw new SocketTimeoutException("timeout");
                }
                Future<String> done = completion.poll(remaining, TimeUnit.MILLISECONDS);
                if (done == null) {
                    if (fallbackResult != null) return fallbackResult;
                    throw new SocketTimeoutException("timeout");
                }
                Boolean fromGithub = taskOrigin.remove(done);
                try {
                    String value = done.get();
                    if (value == null) continue;
                    if (!atomFeed) return value;
                    if (Boolean.TRUE.equals(fromGithub) || isNewerFeedThanInstalled(value)) return value;
                    // Mirror says "nothing newer": accept only once GitHub (if still running) has also answered.
                    fallbackResult = value;
                    if (!hasGithubTaskLeft(taskOrigin)) return value;
                } catch (ExecutionException error) {
                    recordMetadataFailure(error.getCause(), recordedError);
                    Log.w(TAG, "metadata endpoint failed: " + error.getMessage());
                }
            }
            if (fallbackResult != null) return fallbackResult;
        } finally {
            for (Future<String> future : taskOrigin.keySet()) future.cancel(true);
            for (Call call : raceCalls) call.cancel();
            activeMetadataCalls.removeAll(raceCalls);
            raceCalls.clear();
        }
        String rawError = recordedError.get();
        if (rawError != null && !"timeout".equals(FoliaAppUpdaterPolicy.classifyErrorCode(rawError, false))) {
            throw new IOException(rawError);
        }
        throw new SocketTimeoutException("timeout");
    }

    private void recordMetadataFailure(Throwable cause, AtomicReference<String> recordedError) {
        Throwable current = cause == null ? new IOException("network") : cause;
        String msg = current.getMessage() == null ? "network" : current.getMessage();
        String existing = recordedError.get();
        // Prefer a concrete non-timeout failure (DNS, HTTP 4xx/5xx, connection refused) over generic timeout.
        if (existing == null || (isTimeoutMessage(existing) && !isTimeoutMessage(msg))) {
            recordedError.set(msg);
        }
    }

    private boolean isTimeoutMessage(String message) {
        String lower = message.toLowerCase(Locale.US);
        return lower.contains("timed out") || lower.contains("timeout");
    }

    private boolean isNewerFeedThanInstalled(String xml) {
        List<FoliaAppUpdaterPolicy.AtomRelease> releases = FoliaAppUpdaterPolicy.parseAtomReleases(xml);
        String snoozed = prefs().getString(KEY_SNOOZE_TAG, "");
        for (FoliaAppUpdaterPolicy.AtomRelease entry : releases) {
            if (entry.tag.equals(snoozed)) continue;
            if (isNewerThanInstalled(entry.version)) return true;
        }
        return false;
    }

    private boolean hasGithubTaskLeft(Map<Future<String>, Boolean> taskOrigin) {
        for (Boolean fromGithub : taskOrigin.values()) {
            if (Boolean.TRUE.equals(fromGithub)) return true;
        }
        return false;
    }
    private String fetchMetadataOnce(String url, boolean atomFeed, long deadline, Queue<Call> raceCalls) throws Exception {
        if (atomFeed) {
            if (!FoliaAppUpdaterPolicy.isTrustedMetadataUrl(url)) throw new IOException("不受信任的元数据地址");
        } else if (!FoliaAppUpdaterPolicy.isTrustedDownloadUrl(url)) {
            throw new IOException("不受信任的下载地址");
        }
        Request request = new Request.Builder()
            .url(url)
            .header("User-Agent", "Folia-Android-Car")
            .header("Cache-Control", "no-cache")
            .build();
        Call call = METADATA_CLIENT.newCall(request);
        long remainingMs = deadline - System.currentTimeMillis();
        if (remainingMs <= 0) {
            call.cancel();
            throw new SocketTimeoutException("timeout");
        }
        if (remainingMs < 10_000L) {
            call.timeout().timeout(remainingMs, TimeUnit.MILLISECONDS);
        }
        activeMetadataCalls.add(call);
        raceCalls.add(call);
        try {
            if (Thread.currentThread().isInterrupted()) {
                call.cancel();
                throw new InterruptedException();
            }
            try (Response response = call.execute()) {
                if (!response.isSuccessful()) throw new IOException("HTTP " + response.code());
                ResponseBody body = response.body();
                if (body == null) throw new IOException("empty_response");
                String finalUrl = response.request().url().toString();
                boolean trustedFinal = atomFeed
                    ? FoliaAppUpdaterPolicy.isTrustedMetadataUrl(finalUrl)
                    : FoliaAppUpdaterPolicy.isTrustedDownloadUrl(finalUrl);
                if (!trustedFinal) throw new IOException("元数据跳转到了不受信任的主机");
                String text = readLimitedText(body, MAX_METADATA_BYTES);
                if (atomFeed) {
                    if (!isCompleteAtomFeed(text)) throw new IOException("元数据不是完整的版本列表");
                    return text;
                }
                if (FoliaAppUpdaterPolicy.parseSha256Sidecar(text) == null) {
                    throw new IOException("校验文件格式无效");
                }
                return text;
            }
        } finally {
            activeMetadataCalls.remove(call);
            raceCalls.remove(call);
        }
    }

    private String readLimitedText(ResponseBody body, long maxBytes) throws IOException {
        if (body.contentLength() > maxBytes) throw new IOException("元数据响应过大");
        try (InputStream input = body.byteStream()) {
            java.io.ByteArrayOutputStream buffer = new java.io.ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            long total = 0L;
            int read;
            while ((read = input.read(chunk)) != -1) {
                total += read;
                if (total > maxBytes) throw new IOException("元数据响应过大");
                buffer.write(chunk, 0, read);
            }
            return new String(buffer.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private boolean isCompleteAtomFeed(String text) {
        if (text == null || !text.contains("<feed") || !text.contains("</feed>")) return false;
        // A mirror must return a non-empty car-release feed, otherwise it could make us report "up-to-date".
        return !FoliaAppUpdaterPolicy.parseAtomReleases(text).isEmpty();
    }

    private void cancelActiveMetadataCalls() {
        for (Call call : activeMetadataCalls) call.cancel();
        activeMetadataCalls.clear();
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

    private File downloadVerifiedCandidate(Candidate target, boolean automatic) throws Exception {
        List<String> urls = new ArrayList<>();
        urls.add(target.downloadUrl);
        urls.addAll(FoliaAppUpdaterPolicy.mirrorUrls(target.downloadUrl));
        Exception lastError = null;
        for (String url : urls) {
            if (destroyed || (automatic && !automaticEnabled)) throw new VerifyException("download_generic");
            File downloaded = null;
            try {
                downloaded = downloadCandidateFrom(target, url, automatic);
                verifyApk(downloaded, target);
                Log.i(TAG, "APK downloaded and verified from " + url);
                return downloaded;
            } catch (VerifyException deterministic) {
                // Package name, version or signing certificate mismatch will fail on every mirror too:
                // stop immediately instead of downloading the same APK five times.
                Log.w(TAG, "APK deterministic verification failed: " + deterministic.getMessage());
                deleteQuietly(new File(updateDirectory(), target.tag + ".apk.part"));
                deleteQuietly(new File(updateDirectory(), target.tag + ".apk"));
                throw deterministic;
            } catch (Exception error) {
                lastError = error;
                Log.w(TAG, "APK download/verify failed from " + url + ": " + error.getMessage());
                deleteQuietly(downloaded);
                deleteQuietly(new File(updateDirectory(), target.tag + ".apk.part"));
                deleteQuietly(new File(updateDirectory(), target.tag + ".apk"));
            }
        }
        throw lastError == null ? new IOException("下载失败") : lastError;
    }

    private static void deleteQuietly(File file) {
        try {
            if (file != null && file.isFile() && !file.delete()) {
                Log.w(TAG, "unable to remove temporary update file " + file.getName());
            }
        } catch (Exception ignored) {
            // Never mask the download failure with a cleanup exception.
        }
    }

    private File downloadCandidateFrom(Candidate target, String url, boolean automatic) throws IOException {
        if (!FoliaAppUpdaterPolicy.isTrustedDownloadUrl(url)) {
            throw new IOException("untrusted_url");
        }
        File dir = updateDirectory();
        File partial = new File(dir, target.tag + ".apk.part");
        if (partial.exists() && !partial.delete()) {
            throw new IOException("无法清理未完成的下载");
        }
        Request request = new Request.Builder()
            .url(url)
            .header("User-Agent", "Folia-Android-Car")
            .build();
        setState("downloading", 0, "");
        emitStatus();
        Call downloadCall = DOWNLOAD_CLIENT.newCall(request);
        if (automatic) {
            automaticDownloadCall = downloadCall;
            if (!automaticEnabled) downloadCall.cancel();
        }
        try (Response response = downloadCall.execute()) {
            if (!response.isSuccessful()) throw new IOException("下载失败 HTTP " + response.code());
            ResponseBody body = response.body();
            if (body == null) throw new IOException("下载响应为空");
            String finalUrl = response.request().url().toString();
            if (!FoliaAppUpdaterPolicy.isTrustedDownloadUrl(finalUrl)) {
                throw new IOException("下载跳转到了不受信任的主机");
            }
            if (body.contentLength() > MAX_APK_BYTES) throw new IOException("安装包体积异常过大");
            long total = body.contentLength() > 0 ? body.contentLength() : target.bytes;
            long lastEmit = 0L;
            try (InputStream input = body.byteStream(); FileOutputStream output = new FileOutputStream(partial)) {
                byte[] buffer = new byte[64 * 1024];
                long done = 0L;
                int read;
                while ((read = input.read(buffer)) != -1) {
                    if (Thread.currentThread().isInterrupted() || destroyed || (automatic && !automaticEnabled)) {
                        downloadCall.cancel();
                        throw new IOException("下载已取消");
                    }
                    done += read;
                    if (done > MAX_APK_BYTES) {
                        downloadCall.cancel();
                        throw new IOException("安装包体积异常过大");
                    }
                    output.write(buffer, 0, read);
                    long now = System.currentTimeMillis();
                    if (now - lastEmit >= 350L) {
                        lastEmit = now;
                        int value = total > 0 ? (int) Math.min(99L, (done * 100L) / total) : 0;
                        percent = value;
                        emitStatus();
                    }
                }
            }
        } finally {
            if (automatic) automaticDownloadCall = null;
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
            throw new IOException("checksum_mismatch");
        }
        if (target.sha256.isEmpty() || !sha256(file).equalsIgnoreCase(target.sha256)) {
            throw new IOException("checksum_mismatch");
        }
        PackageManager pm = getContext().getPackageManager();
        PackageInfo archive = readArchivePackageInfo(pm, file.getAbsolutePath());
        if (archive == null || !getContext().getPackageName().equals(archive.packageName)) {
            throw new VerifyException("package_mismatch");
        }
        long code = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? archive.getLongVersionCode() : archive.versionCode;
        if (code <= currentVersionCode()) {
            throw new VerifyException("version_too_low");
        }
        FoliaAppUpdaterPolicy.Version archiveVersion = FoliaAppUpdaterPolicy.parseTag(archive.versionName);
        if (archiveVersion == null || archiveVersion.compareTo(target.version) != 0) {
            throw new VerifyException("version_too_low");
        }
        String currentCert = certificateDigest(pm.getPackageInfo(getContext().getPackageName(),
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES));
        String archiveCert = certificateDigest(archive);
        if (currentCert == null || archiveCert == null || !currentCert.equals(archiveCert)) {
            throw new VerifyException("signature_mismatch");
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

    private boolean alreadyPrompted(Candidate item) {
        FoliaAppUpdaterPolicy.Version last = FoliaAppUpdaterPolicy.parseTag(
            prefs().getString(KEY_LAST_PROMPTED_TAG, "")
        );
        return last != null && item.version.compareTo(last) <= 0;
    }

    private void launchInstallerInternal(File file, Candidate expected, boolean automatic) {
        Activity activity = getActivity();
        if (destroyed || activity == null || file == null || expected == null) return;
        activity.runOnUiThread(() -> {
            if (destroyed || candidate != expected || verifiedFile != file
                || !file.isFile() || awaitingInstallPermission || "installing".equals(state)
                || (automatic && (!automaticEnabled || alreadyPrompted(expected)))) return;
            if (!activityResumed) {
                if (!automatic) pendingManualCandidate = expected;
                return;
            }
            pendingAutomaticTag = "";
            if (!canInstallPackages()) {
                setState("permission-required", 100, "");
                emitStatus();
                if (automatic) return;
                awaitingInstallPermission = true;
                try {
                    Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName()));
                    activity.startActivity(intent);
                } catch (Exception error) {
                    awaitingInstallPermission = false;
                    Log.w(TAG, "unable to open install permission settings", error);
                }
                return;
            }
            launchInstallIntent(activity, file, expected);
        });
    }

    private void launchInstallIntent(Activity activity, File file, Candidate expected) {
        final Intent intent;
        try {
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            intent = new Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            intent.setClipData(ClipData.newRawUri("apk", uri));
        } catch (Exception error) {
            Log.w(TAG, "FileProvider failed", error);
            setState("error", 0, "share_failed");
            emitStatus();
            return;
        }
        setState("installing", 100, "");
        emitStatus();
        try {
            CarSettingsBackupStore.flushCookiesQuietly();
            activity.startActivity(intent);
            if (!alreadyPrompted(expected)) prefs().edit().putString(KEY_LAST_PROMPTED_TAG, expected.tag).apply();
        } catch (Exception error) {
            Log.w(TAG, "package installer failed to open", error);
            setState("error", 0, "installer_unavailable");
            emitStatus();
        }
    }

    private void setState(String next, int nextPercent, String error) {
        state = next;
        percent = nextPercent;
        errorCode = error == null ? "" : error;
    }

    private JSObject buildStatus() {
        JSObject result = new JSObject();
        result.put("state", state);
        result.put("percent", percent);
        result.put("error", errorCode);
        result.put("errorCode", errorCode);
        result.put("currentVersion", currentVersionName());
        result.put("currentVersionCode", currentVersionCode());
        result.put("canInstall", canInstallPackages());
        Candidate current = candidate;
        if (current != null) {
            result.put("tag", current.tag);
            result.put("alreadyPrompted", alreadyPrompted(current));
            result.put("versionName", current.versionName);
            result.put("notes", current.notes);
            result.put("assetName", current.assetName);
            result.put("bytes", current.bytes);
        } else if (verifiedFile != null) {
            String savedTag = prefs().getString("verified_tag", "");
            result.put("tag", savedTag);
            result.put("versionName", savedTag.startsWith("v") ? savedTag.substring(1) : savedTag);
            result.put("notes", "");
            result.put("assetName", "Folia-Car-" + (savedTag.startsWith("v") ? savedTag.substring(1) : savedTag) + ".apk");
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
