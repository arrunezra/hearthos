package com.hearthos

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.SetOptions
import java.security.MessageDigest

class PhoneNotificationListenerService : NotificationListenerService() {
  override fun onListenerConnected() {
    super.onListenerConnected()
    activeNotifications?.forEach(::storeNotification)
  }

  override fun onNotificationPosted(sbn: StatusBarNotification) {
    storeNotification(sbn)
  }

  private fun storeNotification(sbn: StatusBarNotification) {
    try {
      val userId = FirebaseAuth.getInstance().currentUser?.uid ?: return
      val packageName = sbn.packageName ?: return
      val extras = sbn.notification?.extras ?: return

      // Cloud Function already records chat/custom pushes. Their tag links the OS event to that history entry.
      if (packageName == applicationContext.packageName &&
        (sbn.tag?.startsWith("hearthos_chat_") == true ||
          sbn.tag?.startsWith("hearthos_custom_") == true)) return

      val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
      val body = sequenceOf(
        extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString(),
        extras.getCharSequence(Notification.EXTRA_TEXT)?.toString(),
        extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString(),
      ).filterNotNull().map(String::trim).firstOrNull(String::isNotEmpty).orEmpty()
      val appName = try {
        packageManager.getApplicationLabel(packageManager.getApplicationInfo(packageName, 0)).toString()
      } catch (_: Exception) { packageName }

      val identity = "$packageName|${sbn.key}|${sbn.postTime}"
      val digest = MessageDigest.getInstance("SHA-256")
        .digest(identity.toByteArray())
        .joinToString("") { "%02x".format(it) }

      val entry = hashMapOf<String, Any>(
        "type" to "phone",
        "source" to "phone_listener",
        "appName" to appName.take(200),
        "packageName" to packageName.take(255),
        "title" to title.take(500),
        "body" to body.take(4000),
        "postedAt" to sbn.postTime,
        "createdAt" to FieldValue.serverTimestamp(),
      )

      FirebaseFirestore.getInstance()
        .collection("users").document(userId)
        .collection("notificationHistory").document("phone_$digest")
        .set(entry, SetOptions.merge())
    } catch (_: Exception) {
      // Notifications can arrive before Firebase finishes restoring the user session.
    }
  }
}
