# Applied to any app that uses this module, in its release (R8) build.
# JNA reaches the native library by reflection: keep JNA itself, and our Library interface, Structure and Callback
# (their names and fields are read at run time).
-keep class com.sun.jna.** { *; }
-keepclassmembers class * extends com.sun.jna.** { public *; }
-keep class dev.openzenbot.phonon.PhononTTS { *; }
-keep class dev.openzenbot.phonon.PhononTTS$** { *; }
# JNA's desktop helpers name java.awt, which Android has not.
-dontwarn java.awt.**
