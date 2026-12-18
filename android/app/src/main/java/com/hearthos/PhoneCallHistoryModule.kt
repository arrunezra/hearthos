package com.hearthos

import android.Manifest
import android.content.pm.PackageManager
import android.provider.CallLog
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class PhoneCallHistoryModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "PhoneCallHistory"

  @ReactMethod
  fun getCallLogs(promise: Promise) {
    try {
      if (ContextCompat.checkSelfPermission(reactApplicationContext, Manifest.permission.READ_CALL_LOG)
        != PackageManager.PERMISSION_GRANTED) {
        promise.reject("permission_denied", "Phone call-log permission has not been granted.")
        return
      }

      val rows = Arguments.createArray()
      val projection = arrayOf(
        CallLog.Calls._ID,
        CallLog.Calls.NUMBER,
        CallLog.Calls.CACHED_NAME,
        CallLog.Calls.DATE,
        CallLog.Calls.DURATION,
        CallLog.Calls.TYPE
      )
      reactApplicationContext.contentResolver.query(
        CallLog.Calls.CONTENT_URI,
        projection,
        null,
        null,
        "${CallLog.Calls.DATE} DESC"
      )?.use { cursor ->
        val idCol = cursor.getColumnIndexOrThrow(CallLog.Calls._ID)
        val numberCol = cursor.getColumnIndexOrThrow(CallLog.Calls.NUMBER)
        val nameCol = cursor.getColumnIndexOrThrow(CallLog.Calls.CACHED_NAME)
        val dateCol = cursor.getColumnIndexOrThrow(CallLog.Calls.DATE)
        val durationCol = cursor.getColumnIndexOrThrow(CallLog.Calls.DURATION)
        val typeCol = cursor.getColumnIndexOrThrow(CallLog.Calls.TYPE)
        while (cursor.moveToNext()) {
          val row = Arguments.createMap()
          row.putString("id", cursor.getString(idCol))
          row.putString("number", cursor.getString(numberCol) ?: "")
          row.putString("name", cursor.getString(nameCol) ?: "")
          row.putDouble("date", cursor.getLong(dateCol).toDouble())
          row.putInt("durationSeconds", cursor.getInt(durationCol))
          row.putInt("type", cursor.getInt(typeCol))
          rows.pushMap(row)
        }
      }
      promise.resolve(rows)
    } catch (error: Exception) {
      promise.reject("call_log_read_failed", error.message, error)
    }
  }
}
