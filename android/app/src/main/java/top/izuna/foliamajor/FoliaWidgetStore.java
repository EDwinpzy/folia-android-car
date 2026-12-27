package top.izuna.foliamajor;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Shader;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.TextUtils;

import org.json.JSONArray;

import java.io.File;
import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Persists the playback snapshot, cover bitmap and lyric timeline used by home-screen widgets.
 *
 * Kept outside FoliaPlaybackService so widget button broadcasts can render state after a process
 * restart without starting or binding the playback foreground service.
 */
final class FoliaWidgetStore {
    private static final String PREFS_NAME = "folia_music_widget";
    private static final String KEY_TITLE = "title";
    private static final String KEY_ARTIST = "artist";
    private static final String KEY_ALBUM = "album";
    private static final String KEY_SONG_KEY = "song_key";
    private static final String KEY_COVER_URL = "cover_url";
    private static final String KEY_PLAYING = "playing";
    private static final String KEY_OPTIMISTIC_PLAYING = "optimistic_playing";
    private static final String KEY_OPTIMISTIC_UNTIL = "optimistic_until";
    private static final String KEY_POSITION_MS = "position_ms";
    private static final String KEY_POSITION_CLOCK = "position_clock";
    private static final String KEY_DURATION_MS = "duration_ms";
    private static final String KEY_LAUNCH_TARGET = "launch_target";
    private static final String KEY_LYRIC_SONG_KEY = "lyric_song_key";
    private static final String LYRIC_FILE_NAME = "widget_lyrics.json";
    private static final String COVER_DIR_NAME = "widget_covers";
    private static final int COVER_SIZE_PX = 320;
    private static final int KEEP_COVER_FILES = 8;
    private static final int MAX_LYRIC_LINES = 500;
    private static final int MAX_LYRIC_TEXT_LENGTH = 160;
    private static final long POSITION_STALE_LIMIT_MS = 2 * 60 * 60 * 1000L;
    private static final long OPTIMISTIC_TTL_MS = 6_000L;
    private static final long PROGRESS_BUCKET_COUNT = 100L;

    private static final ExecutorService coverExecutor = Executors.newSingleThreadExecutor();
    private static final Handler mainHandler = new Handler(Looper.getMainLooper());
    private static Runnable pendingOptimisticRollback;
    private static CachedLyrics cachedLyrics;
    private static String lastRenderedSignature = "";
    private static String lastSavedLyricKey = "";
    private static String lastSavedLyricJson = null;

    static final class Snapshot {
        final String title;
        final String artist;
        final String album;
        final String songKey;
        final boolean playing;
        final long positionMs;
        final long durationMs;
        final String launchTarget;
        final String lyricLine;
        final File coverFile;

        Snapshot(
            String title,
            String artist,
            String album,
            String songKey,
            boolean playing,
            long positionMs,
            long durationMs,
            String launchTarget,
            String lyricLine,
            File coverFile
        ) {
            this.title = title;
            this.artist = artist;
            this.album = album;
            this.songKey = songKey;
            this.playing = playing;
            this.positionMs = positionMs;
            this.durationMs = durationMs;
            this.launchTarget = launchTarget;
            this.lyricLine = lyricLine;
            this.coverFile = coverFile;
        }
    }

    static final class LyricLine {
        final long startMs;
        final String text;

        LyricLine(long startMs, String text) {
            this.startMs = startMs;
            this.text = text;
        }
    }

    private static final class CachedLyrics {
        final long fileModified;
        final List<LyricLine> lines;

        CachedLyrics(long fileModified, List<LyricLine> lines) {
            this.fileModified = fileModified;
            this.lines = lines;
        }
    }

    private FoliaWidgetStore() {}

