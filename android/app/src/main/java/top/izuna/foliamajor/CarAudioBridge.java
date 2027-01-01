package top.izuna.foliamajor;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;

import androidx.core.content.ContextCompat;
import androidx.media3.common.Player;

import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;

/** Dispatches car audio bridge calls to the active playback service. */
final class CarAudioBridge {
    private CarAudioBridge() {}

    static void dispatch(Activity activity, LocalAudioServer server, PluginCall call) {
        if (!(activity instanceof CarActivity)) {
            call.reject("Car playback is unavailable");
            return;
        }
        activity.runOnUiThread(() -> {
            if (activity.isDestroyed()) {
                call.resolve(new JSObject().put("accepted", false));
                return;
            }
            FoliaPlaybackService service = FoliaPlaybackService.foregroundInstance();
            String request = call.getString("request", "");
            String action = call.getString("action", "");
            double seconds = call.getDouble("position", 0.0);
            if (request.isEmpty() || request.length() > 80) {
                call.resolve(new JSObject().put("accepted", false));
                return;
            }
            long position = Double.isFinite(seconds) ? (long) (Math.max(0.0, seconds) * 1000.0) : 0L;
            if ("preload".equals(action) || "cancelPreload".equals(action)) {
                if ("cancelPreload".equals(action)) {
                    CarAudioReadAhead.get(activity).cancel(request);
                    call.resolve(new JSObject().put("accepted", true));
                    return;
                }
                Uri uri = Uri.parse(call.getString("url", ""));
                boolean accepted = isLoopbackAudio(server, uri) && server.isRegisteredRemoteAudioPath(uri.getEncodedPath());
                if (accepted) CarAudioReadAhead.get(activity).preload(uri, request);
                call.resolve(new JSObject().put("accepted", accepted));
                return;
            }
            if (service == null) {
                if ("current".equals(action) && FoliaPlaybackService.isRestoring()) {
                    call.resolve(new JSObject().put("accepted", false).put("restoring", true));
                    return;
                }
                if ("load".equals(action)) {
                    String songKey = call.getString("songKey", "");
                    if (songKey != null && !songKey.isEmpty()) {
                        Intent boot = new Intent(activity, FoliaPlaybackService.class);
                        boot.putExtra("songKey", songKey);
                        boot.putExtra("launchTarget", "car");
                        boot.putExtra("playing", Boolean.TRUE.equals(call.getBoolean("play", false)));
                        boot.putExtra("position", position);
                        try {
                            ContextCompat.startForegroundService(activity, FoliaPlaybackService.internalPlaybackUpdate(boot));
                        } catch (Exception ignored) {
                        }
                    }
                }
                call.resolve(new JSObject().put("accepted", false));
                return;
            }
            if ("current".equals(action)) {
                call.resolve(service.currentCarAudio());
                return;
            }
            if ("load".equals(action)) {
                Uri uri = Uri.parse(call.getString("url", ""));
                boolean accepted = isLoopbackAudio(server, uri) && service.loadCarAudio(uri, call.getString("songKey", ""),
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
                case "queue":
                    service.setBackgroundQueue(call.getArray("items"), call.getInt("index", 0),
                        Boolean.TRUE.equals(call.getBoolean("repeat", false)), Boolean.TRUE.equals(call.getBoolean("wrap", false)));
                    break;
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
    private static boolean isLoopbackAudio(LocalAudioServer server, Uri uri) {
        String path = uri.getEncodedPath();
        return server != null && "http".equals(uri.getScheme())
            && "127.0.0.1".equals(uri.getHost()) && uri.getPort() == server.getPort()
            && uri.getPort() > 0 && uri.getEncodedUserInfo() == null && path != null
            && (path.startsWith("/audio/") || server.isRegisteredRemoteAudioPath(path));
    }
}
