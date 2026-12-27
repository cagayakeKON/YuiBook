package app.yuibook.reader.player

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import app.yuibook.reader.BuildConfig
import app.yuibook.reader.MainActivity
import app.yuibook.reader.R
import app.yuibook.reader.SpaceScope
import app.yuibook.reader.notify.NotifyManager
import app.yuibook.reader.vault.SecureVault
import org.json.JSONObject
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicLong

data class NativePlayerState(
    val space: String,
    val playbackSessionId: Long,
    val bookId: String?,
    val sentenceIndex: Int,
    val sentenceId: String?,
    val positionMs: Long,
    val playing: Boolean,
    val buffering: Boolean,
    val waitingGap: Boolean,
    val ended: Boolean,
    val error: String,
    val pauseReason: String,
    val speed: Float,
    val repeatMode: RepeatMode,
    val gapEnabled: Boolean,
)

/**
 * Media3 后台播放服务：
 * - 自带前台通知、锁屏控制、耳机与蓝牙按键（上一句/下一句）
 * - 自动处理来电音频焦点与拔耳机暂停，并向前端上报 pauseReason / buffering / ended / error / playbackSessionId
 * - 独立维护句子时间表、单句播放(playOnly)、单句重复与跟读停顿，网页挂起时照常准确运行
 * - 每 30 秒、暂停、切号与结束时持久化播放进度，清理时按 updatedAt 版本条件清理，避免吞掉并发新进度
 */
@OptIn(UnstableApi::class)
class YuiBookPlaybackService : MediaSessionService() {

    companion object {
        /** Called on the main thread before dispatching a hardware key. */
        @JvmStatic
        fun ownsVolume(): Boolean = activeInstance?.playingOrWaiting() == true

        private const val PREFS = "yuibook_playback_progress"
        private const val KEY_PROGRESS_PREFIX = "last_progress_"
        private const val POLL_MS = 120L
        private const val SAVE_INTERVAL_MS = 30_000L

        @Volatile
        var activeInstance: YuiBookPlaybackService? = null
            private set

        private val stateListeners = CopyOnWriteArrayList<(NativePlayerState) -> Unit>()
        private val progressLock = Any()

        private fun progressKey(space: String): String =
            KEY_PROGRESS_PREFIX + SpaceScope.spaceSegment(space)

        fun addStateListener(listener: (NativePlayerState) -> Unit) {
            if (!stateListeners.contains(listener)) stateListeners.add(listener)
        }

        fun removeStateListener(listener: (NativePlayerState) -> Unit) {
            stateListeners.remove(listener)
        }

        fun readPendingProgress(context: Context, space: String = ""): JSONObject? = synchronized(progressLock) {
            val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(progressKey(space), null) ?: return null
            try {
                JSONObject(raw)
            } catch (_: Exception) {
                null
            }
        }

        /**
         * 条件清理待同步进度：传入 expectedUpdatedAt > 0 时，仅当当前保存进度的时间戳 <= expectedUpdatedAt 才清理，
         * 防止前台落库期间后台新产生的进度被误删。
         */
        fun clearPendingProgress(context: Context, space: String = "", expectedUpdatedAt: Long = 0L): Boolean = synchronized(progressLock) {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val key = progressKey(space)
            if (expectedUpdatedAt > 0L) {
                val raw = prefs.getString(key, null) ?: return true
                val currentTs = try {
                    JSONObject(raw).optLong("updatedAt", 0L)
                } catch (_: Exception) {
                    0L
                }
                if (currentTs > expectedUpdatedAt) {
                    return false
                }
            }
            prefs.edit().remove(key).apply()
            true
        }
    }

    private lateinit var exoPlayer: ExoPlayer
    private var mediaSession: MediaSession? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private var timeline: SentenceTimeline = SentenceTimeline(emptyList(), emptyList())
    private val sessionSeq = AtomicLong(0L)
    @Volatile
    private var activeSpace: String = ""
    private var waitingGap = false
    private var ended = false
    private var lastError = ""
    private var pauseReason = ""
    private var gapRunnable: Runnable? = null
    private var lastSavedAt = 0L

    private val pollRunnable = object : Runnable {
        override fun run() {
            if (::exoPlayer.isInitialized && exoPlayer.isPlaying && !waitingGap) {
                val action = timeline.onPosition(exoPlayer.currentMediaItemIndex, exoPlayer.currentPosition)
                handleTimelineAction(action)
                val now = System.currentTimeMillis()
                if (now - lastSavedAt >= SAVE_INTERVAL_MS) {
                    persistProgress()
                    lastSavedAt = now
                }
                emitState()
            }
            mainHandler.postDelayed(this, POLL_MS)
        }
    }