    static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    static synchronized void savePlayback(
        Context context,
        String title,
        String artist,
        String album,
        String songKey,
        String coverUrl,
        boolean playing,
        long positionMs,
        long durationMs,
        String launchTarget
    ) {
        if (context == null) return;
        long safePosition = Math.max(0L, positionMs);
        long safeDuration = Math.max(0L, durationMs);
        if (safeDuration > 0L) safePosition = Math.min(safePosition, safeDuration);
        cancelOptimisticRollbackLocked();
        prefs(context).edit()
            .putString(KEY_TITLE, safe(title))
            .putString(KEY_ARTIST, safe(artist))
            .putString(KEY_ALBUM, safe(album))
            .putString(KEY_SONG_KEY, safe(songKey))
            .putString(KEY_COVER_URL, safe(coverUrl))
            .putBoolean(KEY_PLAYING, playing)
            .putLong(KEY_OPTIMISTIC_UNTIL, 0L)
            .putLong(KEY_POSITION_MS, safePosition)
            .putLong(KEY_POSITION_CLOCK, SystemClock.elapsedRealtime())
            .putLong(KEY_DURATION_MS, safeDuration)
            .putString(KEY_LAUNCH_TARGET, safe(launchTarget))
            .apply();
    }

    static void saveCoverAsync(Context context, String coverUrl, Bitmap bitmap) {
        if (context == null || bitmap == null || bitmap.isRecycled() || coverUrl == null || coverUrl.isEmpty()) {
            return;
        }
        final Context appContext = context.getApplicationContext();
        final String coverKey = hashKey(coverUrl);
        File existing = new File(new File(appContext.getFilesDir(), COVER_DIR_NAME), coverKey + ".png");
        if (existing.isFile() && existing.length() > 0L) {
            existing.setLastModified(System.currentTimeMillis());
            return;
        }
        final Bitmap source = bitmap.copy(Bitmap.Config.ARGB_8888, false);
        if (source == null) return;
        coverExecutor.execute(() -> {
            boolean saved = writeCover(appContext, coverUrl, source);
            source.recycle();
            if (saved) {
                mainHandler.post(() -> refreshAllWidgetsIfChanged(appContext));
            }
        });
    }

    private static boolean writeCover(Context appContext, String coverUrl, Bitmap source) {
        String coverKey = hashKey(coverUrl);
        File dir = new File(appContext.getFilesDir(), COVER_DIR_NAME);
        if (!dir.exists() && !dir.mkdirs()) return false;
        File target = new File(dir, coverKey + ".png");
        if (target.isFile() && target.length() > 0L) {
            target.setLastModified(System.currentTimeMillis());
            return true;
        }
        Bitmap rounded = roundCover(source, COVER_SIZE_PX);
        File temp = new File(dir, coverKey + ".tmp");
        try (FileOutputStream out = new FileOutputStream(temp)) {
            rounded.compress(Bitmap.CompressFormat.PNG, 100, out);
            out.flush();
        } catch (Exception ignored) {
            temp.delete();
            rounded.recycle();
            return false;
        }
        rounded.recycle();
        if (!temp.renameTo(target)) {
            temp.delete();
            return false;
        }
        pruneCoverFiles(dir);
        return true;
    }

    static synchronized void saveLyrics(Context context, String songKey, String rawLinesJson) {
        if (context == null) return;
        String safeSongKey = safe(songKey);
        if (safeSongKey.isEmpty()) return;
        SharedPreferences p = prefs(context);
        String currentSongKey = safe(p.getString(KEY_SONG_KEY, ""));
        if (!currentSongKey.isEmpty() && !safeSongKey.equals(currentSongKey)) {
            // Ignore late lyrics arriving for a track the listener has already left.
            return;
        }
        if (safeSongKey.equals(lastSavedLyricKey) && rawLinesJson != null && rawLinesJson.equals(lastSavedLyricJson)) {
            return;
        }
        String raw = rawLinesJson == null ? "[]" : rawLinesJson;
        List<LyricLine> lines = parseLines(raw);
        // KEY_LYRIC_SONG_KEY records which song owns the file on disk. Empty pushes (track just
        // switched or cold-start restore before lyrics arrive) never overwrite it, so a new song
        // never reads the previous song's lines, and returning to an earlier song restores its cache.
        if (lines.isEmpty()) {
            lastSavedLyricKey = safeSongKey;
            lastSavedLyricJson = raw;
            return;
        }
        File file = new File(context.getFilesDir(), LYRIC_FILE_NAME);
        File temp = new File(context.getFilesDir(), LYRIC_FILE_NAME + ".tmp");
        try (FileOutputStream out = new FileOutputStream(temp)) {
            out.write(raw.getBytes(StandardCharsets.UTF_8));
            out.flush();
        } catch (Exception ignored) {
            temp.delete();
            return;
        }
        if (!temp.renameTo(file)) {
            temp.delete();
            return;
        }
        cachedLyrics = new CachedLyrics(file.lastModified(), lines);
        lastSavedLyricKey = safeSongKey;
        lastSavedLyricJson = raw;
        p.edit().putString(KEY_LYRIC_SONG_KEY, safeSongKey).apply();
        refreshAllWidgetsIfChanged(context);
    }

