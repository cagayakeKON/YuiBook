package app.yuibook.reader;

import static org.junit.Assert.*;
import org.junit.Test;

public class ReaderVolumeKeysTest {
    @Test public void oneTurnEvenWhenHeldOrPlaybackStarts() {
        ReaderVolumeKeys keys = new ReaderVolumeKeys();
        assertEquals(1, keys.down(true, false, true));
        assertEquals(0, keys.down(true, true, false));
        assertTrue(keys.up(true));
        assertEquals(-1, keys.down(false, false, true));
        assertTrue(keys.up(false));
        assertFalse(keys.up(false));
    }

    @Test public void volumePressCannotBecomePageTurnAfterPause() {
        ReaderVolumeKeys keys = new ReaderVolumeKeys();
        assertEquals(ReaderVolumeKeys.SYSTEM, keys.down(false, false, false));
        assertEquals(ReaderVolumeKeys.SYSTEM, keys.down(false, true, true));
        assertFalse(keys.up(false));
        assertEquals(-1, keys.down(false, false, true));
        assertTrue(keys.up(false));
    }
}