    override fun onCreate() {
        super.onCreate()
        activeInstance = this
        NotifyManager.ensureChannels(this)
        setMediaNotificationProvider(DefaultMediaNotificationProvider(this).apply {
            setSmallIcon(R.drawable.ic_book)
        })

        val audioAttributes = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_SPEECH)
            .build()

        val authDataSourceFactory = createAuthenticatedDataSourceFactory()
        exoPlayer = ExoPlayer.Builder(this)
            .setMediaSourceFactory(DefaultMediaSourceFactory(authDataSourceFactory))
            .setAudioAttributes(audioAttributes, true)
            .setHandleAudioBecomingNoisy(true)
            .build()

        exoPlayer.addListener(object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                if (isPlaying) {
                    ended = false
                    lastError = ""
                    pauseReason = ""
                } else if (!waitingGap) {
                    persistProgress()
                }
                emitState()
            }

            override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
                if (!playWhenReady && !waitingGap) {
                    pauseReason = when (reason) {
                        Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_FOCUS_LOSS -> "focus_loss"
                        Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY -> "noisy"
                        Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM -> "queue_end"
                        else -> if (pauseReason.isEmpty()) "user" else pauseReason
                    }
                } else if (playWhenReady) {
                    pauseReason = ""
                }
                emitState()
            }

            override fun onPlaybackStateChanged(playbackState: Int) {
                if (playbackState == Player.STATE_ENDED) {
                    ended = true
                    pauseReason = "queue_end"
                    persistProgress()
                }
                emitState()
            }

            override fun onPlayerError(error: PlaybackException) {
                lastError = error.message ?: "playback_error"
                pauseReason = "error"
                persistProgress()
                emitState()
            }
        })

        // 拦截锁屏和蓝牙的上一曲/下一曲，改为按句子跳转
        val sentenceAwarePlayer = object : ForwardingPlayer(exoPlayer) {
            override fun seekToNext() {
                skipSentence(+1)
            }

            override fun seekToNextMediaItem() {
                skipSentence(+1)
            }

            override fun seekToPrevious() {
                skipSentence(-1)
            }

            override fun seekToPreviousMediaItem() {
                skipSentence(-1)
            }

            override fun getAvailableCommands(): Player.Commands {
                return super.getAvailableCommands().buildUpon()
                    .add(COMMAND_SEEK_TO_NEXT)
                    .add(COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
                    .add(COMMAND_SEEK_TO_PREVIOUS)
                    .add(COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
                    .build()
            }
        }

        val openApp = PendingIntent.getActivity(
            this,
            100,
            Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        mediaSession = MediaSession.Builder(this, sentenceAwarePlayer)
            .setSessionActivity(openApp)
            .build()

        mainHandler.postDelayed(pollRunnable, POLL_MS)
    }

    private fun createAuthenticatedDataSourceFactory(): DataSource.Factory {
        val vault = SecureVault.getInstance(this)
        val httpFactory = DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(false)
            .setConnectTimeoutMs(15_000)
            .setReadTimeoutMs(30_000)
        val upstream = DataSource.Factory {
            val base = httpFactory.createDataSource()
            object : DataSource by base {
                override fun open(dataSpec: androidx.media3.datasource.DataSpec): Long {
                    val uri = dataSpec.uri
                    val isHttps = uri.scheme == "https" && !uri.host.isNullOrEmpty()
                    val isDebugLoopback = BuildConfig.DEBUG && uri.scheme == "http" && uri.host == "127.0.0.1"
                    val origin = if (isHttps || isDebugLoopback) {
                        val defaultPort = if (uri.scheme == "https") 443 else 80
                        val portPart = if (uri.port > 0 && uri.port != defaultPort) ":${uri.port}" else ""
                        "${uri.scheme}://${uri.host}$portPart"
                    } else null
                    val session = origin?.let { vault.getSession(it, activeSpace) }
                    if (session != null) {
                        val headers = HashMap(dataSpec.httpRequestHeaders)
                        headers["origin"] = "https://localhost"
                        headers["x-yuibook-session"] = session.token
                        headers["x-yuibook-account"] = session.accountId
                        headers["x-yuibook-device"] = "android"
                        return base.open(dataSpec.buildUpon().setHttpRequestHeaders(headers).build())
                    }
                    return base.open(dataSpec)
                }
            }
        }
        val sources = DefaultDataSource.Factory(this, upstream)
        return DataSource.Factory {
            val source = sources.createDataSource()
            object : DataSource by source {
                private var pending: ProgressiveAudio? = null
                private var cursor = 0L

                override fun open(dataSpec: DataSpec): Long {
                    val uri = dataSpec.uri
                    val audio = if (uri.scheme == "file") uri.path?.let { ProgressiveAudio.find(it) } else null
                    pending = audio
                    cursor = dataSpec.position
                    return audio?.open { file -> source.open(dataSpec.withUri(Uri.fromFile(file))) }
                        ?: source.open(dataSpec)
                }

                override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
                    val audio = pending ?: return source.read(buffer, offset, length)
                    if (length == 0) return 0
                    if (cursor >= audio.size) return C.RESULT_END_OF_INPUT
                    val n = source.read(buffer, offset, audio.readable(cursor, length))
                    if (n > 0) cursor += n
                    return n
                }
            }
        }
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = mediaSession

    override fun onTaskRemoved(rootIntent: Intent?) {
        val player = mediaSession?.player
        if (player == null || !player.playWhenReady || player.mediaItemCount == 0 || player.playbackState == Player.STATE_ENDED) {
            stopSelf()
        }
    }

    override fun onDestroy() {
        mainHandler.removeCallbacks(pollRunnable)
        cancelGap()
        persistProgress()
        mediaSession?.run {
            player.release()
            release()
            mediaSession = null
        }
        activeInstance = null
        super.onDestroy()
    }

    fun loadQueue(newTimeline: SentenceTimeline, startSentence: Int, offsetMs: Long, space: String = "", onLoaded: ((Long) -> Unit)? = null) {
        mainHandler.post {
            cancelGap()
            val sid = sessionSeq.incrementAndGet()
            activeSpace = space
            timeline = newTimeline
            ended = false
            lastError = ""
            pauseReason = ""
            val items = mutableListOf<MediaItem>()
            val firstBook = newTimeline.books.firstOrNull()
            val metaBuilder = MediaMetadata.Builder()
                .setTitle(firstBook?.title ?: "YuiBook")
                .setArtist(firstBook?.author ?: "")
            if (!firstBook?.cover.isNullOrEmpty() && firstBook!!.cover.startsWith("http")) {
                metaBuilder.setArtworkUri(Uri.parse(firstBook.cover))
            }
            val meta = metaBuilder.build()
            for (book in newTimeline.books) {
                for (file in book.files) {
                    items.add(
                        MediaItem.Builder()
                            .setUri(file)
                            .setMediaMetadata(meta)
                            .build(),
                    )
                }
            }
            exoPlayer.setMediaItems(items)
            exoPlayer.prepare()
            val cue = timeline.jumpTo(startSentence)
            if (cue != null && cue.file < items.size) {
                exoPlayer.seekTo(cue.file, (cue.startMs + offsetMs).coerceAtLeast(0L))
            }
            emitState()
            onLoaded?.invoke(sid)
        }
    }

    fun play() = mainHandler.post {
        cancelGap()
        ended = false
        lastError = ""
        pauseReason = ""
        exoPlayer.playWhenReady = true
        exoPlayer.play()
        emitState()
    }

    fun pause(reason: String = "user") = mainHandler.post {
        cancelGap()
        pauseReason = reason
        exoPlayer.pause()
        persistProgress()
        emitState()
    }

    fun stopSpace(space: String, onStopped: () -> Unit) = mainHandler.post {
        if (activeSpace == space) {
            cancelGap()
            pauseReason = "space_switch"
            if (::exoPlayer.isInitialized) {
                exoPlayer.pause()
                persistProgress()
                exoPlayer.clearMediaItems()
            }
            timeline = SentenceTimeline(emptyList(), emptyList())
            emitState()
        }
        onStopped()
    }

    fun seekToSentence(sentenceIndex: Int, offsetMs: Long = 0L, autoPlay: Boolean? = null) = mainHandler.post {
        cancelGap()
        ended = false
        lastError = ""
        timeline.playOnlyIndex = null
        val cue = timeline.jumpTo(sentenceIndex) ?: return@post
        if (cue.file < exoPlayer.mediaItemCount) {
            exoPlayer.seekTo(cue.file, (cue.startMs + offsetMs).coerceAtLeast(0L))
        }
        if (autoPlay == true) {
            pauseReason = ""
            exoPlayer.play()
        } else if (autoPlay == false) {
            pauseReason = "user"
            exoPlayer.pause()
        }
        persistProgress()
        emitState()
    }

    fun playOnlySentence(sentenceIndex: Int) = mainHandler.post {
        cancelGap()
        ended = false
        lastError = ""
        pauseReason = ""
        val cue = timeline.jumpTo(sentenceIndex) ?: return@post
        timeline.playOnlyIndex = sentenceIndex
        if (cue.file < exoPlayer.mediaItemCount) {
            exoPlayer.seekTo(cue.file, cue.startMs)
            exoPlayer.play()
        }
        emitState()
    }

    fun setSpeed(rate: Float) = mainHandler.post {
        val clamped = rate.coerceIn(0.5f, 2.5f)
        timeline.speed = clamped
        exoPlayer.playbackParameters = PlaybackParameters(clamped)
        emitState()
    }

    fun setRepeat(mode: RepeatMode) = mainHandler.post {
        timeline.repeatMode = mode
        emitState()
    }

    fun setGap(enabled: Boolean) = mainHandler.post {
        timeline.gapEnabled = enabled
        if (!enabled) cancelGap()
        emitState()
    }

    private fun playingOrWaiting(): Boolean =
        waitingGap || (::exoPlayer.isInitialized && exoPlayer.playWhenReady && !ended &&
            exoPlayer.playbackState != Player.STATE_IDLE && exoPlayer.playbackState != Player.STATE_ENDED)

    fun snapshotState(): NativePlayerState {
        val cue = timeline.current()
        val buffering = ::exoPlayer.isInitialized && exoPlayer.playWhenReady && exoPlayer.playbackState == Player.STATE_BUFFERING
        return NativePlayerState(
            space = activeSpace,
            playbackSessionId = sessionSeq.get(),
            bookId = timeline.currentBook()?.id,
            sentenceIndex = timeline.currentIndex,
            sentenceId = cue?.id,
            positionMs = if (::exoPlayer.isInitialized) exoPlayer.currentPosition else 0L,
            playing = ::exoPlayer.isInitialized && exoPlayer.isPlaying,
            buffering = buffering,
            waitingGap = waitingGap,
            ended = ended,
            error = lastError,
            pauseReason = pauseReason,
            speed = timeline.speed,
            repeatMode = timeline.repeatMode,
            gapEnabled = timeline.gapEnabled,
        )
    }

    private fun skipSentence(delta: Int) {
        val target = if (delta > 0) timeline.nextIndex() else timeline.prevIndex()
        if (target != null) seekToSentence(target, 0L)
    }

    private fun handleTimelineAction(action: TimelineAction) {
        when (action) {
            TimelineAction.Continue -> Unit
            is TimelineAction.Seek -> {
                timeline.jumpTo(action.sentenceIndex)
                if (action.fileIndex < exoPlayer.mediaItemCount) {
                    exoPlayer.seekTo(action.fileIndex, action.positionMs)
                }
                if (action.pauseAfterSeek) {
                    pauseReason = "user"
                    exoPlayer.pause()
                }
            }
            is TimelineAction.WaitGap -> {
                waitingGap = true
                exoPlayer.pause()
                val task = Runnable {
                    waitingGap = false
                    gapRunnable = null
                    seekToSentence(action.nextSentenceIndex, 0L, autoPlay = true)
                }
                gapRunnable = task
                mainHandler.postDelayed(task, action.delayMs)
            }
            TimelineAction.PauseAtEnd -> {
                ended = true
                pauseReason = if (timeline.nextIndex() == null) "queue_end" else "play_only_end"
                exoPlayer.pause()
                persistProgress()
            }
        }
    }

    private fun cancelGap() {
        gapRunnable?.let { mainHandler.removeCallbacks(it) }
        gapRunnable = null
        waitingGap = false
    }

    private fun persistProgress() {
        val bookId = timeline.currentBook()?.id ?: return
        val cue = timeline.current() ?: return
        val now = System.currentTimeMillis()
        val payload = JSONObject().apply {
            put("space", activeSpace)
            put("bookId", bookId)
            put("sentenceIndex", timeline.currentIndex)
            put("sentenceId", cue.id)
            put("positionMs", if (::exoPlayer.isInitialized) exoPlayer.currentPosition else 0L)
            put("updatedAt", now)
        }
        synchronized(progressLock) {
            getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(progressKey(activeSpace), payload.toString()).apply()
        }
    }

    private fun emitState() {
        val state = snapshotState()
        for (listener in stateListeners) {
            try {
                listener(state)
            } catch (_: Exception) {}
        }
    }
}
