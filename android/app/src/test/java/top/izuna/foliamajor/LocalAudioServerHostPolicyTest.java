package top.izuna.foliamajor;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class LocalAudioServerHostPolicyTest {

    @Test
    public void allowsQqMusicAudioCdnHostsAndUsesQqReferer() {
        assertTrue(LocalAudioServer.isRemoteAudioHostAllowed("ws.stream.qqmusic.qq.com"));
        assertTrue(LocalAudioServer.isRemoteAudioHostAllowed("dl.stream.qqmusic.qq.com"));
        assertTrue(LocalAudioServer.isRemoteAudioHostAllowed("aqqmusic.tc.qq.com"));
        assertEquals("https://y.qq.com/", LocalAudioServer.refererForHost("ws.stream.qqmusic.qq.com"));
        assertEquals("https://y.qq.com/", LocalAudioServer.refererForHost("aqqmusic.tc.qq.com"));
    }

    @Test
    public void preservesExistingHostsAndRejectsArbitraryHosts() {
        assertTrue(LocalAudioServer.isRemoteAudioHostAllowed("fs.youthandroid2.kugou.com"));
        assertTrue(LocalAudioServer.isRemoteAudioHostAllowed("m701.music.126.net"));
        assertEquals("https://www.kugou.com/", LocalAudioServer.refererForHost("fs.youthandroid2.kugou.com"));
        assertEquals("https://music.163.com/", LocalAudioServer.refererForHost("m701.music.126.net"));
        assertFalse(LocalAudioServer.isRemoteAudioHostAllowed("example.com"));
    }
}
