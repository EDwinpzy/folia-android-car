package top.izuna.foliamajor;

import android.app.Activity;
import android.net.Uri;

import androidx.media3.common.Player;

import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import org.json.JSONArray;

/** Dispatches car audio bridge calls to the active playback service. */
final class CarAudioBridge {
    private CarAudioBridge() {}

    static void dispatch(Activity activity, LocalAudioServer server, PluginCall call) {
        if (!(activity instanceof CarActivity)) {
            call.reject("Car playback is unavailable");
            return;
        }
        activity.runOnUiThread(() -> {
            FoliaPlaybackService service = FoliaPlaybackService.foregroundInstance();
            String request = call.getString("request", "");
            String action = call.getString("action", "");
            double seconds = call.getDouble("position", 0.0);
            if (service == null || request.isEmpty() || request.length() > 80) {
                call.resolve(new JSObject().put("accepted", false));
                return;
            }
            if ("effects".equals(action)) {
                boolean eqEnabled = Boolean.TRUE.equals(call.getBoolean("eqEnabled", false));
                double loudnessGainDb = call.getDouble("loudnessGainDb", 0.0);
                boolean fadeEnabled = !Boolean.FALSE.equals(call.getBoolean("fadeEnabled", true));
                JSONArray gainsArray = call.getArray("gains");
                double[] gains = new double[CarAudioEffectsProcessor.BAND_FREQUENCIES_HZ.length];
                if (gainsArray != null) {
                    int count = Math.min(gains.length, gainsArray.length());
                    for (int i = 0; i < count; i++) {
                        gains[i] = gainsArray.optDouble(i, 0.0);
                    }
                }
                service.setCarAudioEffects(eqEnabled, gains, loudnessGainDb, fadeEnabled);
                String navAudioMode = call.getString("navAudioMode");
                if (navAudioMode != null) {
                    service.setCarNavigationAudioMode(navAudioMode);
                }
                call.resolve(new JSObject().put("accepted", true));
                return;
            }
            long position = Double.isFinite(seconds) ? (long) (Math.max(0.0, seconds) * 1000.0) : 0L;
            if ("load".equals(action)) {
                Uri uri = Uri.parse(call.getString("url", ""));
                String path = uri.getEncodedPath();
                boolean local = server != null && "http".equals(uri.getScheme())
                    && "127.0.0.1".equals(uri.getHost()) && uri.getPort() == server.getPort()
                    && uri.getPort() > 0 && uri.getEncodedUserInfo() == null && path != null
                    && (path.startsWith("/audio/") || server.isRegisteredRemoteAudioPath(path));
                boolean accepted = local && service.loadCarAudio(uri, call.getString("songKey", ""),
                    request, position, Boolean.TRUE.equals(call.getBoolean("play", false)));
                call.resolve(new JSObject().put("accepted", accepted));
                return;
            }
            Player player = service.carAudioPlayer(request);
            if (player == null) {
                call.resolve(new JSObject().put("accepted", false));
                return;
            }
            switch (action) {
                case "release": service.stopCarAudio(request); break;
                case "play": service.handleCarAudioAction("play"); break;
                case "pause": player.pause(); break;
                case "spectrum":
                    call.resolve(new JSObject().put("accepted", true)
                        .put("pcm", player.isPlaying() ? service.readCarSpectrumSamples() : null));
                    return;
                case "seek":
                    long duration = player.getDuration();
                    player.seekTo(duration < 0L ? position : Math.min(position, duration));
                    break;
                case "state":
                    String state = player.getPlayerError() != null ? "error"
                        : player.getPlaybackState() == Player.STATE_ENDED ? "ended"
                        : player.isPlaying() ? "playing"
                        : player.getPlaybackState() == Player.STATE_BUFFERING ? "loading"
                        : "paused";
                    call.resolve(new JSObject().put("accepted", true)
                        .put("state", state)
                        .put("playWhenReady", player.getPlayWhenReady())
                        .put("position", player.getCurrentPosition() / 1000.0)
                        .put("duration", Math.max(0L, player.getDuration()) / 1000.0));
                    return;
                default: call.reject("Unknown car playback action"); return;
            }
            call.resolve(new JSObject().put("accepted", true));
        });
    }
}
