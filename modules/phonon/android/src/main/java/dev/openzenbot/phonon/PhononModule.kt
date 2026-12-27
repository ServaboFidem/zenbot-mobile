package dev.openzenbot.phonon

import android.app.NotificationManager
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.system.Os
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

private const val EVENT = "onSpeech"
private const val RATE = 24_000
private const val VOICE = "Easton"
private const val THREADS = "2"

/**
 * Phonon on the phone: loads the model, speaks text through an AudioTrack, stops. One thread (`engine`) owns every
 * PhononTTS call, so a load, an utterance and an unload never overlap. The library is loaded only by the first
 * PhononTTS made in `load`, and `load` refuses unless `Cpu.current()` says this CPU can run it. Nothing here logs text.
 */
class PhononModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val engine = Executors.newSingleThreadExecutor()
  private val hashing = Executors.newSingleThreadExecutor()
  private val main = Handler(Looper.getMainLooper())

  private var tts: PhononTTS? = null // engine thread only
  private var loadedDir: String? = null // engine thread only
  private var threadsSet = false

  // Every speak and stop moves this on; an utterance whose number is no longer current stops at its next frame.
  @Volatile private var generation = 0L
  @Volatile private var track: AudioTrack? = null

  override fun definition() = ModuleDefinition {
    Name("Phonon")
    Events(EVENT)

    Function("available") { Cpu.current() }

    AsyncFunction("load") { dir: String, promise: Promise ->
      onEngine({ promise.reject("ERR_PHONON_LOAD", "Closed", null) }) {
        try {
          doLoad(pathOf(dir))
          promise.resolve(null)
        } catch (t: Throwable) {
          promise.reject("ERR_PHONON_LOAD", t.javaClass.simpleName, null)
        }
      }
    }

    AsyncFunction("unload") { promise: Promise ->
      stopNow()
      onEngine({ promise.resolve(null) }) {
        doUnload()
        promise.resolve(null)
      }
    }

    AsyncFunction("speak") { id: String, text: String, promise: Promise ->
      val gen = stopNow()
      onEngine({ emit(id, "error", "Closed") }) { doSpeak(id, text, gen) }
      promise.resolve(null)
    }

    Function("stop") { stopNow(); Unit }

    Function("quiet") { quiet() }

    AsyncFunction("sha256") { path: String, promise: Promise ->
      val ran = try {
        hashing.execute {
          try {
            promise.resolve(sha256(File(pathOf(path))))
          } catch (t: Throwable) {
            promise.reject("ERR_PHONON_HASH", t.javaClass.simpleName, null)
          }
        }
        true
      } catch (_: RejectedExecutionException) {
        false
      }
      if (!ran) promise.reject("ERR_PHONON_HASH", "Closed", null)
    }

    OnDestroy {
      stopNow()
      onEngine({}) { doUnload() }
      engine.shutdown()
      hashing.shutdown()
    }
  }

  /** Runs on the engine thread, or calls `closed` when the module is gone and the thread with it. */
  private fun onEngine(closed: () -> Unit, block: () -> Unit) {
    try {
      engine.execute(block)
    } catch (_: RejectedExecutionException) {
      closed()
    }
  }

  /** A `file://` URI or a plain path, as a plain path. */
  private fun pathOf(dirOrUri: String): String =
    if (dirOrUri.startsWith("file:")) Uri.parse(dirOrUri).path ?: dirOrUri else dirOrUri

  private fun doLoad(dir: String) {
    if (!Cpu.current()) throw IllegalStateException("unsupported")
    if (tts != null && loadedDir == dir) return
    doUnload()
    if (!threadsSet) { // rayon reads it once, when its pool is first made inside the library
      Os.setenv("RAYON_NUM_THREADS", THREADS, true)
      threadsSet = true
    }
    val t = PhononTTS(dir, "en") // the first one loads libptts_ffi.so
    try {
      t.setVoice(VOICE)
    } catch (e: Throwable) {
      t.close()
      throw e
    }
    tts = t
    loadedDir = dir
  }

  private fun doUnload() {
    tts?.close()
    tts = null
    loadedDir = null
  }

  /** Stops what plays now; answers the new generation, which a speak that follows takes as its own. */
  @Synchronized
  private fun stopNow(): Long {
    generation += 1
    track?.let {
      try {
        it.pause()
        it.flush()
      } catch (_: IllegalStateException) {
      }
    }
    return generation
  }

  /** Every failure, the setup's included (no context, no audio track), ends as an `error` event: an exception that
   *  left the engine thread would end the app, and the JS side would wait on this utterance for ever. */
  private fun doSpeak(id: String, text: String, gen: Long) {
    try {
      speakNow(id, text, gen)
    } catch (e: Throwable) {
      emit(id, "error", e.javaClass.simpleName)
    }
  }

  private fun speakNow(id: String, text: String, gen: Long) {
    if (gen != generation) return emit(id, "stopped")
    val t = tts ?: return emit(id, "error", "NotLoaded")
    val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val attrs = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_ASSISTANT)
      .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
      .build()
    val format = AudioFormat.Builder()
      .setEncoding(AudioFormat.ENCODING_PCM_FLOAT)
      .setSampleRate(RATE)
      .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
      .build()
    val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
      .setAudioAttributes(attrs)
      .build()
    val min = AudioTrack.getMinBufferSize(RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_FLOAT)
    val out = AudioTrack.Builder() // the last thing that can throw before the try that releases it
      .setAudioAttributes(attrs)
      .setAudioFormat(format)
      .setBufferSizeInBytes(maxOf(min * 4, RATE * 4 / 2))
      .setTransferMode(AudioTrack.MODE_STREAM)
      .build()
    var written = 0L
    try {
      track = out
      am.requestAudioFocus(focus)
      out.play()
      emit(id, "start")
      t.speak(text) { pcm ->
        if (gen != generation) return@speak false
        var off = 0
        while (off < pcm.size && gen == generation) {
          val n = out.write(pcm, off, pcm.size - off, AudioTrack.WRITE_BLOCKING)
          if (n <= 0) break
          off += n
        }
        written += off
        gen == generation
      }
      if (gen == generation) {
        out.stop() // in stream mode stop() plays out what was written
        var lastPos = out.playbackHeadPosition.toLong() and 0xffffffffL
        val remaining = maxOf(0L, written - lastPos)
        val deadline = System.currentTimeMillis() + remaining * 1000 / RATE + 500
        var stalledMs = 0L
        while (gen == generation && lastPos < written && System.currentTimeMillis() < deadline) {
          Thread.sleep(20)
          val pos = out.playbackHeadPosition.toLong() and 0xffffffffL
          if (pos > lastPos) {
            lastPos = pos
            stalledMs = 0L
          } else {
            stalledMs += 20L
            if (stalledMs >= 160L) break
          }
        }
      }
      emit(id, if (gen == generation) "done" else "stopped")
    } catch (e: Throwable) {
      emit(id, "error", e.javaClass.simpleName)
    } finally {
      synchronized(this) { if (track === out) track = null }
      try {
        out.release()
      } catch (_: Throwable) {
      }
      try {
        am.abandonAudioFocusRequest(focus)
      } catch (_: Throwable) {
      }
    }
  }

  private fun quiet(): Boolean {
    val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    return am.ringerMode != AudioManager.RINGER_MODE_NORMAL ||
      nm.currentInterruptionFilter != NotificationManager.INTERRUPTION_FILTER_ALL
  }

  private fun sha256(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input ->
      val buf = ByteArray(1 shl 20)
      while (true) {
        val n = input.read(buf)
        if (n < 0) break
        digest.update(buf, 0, n)
      }
    }
    return digest.digest().joinToString("") { "%02x".format(it) }
  }

  private fun emit(id: String, state: String, kind: String? = null) {
    val body = Bundle().apply {
      putString("id", id)
      putString("state", state)
      if (kind != null) putString("kind", kind)
    }
    main.post {
      try {
        sendEvent(EVENT, body)
      } catch (_: Throwable) { // the module may be gone
      }
    }
  }
}
