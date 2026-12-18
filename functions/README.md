# Chat push notifications

New chat messages write `recipientId` and `senderName` into the message document. Chat pushes are sent only when both `system/config.chatPushNotificationsEnabled` and the recipient's `users/{uid}.isMessageNotification` are true. The app stores device tokens in `pushTokens/{uid}`. Hourly water reminders are scheduled locally on the device with Notifee and do not use Cloud Functions or Cloud Scheduler.

On Android, users can optionally grant Notification access from Workspace Settings. The native notification listener stores notification title/body, source app, and time in `users/{uid}/notificationHistory`. It requires the user to be signed in and the Android special access to remain enabled. Chat/custom push history remains recorded by Cloud Functions; Android notification tags prevent those pushes from being duplicated by the phone listener. Local water reminders are recorded by the phone listener when access is enabled.

The admin Settings switch only gates chat pushes. It does not change the Firebase billing plan. Turn the switch off before downgrading to Spark; chat data and in-app chat continue to work without server push notifications.

Incoming calls create a high-priority push through `notifyOnIncomingCall`. Android displays the call notification while HearthOS is backgrounded; opening it returns to the active call. Once connected, the app runs a microphone (and video camera when needed) foreground service with an ongoing notification so the call can continue while the screen is locked.

## Firestore rules

The repository's root `firestore.rules` includes the rules supplied for the app plus owner-only writes for `pushTokens/{userId}` and phone-captured notification history. The token document is not client-readable. `firebase.json` points to this file.

To deploy only the rules from the repository root:

```sh
firebase deploy --only firestore:rules
```

Deploying this file replaces the project's current Firestore rules with its contents. Review the file first if the live rules have changed since it was prepared.

## Deploy

From the repository root, deploy the trigger to the configured Firebase project:

```sh
firebase deploy --only functions
```

The Android app needs a fresh native build for the notification listener and settings bridge. Users must install that build, sign in, enable HearthOS notifications, and opt in through Android's Notification access settings before phone notifications are collected. Cloud Functions deployment also requires billing to be enabled for the Firebase project.
