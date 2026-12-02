package dev.openzenbot.phonon

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CpuTest {
  private val s22 = """
    processor	: 0
    BogoMIPS	: 38.40
    Features	: fp asimd evtstrm aes pmull sha1 sha2 crc32 atomics fphp asimdhp cpuid asimdrdm jscvt fcma lrcpc dcpop sha3 sm3 sm4 asimddp sha512 asimdfhm dit uscat ilrcpc flagm sb paca pacg dcpodp flagm2 frint i8mm bf16 bti
    CPU implementer	: 0x41
  """.trimIndent()

  @Test fun s22IsSupported() = assertTrue(Cpu.supported("arm64-v8a", s22))

  @Test fun armv80WithoutDotprodIsNot() =
    assertFalse(Cpu.supported("arm64-v8a", "Features\t: fp asimd evtstrm aes pmull sha1 sha2 crc32 cpuid"))

  @Test fun dotprodWithoutFp16IsNot() =
    assertFalse(Cpu.supported("arm64-v8a", "Features\t: fp asimd asimddp cpuid"))

  @Test fun aLongerFeatureNameDoesNotCount() =
    assertFalse(Cpu.supported("arm64-v8a", "Features\t: asimddpx fphpy"))

  @Test fun thirtyTwoBitIsNot() = assertFalse(Cpu.supported("armeabi-v7a", s22))

  @Test fun x86_64IsSupported() = assertTrue(Cpu.supported("x86_64", ""))

  @Test fun emptyCpuinfoIsNot() = assertFalse(Cpu.supported("arm64-v8a", ""))

  @Test fun featuresSpreadOverCoresStillNeedBothOnOneLine() =
    assertFalse(Cpu.supported("arm64-v8a", "Features\t: fp asimddp\nFeatures\t: fp fphp"))

  // a thread may run on any core: a little core without them would crash it
  @Test fun aCoreWithoutThemIsNot() =
    assertFalse(Cpu.supported("arm64-v8a", "Features\t: fp asimddp fphp\nFeatures\t: fp asimd"))

  @Test fun everyCoreWithThemIs() =
    assertTrue(Cpu.supported("arm64-v8a", "Features\t: fp asimddp fphp\nFeatures\t: asimddp fp fphp"))
}
