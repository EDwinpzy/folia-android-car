package top.izuna.foliamajor;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Presentation;
import android.content.Context;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.hardware.display.DisplayManager;
import android.media.MediaRouter;
import android.media.MediaRouter.RouteInfo;
import android.text.TextUtils;
import android.view.Display;
import android.view.Gravity;
import android.view.Window;
import android.view.WindowManager;
import android.widget.TextView;

import java.util.Locale;

// Main-thread, optional lyrics for a selected external TV. Never select or change a route.
final class CarPresentationLyrics {
    private static Display confirmed;
    private final Context context;
    private Presentation presentation;
    private TextView caption;

    CarPresentationLyrics(Context context) {
        this.context = context;
    }

    static void revoke() {
        confirmed = null;
    }

    static boolean approved(Context context) {
        if (confirmed == null) return false;
        Display selected = selectedDisplay(context);
        if (!confirmed.isValid() || selected == null || selected.getDisplayId() != confirmed.getDisplayId()
            || !confirmed.getName().equals(selected.getName())) revoke();
        return confirmed != null;
    }

    // Confirmation lasts only for this process and the approved display.
    static void confirm(Activity activity, Runnable accept, Runnable cancel) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
            cancel.run();
            return;
        }
        Display target = selectedDisplay(activity);
        AlertDialog.Builder dialog = new AlertDialog.Builder(activity).setOnCancelListener(d -> cancel.run());
        if (target == null) {
            dialog.setMessage(R.string.car_no_display).setPositiveButton(android.R.string.ok, (d, i) -> cancel.run());
        } else {
            dialog.setMessage(activity.getString(R.string.car_confirm_display, target.getName()))
                .setNegativeButton(android.R.string.cancel, (d, i) -> cancel.run())
                .setPositiveButton(android.R.string.ok, (d, i) -> {
                    confirmed = target;
                    if (approved(activity)) accept.run();
                    else cancel.run();
                });
        }
        try {
            dialog.show();
        } catch (WindowManager.BadTokenException unavailable) {
            cancel.run();
        }
    }

    void update(String songKey, long positionMs, boolean playing) {
        if (!playing || songKey == null || songKey.trim().isEmpty() || positionMs < 0) {
            close();
            return;
        }
        try {
            Display target = approved(context) ? confirmed : null;
            if (target == null) {
                close();
                return;
            }
            FoliaWidgetStore.Snapshot snapshot = FoliaWidgetStore.readSnapshot(context);
            String line = currentLine(songKey, positionMs, snapshot);
            if (line.isEmpty()) {
                close();
                return;
            }
            if (presentation == null || !presentation.isShowing()
                || !presentation.getDisplay().isValid()
                || presentation.getDisplay().getDisplayId() != target.getDisplayId()) {
                close();
                show(target, line);
            } else if (!line.contentEquals(caption.getText())) {
                caption.setText(line);
            }
        } catch (RuntimeException unavailable) {
            // An OEM may reject service windows or remove the route between lookup and show.
            close();
        }
    }

    // A presentation flag alone also occurs on built-in automotive displays.
    private static Display selectedDisplay(Context context) {
        try {
            return findDisplay(context);
        } catch (RuntimeException unavailable) {
            return null;
        }
    }

    private static Display findDisplay(Context context) {
        MediaRouter router = context.getSystemService(MediaRouter.class);
        DisplayManager manager = context.getSystemService(DisplayManager.class);
        if (router == null || manager == null) return null;
        RouteInfo route = router.getSelectedRoute(MediaRouter.ROUTE_TYPE_LIVE_VIDEO);
        if (route == null || route == router.getDefaultRoute() || !route.isEnabled()
            || route.isConnecting() || !remoteTv(route.getDeviceType(), route.getPlaybackType(),
                route.getSupportedTypes(), route.getName())) return null;
        Display selected = route.getPresentationDisplay();
        if (selected == null || !selected.isValid()) return null;
        for (Display display : manager.getDisplays(DisplayManager.DISPLAY_CATEGORY_PRESENTATION)) {
            if (display != null && display.isValid()
                && eligible(display.getDisplayId(), selected.getDisplayId(), display.getFlags(),
                    display.getState(), display.getName())) return display;
        }
        return null;
    }

    static boolean remoteTv(int device, int playback, int types, CharSequence name) {
        return device == RouteInfo.DEVICE_TYPE_TV && playback == RouteInfo.PLAYBACK_TYPE_REMOTE
            && (types & MediaRouter.ROUTE_TYPE_LIVE_VIDEO) != 0 && allowedName(name);
    }

    static boolean eligible(int id, int selectedId, int flags, int state, String name) {
        return id > Display.DEFAULT_DISPLAY && id == selectedId && state == Display.STATE_ON
            && (flags & Display.FLAG_PRESENTATION) != 0
            && (flags & (Display.FLAG_PRIVATE | Display.FLAG_ROUND)) == 0 && allowedName(name);
    }

    private static boolean allowedName(CharSequence name) {
        if (name == null) return false;
        String value = name.toString().trim().toLowerCase(Locale.ROOT);
        return !value.isEmpty() && !value.contains("cluster") && !value.contains("instrument")
            && !value.contains("driver") && !value.contains("dashboard") && !value.contains("hud")
            && !value.contains("head-up") && !value.contains("cockpit") && !value.contains("仪表")
            && !value.contains("儀表") && !value.contains("抬头") && !value.contains("抬頭");
    }

    // The widget resolves its own clock. Suppress stale snapshots during track changes and seeks.
    static String currentLine(String songKey, long positionMs, FoliaWidgetStore.Snapshot snapshot) {
        if (!snapshot.playing || !songKey.equals(snapshot.songKey) || snapshot.positionMs < 0
            || Math.abs(positionMs - snapshot.positionMs) > 1000L || snapshot.lyricLine == null) return "";
        return snapshot.lyricLine.trim();
    }

    private void show(Display display, String line) {
        presentation = new Presentation(context, display) {
            @Override
            public void onDisplayChanged() {
                // Revalidate the entire route on the next tick.
                cancel();
            }
        };
        Window window = presentation.getWindow();
        if (window == null) {
            close();
            return;
        }
        window.requestFeature(Window.FEATURE_NO_TITLE);
        window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        window.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
        window.addFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
            | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE);
        window.setGravity(Gravity.BOTTOM);
        caption = new TextView(presentation.getContext());
        caption.setGravity(Gravity.CENTER);
        caption.setTextSize(28);
        caption.setTextColor(Color.WHITE);
        caption.setShadowLayer(5f, 0f, 2f, Color.BLACK);
        caption.setMaxLines(2);
        caption.setEllipsize(TextUtils.TruncateAt.END);
        caption.setText(line);
        presentation.setContentView(caption);
        window.setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.WRAP_CONTENT);
        presentation.show();
    }

    void close() {
        Presentation old = presentation;
        presentation = null;
        caption = null;
        if (old == null) return;
        try {
            old.dismiss();
        } catch (RuntimeException removed) {
            // The display may have disappeared while Android was dismissing the presentation.
        }
    }
}