    static synchronized void setOptimisticPlaying(Context context, boolean playing) {
        if (context == null) return;
        SharedPreferences p = prefs(context);
        long now = SystemClock.elapsedRealtime();
        p.edit()
            .putBoolean(KEY_OPTIMISTIC_PLAYING, playing)
            .putLong(KEY_OPTIMISTIC_UNTIL, now + OPTIMISTIC_TTL_MS)
            .apply();
        cancelOptimisticRollbackLocked();
        final Context appContext = context.getApplicationContext();
        pendingOptimisticRollback = () -> refreshAllWidgetsIfChanged(appContext);
        mainHandler.postDelayed(pendingOptimisticRollback, OPTIMISTIC_TTL_MS + 100L);
    }

    static synchronized void setPausedFromService(Context context, boolean extrapolateElapsed) {
        if (context == null) return;
        SharedPreferences p = prefs(context);
        long pos = resolvePositionMs(p, extrapolateElapsed && p.getBoolean(KEY_PLAYING, false));
        cancelOptimisticRollbackLocked();
        p.edit()
            .putBoolean(KEY_PLAYING, false)
            .putLong(KEY_OPTIMISTIC_UNTIL, 0L)
            .putLong(KEY_POSITION_MS, pos)
            .putLong(KEY_POSITION_CLOCK, SystemClock.elapsedRealtime())
            .apply();
    }

    private static void cancelOptimisticRollbackLocked() {
        if (pendingOptimisticRollback != null) {
            mainHandler.removeCallbacks(pendingOptimisticRollback);
            pendingOptimisticRollback = null;
        }
    }

    static synchronized void clearPlayback(Context context) {
        if (context == null) return;
        cancelOptimisticRollbackLocked();
        prefs(context).edit()
            .putString(KEY_TITLE, "")
            .putString(KEY_ARTIST, "")
            .putString(KEY_ALBUM, "")
            .putString(KEY_SONG_KEY, "")
            .putString(KEY_COVER_URL, "")
            .putString(KEY_LYRIC_SONG_KEY, "")
            .putBoolean(KEY_PLAYING, false)
            .putLong(KEY_OPTIMISTIC_UNTIL, 0L)
            .putLong(KEY_POSITION_MS, 0L)
            .putLong(KEY_DURATION_MS, 0L)
            .apply();
        File lyricFile = new File(context.getFilesDir(), LYRIC_FILE_NAME);
        if (lyricFile.exists()) lyricFile.delete();
        cachedLyrics = null;
        lastSavedLyricKey = "";
        lastSavedLyricJson = null;
        refreshAllWidgetsIfChanged(context);
    }

    static synchronized void refreshAllWidgetsIfChanged(Context context) {
        if (context == null) return;
        Snapshot snapshot = readSnapshot(context);
        int progressBucket = snapshot.durationMs > 0L
            ? (int) Math.min(PROGRESS_BUCKET_COUNT, (snapshot.positionMs * PROGRESS_BUCKET_COUNT) / snapshot.durationMs)
            : 0;
        String signature = TextUtils.join("|", new String[]{
            snapshot.title,
            snapshot.artist,
            String.valueOf(snapshot.playing),
            String.valueOf(progressBucket),
            snapshot.lyricLine,
            snapshot.coverFile != null ? snapshot.coverFile.getName() : "",
            snapshot.launchTarget
        });
        if (signature.equals(lastRenderedSignature)) return;
        lastRenderedSignature = signature;
        FoliaMusicWidgetProvider.refreshAllWidgets(context);
    }

