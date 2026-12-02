package dev.openzenbot.phonon

import android.os.Build
import java.io.File

/**
 * Whether this phone's CPU can run libptts_ffi.so. The arm64 library is built for dotprod and fp16 (ARMv8.2): on a CPU
 * without them it dies with SIGILL, which nothing can catch, so the library is never loaded unless this says yes.
 */
object Cpu {
  private val needed = setOf("asimddp", "fphp")

  /** `abi` the primary ABI, `cpuinfo` the text of /proc/cpuinfo. Every core's Features line must list both. */
  fun supported(abi: String, cpuinfo: String): Boolean = when (abi) {
    "x86_64" -> true
    "arm64-v8a" -> {
      val lines = cpuinfo.lineSequence()
        .filter { it.substringBefore(':').trim() == "Features" }
        .map { it.substringAfter(':').trim().split(Regex("""\s+""")).toSet() }
        .toList()
      lines.isNotEmpty() && lines.all { it.containsAll(needed) }
    }
    else -> false
  }

  /** This phone. Unreadable cpuinfo counts as not supported. */
  fun current(): Boolean {
    val abi = Build.SUPPORTED_ABIS.firstOrNull() ?: return false
    val info = try {
      File("/proc/cpuinfo").readText()
    } catch (e: Exception) {
      return false
    }
    return supported(abi, info)
  }
}
