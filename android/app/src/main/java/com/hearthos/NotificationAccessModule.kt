package com.hearthos

import android.content.ComponentName
import android.content.Intent
import android.provider.Settings
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class NotificationAccessModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "NotificationAccess"

  @ReactMethod
  fun hasAccess(promise: Promise) {
    try {
      val enabledListeners = Settings.Secure.getString(
        reactApplicationContext.contentResolver,
        "enabled_notification_listeners",
      ).orEmpty()
      val listener = ComponentName(reactApplicationContext, PhoneNotificationListenerService::class.java)
        .flattenToString()
      promise.resolve(enabledListeners.split(":").any { it.equals(listener, ignoreCase = true) })
    } catch (error: Exception) {
      promise.reject("NOTIFICATION_ACCESS_CHECK_FAILED", error)
    }
  }

  @ReactMethod
  fun openSettings(promise: Promise) {
    try {
      val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      reactApplicationContext.startActivity(intent)
      promise.resolve(true)
    } catch (error: Exception) {
      promise.reject("NOTIFICATION_ACCESS_SETTINGS_FAILED", error)
    }
  }
}
