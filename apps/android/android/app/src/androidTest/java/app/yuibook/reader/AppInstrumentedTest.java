package app.yuibook.reader;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.content.Intent;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import app.yuibook.reader.notify.NotifyActionReceiver;
import app.yuibook.reader.notify.NotifyManager;
import app.yuibook.reader.requests.AiBatchManifest;
import app.yuibook.reader.requests.AiQueueStore;
import java.util.Collections;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class AppInstrumentedTest {

    @Test
    public void useAppContext() {
        Context appContext = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertEquals("app.yuibook.reader", appContext.getPackageName());
    }

    @Test
    public void notifyActionReceiverCancelsAiJobWithoutActivity() {
        Context ctx = InstrumentationRegistry.getInstrumentation().getTargetContext();
        String jobId = "inst-cancel-job";
        AiBatchManifest manifest = new AiBatchManifest(
            jobId,
            "explain",
            "yume",
            "Test",
            1,
            Collections.emptyList(),
            "s1",
            0L,
            "running",
            "",
            0,
            System.currentTimeMillis(),
            ""
        );
        AiQueueStore.INSTANCE.saveManifest(ctx, manifest);
        try {
            Intent intent = new Intent(ctx, NotifyActionReceiver.class);
            intent.setAction(NotifyManager.ACTION_CANCEL);
            intent.putExtra(NotifyManager.EXTRA_JOB_ID, jobId);
            intent.putExtra(NotifyManager.EXTRA_KIND, "ai");
            new NotifyActionReceiver().onReceive(ctx, intent);
            assertTrue(AiQueueStore.INSTANCE.isCancelled(ctx, jobId));
            assertEquals("cancelled", AiQueueStore.INSTANCE.loadManifest(ctx, jobId).getStatus());
        } finally {
            AiQueueStore.INSTANCE.drop(ctx, jobId);
        }
    }
}
