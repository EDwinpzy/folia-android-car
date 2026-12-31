package top.izuna.foliamajor;

import android.media.MediaRouter;
import android.media.MediaRouter.RouteInfo;
import android.view.Display;

import org.junit.Test;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

// Exercise the fail-closed policy without opening a window on a real vehicle.
public final class CarPresentationLyricsTest {
    private static final int TV = RouteInfo.DEVICE_TYPE_TV;
    private static final int REMOTE = RouteInfo.PLAYBACK_TYPE_REMOTE;
    private static final int VIDEO = MediaRouter.ROUTE_TYPE_LIVE_VIDEO;
    private static final int PRESENT = Display.FLAG_PRESENTATION;
    private static final int ON = Display.STATE_ON;

    @Test
    public void requiresRemoteVideoTv() {
        assertTrue(CarPresentationLyrics.remoteTv(TV, REMOTE, VIDEO, "Living room"));
        assertFalse(CarPresentationLyrics.remoteTv(RouteInfo.DEVICE_TYPE_UNKNOWN, REMOTE, VIDEO, "TV"));
        assertFalse(CarPresentationLyrics.remoteTv(TV, RouteInfo.PLAYBACK_TYPE_LOCAL, VIDEO, "TV"));
        assertFalse(CarPresentationLyrics.remoteTv(TV, REMOTE, MediaRouter.ROUTE_TYPE_LIVE_AUDIO, "TV"));
    }

    @Test
    public void requiresMatchingPublicActiveSecondaryPresentation() {
        assertTrue(CarPresentationLyrics.eligible(2, 2, PRESENT, ON, "TV"));
        assertFalse(CarPresentationLyrics.eligible(0, 0, PRESENT, ON, "TV"));
        assertFalse(CarPresentationLyrics.eligible(-1, -1, PRESENT, ON, "TV"));
        assertFalse(CarPresentationLyrics.eligible(2, 3, PRESENT, ON, "TV"));
        assertFalse(CarPresentationLyrics.eligible(2, 2, 0, ON, "TV"));
        assertFalse(CarPresentationLyrics.eligible(2, 2, PRESENT | Display.FLAG_PRIVATE, ON, "TV"));
        assertFalse(CarPresentationLyrics.eligible(2, 2, PRESENT | Display.FLAG_ROUND, ON, "TV"));
        assertFalse(CarPresentationLyrics.eligible(2, 2, PRESENT, Display.STATE_OFF, "TV"));
        assertFalse(CarPresentationLyrics.eligible(2, 2, PRESENT, Display.STATE_UNKNOWN, "TV"));
    }

    @Test
    public void rejectsSafetyOrMissingNamesOnEitherSide() {
        for (String name : new String[]{null, " ", "仪表盘", "HUD", "Driver", "CLUSTER", "儀表"}) {
            assertFalse(CarPresentationLyrics.remoteTv(TV, REMOTE, VIDEO, name));
            assertFalse(CarPresentationLyrics.eligible(2, 2, PRESENT, ON, name));
        }
    }

    @Test
    public void suppressesStaleOrPausedLyrics() {
        FoliaWidgetStore.Snapshot active = snapshot(true);
        assertEquals("line", CarPresentationLyrics.currentLine("song", 5100, active));
        assertEquals("", CarPresentationLyrics.currentLine("other", 5000, active));
        assertEquals("", CarPresentationLyrics.currentLine("song", 3000, active));
        assertEquals("", CarPresentationLyrics.currentLine("song", 7000, active));
        assertEquals("", CarPresentationLyrics.currentLine("song", 5000, snapshot(false)));
    }

    private static FoliaWidgetStore.Snapshot snapshot(boolean playing) {
        return new FoliaWidgetStore.Snapshot("", "", "", "song", playing, 5000, 9000,
            "car", " line ", null);
    }
}
