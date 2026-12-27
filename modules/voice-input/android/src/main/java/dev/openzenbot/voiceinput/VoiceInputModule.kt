package dev.openzenbot.voiceinput

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import com.k2fsa.sherpa.onnx.FeatureConfig
import com.k2fsa.sherpa.onnx.OfflineModelConfig
import com.k2fsa.sherpa.onnx.OfflineMoonshineModelConfig
import com.k2fsa.sherpa.onnx.OfflineRecognizer
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig
import com.k2fsa.sherpa.onnx.SileroVadModelConfig
import com.k2fsa.sherpa.onnx.Vad
import com.k2fsa.sherpa.onnx.VadModelConfig
import expo.modules.interfaces.permissions.PermissionsResponseListener
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

private const val EVENT = "onVoiceInput"
private const val SAMPLE_RATE = 16_000
private const val WINDOW_SAMPLES = 512 // 32 ms at 16 kHz, matching Silero VAD
private const val STT_THREADS = 2

/**
 * Hands-free voice input on Android: captures 16 kHz mono PCM from the microphone, segments speech with Silero VAD,
 * and transcribes each utterance locally with Moonshine Tiny (int8) via sherpa-onnx.
 *
 * One executor (`engine`) owns every native VAD/STT call so load, capture/decode, and unload never overlap.
 * `stop()` bumps `generation` and halts `AudioRecord` immediately for fast half-duplex turn-taking with Phonon.
 * Nothing here logs spoken text.
 */
class VoiceInputModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val engine = Executors.newSingleThreadExecutor()
  private val main = Handler(Looper.getMainLooper())

  private var vad: Vad? = null // engine thread only
  private var recognizer: OfflineRecognizer? = null // engine thread only
  private var loadedDir: String? = null // engine thread only

  @Volatile private var generation = 0L
  @Volatile private var recorder: AudioRecord? = null

  override fun definition() = ModuleDefinition {
    Name("VoiceInput")
    Events(EVENT)

    Function("available") { true }

    Function("hasPermission") { hasMicPermission() }

    AsyncFunction("requestPermission") { promise: Promise ->
      if (hasMicPermission()) {
        promise.resolve(true)
        return@AsyncFunction
      }
      val perms = appContext.permissions
      if (perms == null) {
        promise.resolve(false)
        return@AsyncFunction
      }
      perms.askForPermissions(
        PermissionsResponseListener { result ->
          val granted = result[Manifest.permission.RECORD_AUDIO]?.status ==
            expo.modules.interfaces.permissions.PermissionsStatus.GRANTED
          promise.resolve(granted)
        },
        Manifest.permission.RECORD_AUDIO
      )
    }

    AsyncFunction("load") { dir: String, promise: Promise ->
      onEngine({ promise.reject("ERR_VOICE_LOAD", "Closed", null) }) {
        try {
          doLoad(pathOf(dir))
          promise.resolve(null)
        } catch (t: Throwable) {
          promise.reject("ERR_VOICE_LOAD", t.javaClass.simpleName, null)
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

    AsyncFunction("start") { promise: Promise ->
      if (!hasMicPermission()) {
        promise.reject("ERR_VOICE_PERM", "PermissionDenied", null)
        return@AsyncFunction
      }
      val gen = stopNow()
      onEngine({ emit("error", kind = "Closed") }) { doListen(gen) }
      promise.resolve(null)
    }

    Function("stop") { stopNow(); Unit }

    OnDestroy {
      stopNow()
      onEngine({}) { doUnload() }
      engine.shutdown()
    }
  }

  private fun hasMicPermission(): Boolean =
    ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

  private fun onEngine(closed: () -> Unit, block: () -> Unit) {
    try {
      engine.execute(block)
    } catch (_: RejectedExecutionException) {
      closed()
    }
  }

  private fun pathOf(dirOrUri: String): String =
    if (dirOrUri.startsWith("file:")) Uri.parse(dirOrUri).path ?: dirOrUri else dirOrUri

  private fun doLoad(dir: String) {
    if (vad != null && recognizer != null && loadedDir == dir) return
    doUnload()
    val root = File(dir)
    val vadPath = File(root, "silero_vad.onnx").absolutePath
    val preprocess = File(root, "preprocess.onnx").absolutePath
    val encoder = File(root, "encode.int8.onnx").absolutePath
    val uncached = File(root, "uncached_decode.int8.onnx").absolutePath
    val cached = File(root, "cached_decode.int8.onnx").absolutePath
    val tokens = File(root, "tokens.txt").absolutePath

    val vadConfig = VadModelConfig(
      sileroVadModelConfig = SileroVadModelConfig(
        model = vadPath,
        threshold = 0.5f,
        minSilenceDuration = 0.7f,
        minSpeechDuration = 0.3f,
        windowSize = WINDOW_SAMPLES,
        maxSpeechDuration = 30.0f
      ),
      sampleRate = SAMPLE_RATE,
      numThreads = 1,
      provider = "cpu",
      debug = false
    )
    val newVad = Vad(assetManager = null, config = vadConfig)
    val newRec = try {
      OfflineRecognizer(
        assetManager = null,
        config = OfflineRecognizerConfig(
          featConfig = FeatureConfig(sampleRate = SAMPLE_RATE, featureDim = 80),
          modelConfig = OfflineModelConfig(
            moonshine = OfflineMoonshineModelConfig(
              preprocessor = preprocess,
              encoder = encoder,
              uncachedDecoder = uncached,
              cachedDecoder = cached
            ),
            tokens = tokens,
            numThreads = STT_THREADS,
            debug = false,
            provider = "cpu"
          )
        )
      )
    } catch (t: Throwable) {
      newVad.release()
      throw t
    }
    vad = newVad
    recognizer = newRec
    loadedDir = dir
  }

  private fun doUnload() {
    vad?.release()
    vad = null
    recognizer?.release()
    recognizer = null
    loadedDir = null
  }

  @Synchronized
  private fun stopNow(): Long {
    generation += 1
    recorder?.let {
      try {
        it.stop()
      } catch (_: IllegalStateException) {
      }
    }
    return generation
  }

  private fun doListen(gen: Long) {
    try {
      listenNow(gen)
    } catch (t: Throwable) {
      emit("error", kind = t.javaClass.simpleName)
    }
  }

  private fun listenNow(gen: Long) {
    if (gen != generation) return emit("stopped")
    val v = vad ?: return emit("error", kind = "NotLoaded")
    val rec = recognizer ?: return emit("error", kind = "NotLoaded")
    v.reset()
    v.clear()

    val minBytes = AudioRecord.getMinBufferSize(
      SAMPLE_RATE,
      AudioFormat.CHANNEL_IN_MONO,
      AudioFormat.ENCODING_PCM_16BIT
    )
    val bufBytes = maxOf(minBytes * 2, WINDOW_SAMPLES * 2 * 4)
    val ar = AudioRecord(
      MediaRecorder.AudioSource.VOICE_RECOGNITION,
      SAMPLE_RATE,
      AudioFormat.CHANNEL_IN_MONO,
      AudioFormat.ENCODING_PCM_16BIT,
      bufBytes
    )
    if (ar.state != AudioRecord.STATE_INITIALIZED) {
      ar.release()
      return emit("error", kind = "AudioRecordInit")
    }

    val pcm = ShortArray(WINDOW_SAMPLES)
    val floats = FloatArray(WINDOW_SAMPLES)
    var inSpeech = false

    try {
      recorder = ar
      ar.startRecording()
      emit("listening")

      while (gen == generation) {
        val read = ar.read(pcm, 0, pcm.size)
        if (read <= 0) {
          if (gen != generation) break
          continue
        }
        for (i in 0 until read) {
          floats[i] = pcm[i] / 32768.0f
        }
        val slice = if (read == floats.size) floats else floats.copyOf(read)
        v.acceptWaveform(slice)

        val speaking = v.isSpeechDetected()
        if (speaking && !inSpeech) {
          inSpeech = true
          emit("speech_start")
        }

        if (!v.empty()) {
          // Half-duplex: stop capturing while transcribing so we don't queue overlapping utterances.
          val seg = v.front()
          v.pop()
          inSpeech = false
          emit("transcribing")

          val text = decode(rec, seg.samples)
          if (gen != generation) break
          if (text.isNotEmpty()) {
            emit("transcript", text = text)
            return
          }
          // Empty or noise-only segment: keep listening cleanly.
          v.reset()
          v.clear()
          emit("listening")
        }
      }
      emit("stopped")
    } finally {
      synchronized(this) { if (recorder === ar) recorder = null }
      try {
        ar.stop()
      } catch (_: Throwable) {
      }
      try {
        ar.release()
      } catch (_: Throwable) {
      }
    }
  }

  private fun decode(rec: OfflineRecognizer, samples: FloatArray): String {
    val stream = rec.createStream()
    return try {
      stream.acceptWaveform(samples, SAMPLE_RATE)
      rec.decode(stream)
      rec.getResult(stream).text.trim()
    } finally {
      stream.release()
    }
  }

  private fun emit(type: String, text: String? = null, kind: String? = null) {
    val body = Bundle().apply {
      putString("type", type)
      if (text != null) putString("text", text)
      if (kind != null) putString("kind", kind)
    }
    main.post {
      try {
        sendEvent(EVENT, body)
      } catch (_: Throwable) {
      }
    }
  }
}