    static Snapshot readSnapshot(Context context) {
        SharedPreferences p = prefs(context);
        long durationMs = p.getLong(KEY_DURATION_MS, 0L);
        // After a force-stop or process reclaim no onDestroy runs, leaving playing=true on disk.
        // Only a live playback service may extrapolate position or show the playing state.
        boolean confirmedPlaying = p.getBoolean(KEY_PLAYING, false) && FoliaPlaybackService.isRunning();
        long now = SystemClock.elapsedRealtime();
        long optimisticUntil = p.getLong(KEY_OPTIMISTIC_UNTIL, 0L);
        boolean optimisticActive = optimisticUntil > now && (optimisticUntil - now) <= OPTIMISTIC_TTL_MS;
        boolean playing = optimisticActive
            ? p.getBoolean(KEY_OPTIMISTIC_PLAYING, confirmedPlaying)
            : confirmedPlaying;
        long positionMs = resolvePositionMs(p, confirmedPlaying);
        String songKey = safe(p.getString(KEY_SONG_KEY, ""));
        String lyricKey = safe(p.getString(KEY_LYRIC_SONG_KEY, ""));
        List<LyricLine> lines = !songKey.isEmpty() && songKey.equals(lyricKey)
            ? readLyricFile(context)
            : Collections.<LyricLine>emptyList();
        int activeIndex = findActiveLineIndex(lines, positionMs);
        String lyric = activeIndex >= 0 ? lines.get(activeIndex).text : "";
        String coverUrl = safe(p.getString(KEY_COVER_URL, ""));
        File coverFile = null;
        if (!coverUrl.isEmpty()) {
            File candidate = new File(
                new File(context.getFilesDir(), COVER_DIR_NAME),
                hashKey(coverUrl) + ".png"
            );
            if (candidate.isFile() && candidate.length() > 0L) coverFile = candidate;
        }
        return new Snapshot(
            safe(p.getString(KEY_TITLE, "")),
            safe(p.getString(KEY_ARTIST, "")),
            safe(p.getString(KEY_ALBUM, "")),
            songKey,
            playing,
            positionMs,
            durationMs,
            fallback(p.getString(KEY_LAUNCH_TARGET, "auto"), "auto"),
            lyric,
            coverFile
        );
    }

    /** Last line whose start time has been reached; -1 before the first line (intro). */
    static int findActiveLineIndex(List<LyricLine> lines, long positionMs) {
        if (lines == null || lines.isEmpty()) return -1;
        int low = 0;
        int high = lines.size() - 1;
        int match = -1;
        while (low <= high) {
            int middle = (low + high) >>> 1;
            if (lines.get(middle).startMs <= positionMs) {
                match = middle;
                low = middle + 1;
            } else {
                high = middle - 1;
            }
        }
        return match;
    }

    private static long resolvePositionMs(SharedPreferences p, boolean playing) {
        long base = Math.max(0L, p.getLong(KEY_POSITION_MS, 0L));
        long duration = p.getLong(KEY_DURATION_MS, 0L);
        long position = base;
        if (playing) {
            long now = SystemClock.elapsedRealtime();
            long delta = now - p.getLong(KEY_POSITION_CLOCK, now);
            if (delta >= 0L && delta <= POSITION_STALE_LIMIT_MS) position = base + delta;
        }
        if (duration > 0L) position = Math.min(position, duration);
        return Math.max(0L, position);
    }

    private static List<LyricLine> readLyricFile(Context context) {
        File file = new File(context.getFilesDir(), LYRIC_FILE_NAME);
        if (!file.isFile()) return Collections.emptyList();
        CachedLyrics cached = cachedLyrics;
        if (cached != null && cached.fileModified == file.lastModified()) return cached.lines;
        try {
            byte[] bytes = readAllBytes(file);
            List<LyricLine> parsed = parseLines(new String(bytes, StandardCharsets.UTF_8));
            cachedLyrics = new CachedLyrics(file.lastModified(), parsed);
            return parsed;
        } catch (Exception ignored) {
            return Collections.emptyList();
        }
    }

