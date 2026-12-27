# Applied to any app that uses this module, in its release (R8) build.
# sherpa-onnx JNI looks up Kotlin classes and fields by name from C++.
-keep class com.k2fsa.sherpa.onnx.** { *; }
-keepclassmembers class com.k2fsa.sherpa.onnx.** { *; }
