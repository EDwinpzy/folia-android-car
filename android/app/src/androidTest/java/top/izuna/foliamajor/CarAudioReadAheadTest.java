package top.izuna.foliamajor;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;

import android.content.Context;
import android.net.Uri;

import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSpec;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/** Exercises the prefix cache with a local, deterministic byte stream. */
@RunWith(AndroidJUnit4.class)
@UnstableApi
public class CarAudioReadAheadTest {
    @Test public void playbackReadsTheWarmedPrefixWithoutAnotherHttpRequest() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        byte[] payload = new byte[512 * 1024];
        Arrays.fill(payload, (byte) 37);
        AtomicInteger requests = new AtomicInteger();
        var serverWorker = Executors.newSingleThreadExecutor();
        try (ServerSocket listener = new ServerSocket(0, 2, InetAddress.getByName("127.0.0.1"))) {
            listener.setSoTimeout(8000);
            var served = serverWorker.submit(() -> {
                try (Socket client = listener.accept()) {
                    client.setSoTimeout(5000);
                    var headers = new BufferedReader(new InputStreamReader(client.getInputStream(), StandardCharsets.US_ASCII));
                    String line;
                    while ((line = headers.readLine()) != null && !line.isEmpty()) {}
                    requests.incrementAndGet();
                    int count = 384 * 1024;
                    var output = client.getOutputStream();
                    output.write(("HTTP/1.1 206 Partial Content\r\n"
                        + "Content-Range: bytes 0-" + (count - 1) + "/" + payload.length + "\r\n"
                        + "Content-Length: " + count + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
                    output.write(payload, 0, count);
                }
                return null;
            });
            Uri uri = Uri.parse("http://127.0.0.1:" + listener.getLocalPort() + "/remote-audio/" + UUID.randomUUID());
            CarAudioReadAhead cache = CarAudioReadAhead.get(context);
            cache.preload(uri, "test-prefix").get(8, TimeUnit.SECONDS);
            served.get(8, TimeUnit.SECONDS);
            listener.close();

            DataSpec spec = new DataSpec.Builder().setUri(uri).setPosition(128).setLength(64).build();
            DataSource source = cache.playbackSource().createDataSource();
            byte[] fromCache = new byte[64];
            try {
                assertEquals(64L, source.open(spec));
                int read = 0;
                while (read < fromCache.length) {
                    int size = source.read(fromCache, read, fromCache.length - read);
                    if (size < 0) break;
                    read += size;
                }
                assertEquals(fromCache.length, read);
            } finally {
                source.close();
            }
            assertArrayEquals(Arrays.copyOfRange(payload, 128, 192), fromCache);
            assertEquals(1, requests.get());
        } finally {
            serverWorker.shutdownNow();
        }
    }
}
