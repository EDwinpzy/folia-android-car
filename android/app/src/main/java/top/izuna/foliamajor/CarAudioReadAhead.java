package top.izuna.foliamajor;

import android.content.Context;
import android.net.Uri;
import android.util.Log;

import androidx.media3.common.util.UnstableApi;
import androidx.media3.database.StandaloneDatabaseProvider;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.cache.CacheDataSource;
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor;
import androidx.media3.datasource.cache.SimpleCache;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Future;
import java.util.concurrent.Executors;

/** Warms a bounded prefix of a registered loopback stream for the next native playback. */
@UnstableApi
final class CarAudioReadAhead {
    private static final long PREFIX_BYTES = 384L * 1024;
    private static final long CACHE_BYTES = 4 * PREFIX_BYTES;
    private static final ExecutorService WORKER = Executors.newSingleThreadExecutor();
    private static final String SESSION_KEY = UUID.randomUUID().toString();
    private static CarAudioReadAhead instance;
    private final Context app;
    private final DefaultDataSource.Factory upstream;
    private volatile CacheDataSource.Factory cachedPlayback;
    private CacheDataSource.Factory preloadSource;
    private String activeRequest;

    private CarAudioReadAhead(Context context) {
        app = context.getApplicationContext();
        upstream = new DefaultDataSource.Factory(app, new DefaultHttpDataSource.Factory());
    }

    private void initializeCache() {
        if (preloadSource != null) return;
        SimpleCache cache = new SimpleCache(new File(app.getCacheDir(), "car-audio-prefix"),
            new LeastRecentlyUsedCacheEvictor(CACHE_BYTES), new StandaloneDatabaseProvider(app));
        preloadSource = new CacheDataSource.Factory().setCache(cache).setCacheKeyFactory(CarAudioReadAhead::cacheKey)
            .setUpstreamDataSourceFactory(new DefaultHttpDataSource.Factory()
                .setConnectTimeoutMs(3000).setReadTimeoutMs(3000));
        cachedPlayback = new CacheDataSource.Factory().setCache(cache).setCacheKeyFactory(CarAudioReadAhead::cacheKey)
            .setUpstreamDataSourceFactory(upstream).setCacheWriteDataSinkFactory(null)
            .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR);
    }

    private static String cacheKey(DataSpec spec) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                .digest((SESSION_KEY + spec.uri).getBytes(StandardCharsets.UTF_8));
            return android.util.Base64.encodeToString(digest, android.util.Base64.NO_WRAP);
        } catch (NoSuchAlgorithmException unavailable) {
            throw new IllegalStateException(unavailable);
        }
    }

    static synchronized CarAudioReadAhead get(Context context) {
        if (instance == null) instance = new CarAudioReadAhead(context);
        return instance;
    }

    DataSource.Factory playbackSource() {
        return () -> {
            CacheDataSource.Factory ready = cachedPlayback;
            return ready == null ? upstream.createDataSource() : ready.createDataSource();
        };
    }

    synchronized Future<?> preload(Uri uri, String request) {
        activeRequest = request;
        return WORKER.submit(() -> warm(uri, request));
    }

    private void warm(Uri uri, String request) {
        try {
            synchronized (this) {
                if (!request.equals(activeRequest)) return;
            }
            initializeCache();
            DataSpec spec = new DataSpec.Builder().setUri(uri).build();
            DataSource reader = preloadSource.createDataSource();
            try {
                // Open without a bounded DataSpec so Media3 records the complete media length.
                // Only read and cache the prefix, leaving the rest for ordinary playback.
                reader.open(spec);
                byte[] buffer = new byte[16 * 1024];
                long remaining = PREFIX_BYTES;
                while (remaining > 0 && isCurrent(request)) {
                    int count = reader.read(buffer, 0, (int) Math.min(buffer.length, remaining));
                    if (count <= 0) break;
                    remaining -= count;
                }
            } finally {
                reader.close();
            }
        } catch (IOException ignored) {
            // Ordinary playback can still open the stream directly.
        } catch (RuntimeException error) {
            Log.w("CarAudioReadAhead", "Unable to warm the next audio source", error);
        } finally {
            synchronized (this) {
                if (request.equals(activeRequest)) {
                    activeRequest = null;
                }
            }
        }
    }

    private synchronized boolean isCurrent(String request) {
        return request.equals(activeRequest);
    }

    synchronized void cancel(String request) {
        if (isCurrent(request)) activeRequest = null;
    }
}
