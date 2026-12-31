package top.izuna.foliamajor;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import org.junit.Test;

public final class CarSettingsBackupStoreTest {

    @Test
    public void acceptsBoundedJsonObjectPayloads() {
        assertEquals("{}", CarSettingsBackupStore.sanitizeSnapshotJson(" {} "));
        assertEquals(
            "{\"folia_car_player_look\":\"{\\\"dock\\\":\\\"filmWidescreen\\\"}\"}",
            CarSettingsBackupStore.sanitizeSnapshotJson(
                "  {\"folia_car_player_look\":\"{\\\"dock\\\":\\\"filmWidescreen\\\"}\"}\n"
            )
        );
    }

    @Test
    public void rejectsNullNonObjectsAndOversizedPayloads() {
        assertNull(CarSettingsBackupStore.sanitizeSnapshotJson(null));
        assertNull(CarSettingsBackupStore.sanitizeSnapshotJson(""));
        assertNull(CarSettingsBackupStore.sanitizeSnapshotJson("[]"));
        assertNull(CarSettingsBackupStore.sanitizeSnapshotJson("\"text\""));
        assertNull(CarSettingsBackupStore.sanitizeSnapshotJson("{"));

        StringBuilder oversized = new StringBuilder(CarSettingsBackupStore.MAX_SNAPSHOT_CHARS + 16);
        oversized.append("{\"k\":\"");
        for (int index = 0; index < CarSettingsBackupStore.MAX_SNAPSHOT_CHARS; index += 1) {
            oversized.append('a');
        }
        oversized.append("\"}");
        assertNull(CarSettingsBackupStore.sanitizeSnapshotJson(oversized.toString()));
    }
}