    private static byte[] readAllBytes(File file) throws java.io.IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        byte[] chunk = new byte[8192];
        int read;
        try (InputStream input = new FileInputStream(file)) {
            while ((read = input.read(chunk)) != -1) {
                buffer.write(chunk, 0, read);
            }
        }
        return buffer.toByteArray();
    }

    static String resolveLaunchTarget(Context context) {
        if (context == null) return "auto";
        String value = prefs(context).getString(KEY_LAUNCH_TARGET, "auto");
        if (value == null || value.trim().isEmpty()) return "auto";
        return value;
    }

    static String resolveConcreteLaunchTarget(Context context) {
        return resolveConcreteLaunchTarget(context, resolveLaunchTarget(context));
    }

    static String resolveConcreteLaunchTarget(Context context, String rawTarget) {
        if ("car".equals(rawTarget) || "tv".equals(rawTarget) || "phone".equals(rawTarget)) {
            return rawTarget;
        }
        if (context == null) return "phone";
        if (EntryActivity.isAutomotiveSurface(context)) return "car";
        if (EntryActivity.isTelevisionSurface(context)) return "tv";
        return "phone";
    }

    private static List<LyricLine> parseLines(String rawJson) {
        List<LyricLine> result = new ArrayList<>();
        if (rawJson == null || rawJson.trim().isEmpty()) return result;
        try {
            JSONArray array = new JSONArray(rawJson);
            for (int i = 0; i < array.length() && result.size() < MAX_LYRIC_LINES; i += 1) {
                JSONArray row = array.optJSONArray(i);
                if (row == null) continue;
                long startMs = Math.max(0L, row.optLong(0, -1L));
                String text = cleanText(row.optString(1, ""));
                if (text.isEmpty()) continue;
                long previous = result.isEmpty() ? 0L : result.get(result.size() - 1).startMs;
                if (!result.isEmpty() && startMs < previous) startMs = previous;
                result.add(new LyricLine(startMs, text));
            }
        } catch (Exception ignored) {
            return new ArrayList<>();
        }
        return result;
    }

    private static Bitmap roundCover(Bitmap source, int sizePx) {
        int width = source.getWidth();
        int height = source.getHeight();
        int crop = Math.min(width, height);
        int left = Math.max(0, (width - crop) / 2);
        int top = Math.max(0, (height - crop) / 2);
        Bitmap square = Bitmap.createBitmap(source, left, top, crop, crop);
        Bitmap scaled = crop == sizePx ? square : Bitmap.createScaledBitmap(square, sizePx, sizePx, true);
        Bitmap output = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(output);
        BitmapShader shader = new BitmapShader(scaled, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setShader(shader);
        float radius = sizePx * 0.18f;
        canvas.drawRoundRect(0f, 0f, sizePx, sizePx, radius, radius, paint);
        if (scaled != square) scaled.recycle();
        if (square != source) square.recycle();
        return output;
    }

    private static void pruneCoverFiles(File dir) {
        File[] files = dir.listFiles();
        if (files == null || files.length <= KEEP_COVER_FILES) return;
        List<File> list = new ArrayList<>();
        Collections.addAll(list, files);
        list.sort((a, b) -> Long.compare(b.lastModified(), a.lastModified()));
        for (int i = KEEP_COVER_FILES; i < list.size(); i += 1) {
            list.get(i).delete();
        }
    }

    private static String cleanText(String value) {
        String flat = safe(value).replace('\n', ' ').replace('\r', ' ').trim();
        return flat.length() > MAX_LYRIC_TEXT_LENGTH ? flat.substring(0, MAX_LYRIC_TEXT_LENGTH) : flat;
    }

    private static String safe(String value) {
        return value == null ? "" : value;
    }

    private static String fallback(String value, String fallback) {
        return value == null || value.trim().isEmpty() ? fallback : value;
    }

    private static String hashKey(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder builder = new StringBuilder();
            for (int i = 0; i < 12; i += 1) {
                builder.append(String.format(Locale.US, "%02x", hash[i]));
            }
            return builder.toString();
        } catch (Exception ignored) {
            return String.valueOf(value.hashCode());
        }
    }
}
