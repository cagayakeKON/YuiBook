package app.yuibook.reader;

import static org.junit.Assert.*;
import org.junit.Test;

public class ReaderVolumeKeysTest {
    @Test public void holdAcceleratesWithoutQueuedCatchUp() {
        ReaderVolumeKeys keys = new ReaderVolumeKeys();
        long first = keys.start(1, 100);
        assertEquals(350, keys.acknowledge(first, 100));
        assertEquals(-1, keys.acknowledge(first, 110));
        assertEquals(200, keys.acknowledge(keys.advance(450), 450));
        assertEquals(100, keys.acknowledge(keys.advance(1100), 1100));
        assertEquals(67, keys.acknowledge(keys.advance(2100), 2100));
        assertEquals(0, keys.acknowledge(keys.advance(2200), 3100));
        assertEquals(67, keys.acknowledge(keys.advance(3100), 3100));
    }

    @Test public void releaseOrFocusLossInvalidatesPendingTurns() {
        ReaderVolumeKeys keys = new ReaderVolumeKeys();
        long first = keys.start(keys.down(true, false, true), 0);
        assertTrue(keys.up(true));
        assertEquals(0, keys.direction());
        assertEquals(-1, keys.acknowledge(first, 400));
        long next = keys.start(keys.down(false, false, true), 500);
        assertEquals(-1, keys.direction());
        assertEquals(-1, keys.acknowledge(first, 600));
        keys.stop();
        assertEquals(-1, keys.acknowledge(next, 610));
        assertEquals(0, keys.down(false, true, true));
        assertTrue(keys.up(false));
    }

    @Test public void systemRepeatsDoNotAddTurns() {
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
