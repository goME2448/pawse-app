# Default ProGuard rules for PawseStudent
-keepattributes Signature
-keepattributes *Annotation*

# Retrofit
-keepattributes Exceptions
-dontwarn retrofit2.**
-keep class retrofit2.** { *; }

# Gson
-keep class com.pawseapp.student.data.model.** { *; }
-keepclassmembers class com.pawseapp.student.data.model.** { *; }

# OkHttp
-dontwarn okhttp3.**
-dontwarn okio.**

# Room
-keep class * extends androidx.room.RoomDatabase
-keep @androidx.room.Entity class *
-keep @androidx.room.Dao interface *
-keepclassmembers class * {
    @androidx.room.* <methods>;
}
-keep class com.pawseapp.student.data.db.** { *; }

# Hilt
-keep @dagger.hilt.EntryPoint interface *
-keep @dagger.hilt.InstallIn class *
-keep class * extends dagger.hilt.android.internal.managers.ViewComponentManager$FragmentContextWrapper
