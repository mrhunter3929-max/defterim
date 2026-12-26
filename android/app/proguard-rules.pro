# Defterim ProGuard kuralları
-keepclassmembers class com.defterim.notes.MainActivity$AndroidBridge {
    @android.webkit.JavascriptInterface <methods>;
}
