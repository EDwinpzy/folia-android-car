package top.izuna.foliamajor;

import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

// One short-lived checkpoint for an Android sticky restart. Never used for launcher or boot playback.
final class CarPlaybackRecovery {
    private static final String ALIAS = "folia-car-active-playback";
    private static final long MAX_AGE_MS = 45_000L;
    private static final ExecutorService IO = Executors.newSingleThreadExecutor();
    private final Context app;
    private final AtomicFile file;
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile long revision;
    private boolean cleared;
    private final Object commitLock = new Object();

    CarPlaybackRecovery(Context context) {
        app = context.getApplicationContext();
        file = new AtomicFile(new File(app.getNoBackupFilesDir(), "car-active-playback.bin"));
    }

    static final class Track {
        final Uri uri;
        final JSONObject data;

        Track(Uri uri, JSONObject data) {
            this.uri = uri;
            this.data = data;
        }
    }

    private int bootCount() {
        return Settings.Global.getInt(app.getContentResolver(), Settings.Global.BOOT_COUNT, -1);
    }

    static boolean recent(int boot, int savedBoot, long age) {
        return boot >= 0 && boot == savedBoot && age >= 0 && age <= MAX_AGE_MS;
    }

    // Revoke synchronously so a kill immediately after a pause cannot replay a stale checkpoint.
    void clear() {
        if (cleared) return;
        cleared = true;
        synchronized (commitLock) {
            revision++;
            file.delete();
        }
    }

    void save(String source, String key, String title, String artist, String album, long position, long duration,
              String queue) {
        if (source == null || key.isEmpty()) {
            clear();
            return;
        }
        cleared = false;
        long version = ++revision;
        long time = SystemClock.elapsedRealtime();
        IO.execute(() -> {
            if (version != revision) return;
            try {
                JSONObject data = new JSONObject().put("boot", bootCount()).put("time", time)
                    .put("source", source).put("key", key).put("title", title).put("artist", artist)
                    .put("album", album).put("position", position).put("duration", duration).put("queue", queue);
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.ENCRYPT_MODE, key(true));
                byte[] sealed = cipher.doFinal(data.toString().getBytes(StandardCharsets.UTF_8));
                if (version != revision) return;
                FileOutputStream out = file.startWrite();
                try {
                    out.write(cipher.getIV());
                    out.write(sealed);
                    out.getFD().sync();
                    synchronized (commitLock) {
                        if (version == revision) file.finishWrite(out);
                        else file.failWrite(out);
                    }
                } catch (Exception error) {
                    file.failWrite(out);
                    throw error;
                }
            } catch (Exception unavailable) {
                // A locked Keystore or full disk must never interrupt the actual player.
                file.delete();
            }
        });
    }

    void consume(Consumer<Track> result) {
        long version = ++revision;
        cleared = false;
        IO.execute(() -> {
            Track track = read();
            file.delete();
            main.post(() -> {
                if (version == revision) result.accept(track);
            });
        });
    }

    private Track read() {
        try {
            byte[] bytes = file.readFully();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, bytes, 0, 12));
            JSONObject data = new JSONObject(new String(cipher.doFinal(bytes, 12, bytes.length - 12),
                StandardCharsets.UTF_8));
            long age = SystemClock.elapsedRealtime() - data.getLong("time");
            if (!recent(bootCount(), data.getInt("boot"), age)) return null;
            return new Track(LocalAudioServer.forCar(app).reopenSource(data.getString("source")), data);
        } catch (Exception missingOrInvalid) {
            return null;
        }
    }

    private static SecretKey key(boolean create) throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        SecretKey saved = (SecretKey) store.getKey(ALIAS, null);
        if (saved != null || !create) return saved;
        KeyGenerator generator = KeyGenerator.getInstance("AES", "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).build());
        return generator.generateKey();
    }
}
