# Chat push notifications

New chat messages write `recipientId` and `senderName` into the message document. Chat pushes are sent only when both `system/config.chatPushNotificationsEnabled` and the recipient's `users/{uid}.isMessageNotification` are true. The app stores device tokens in `pushTokens/{uid}`. Hourly water reminders are scheduled locally on the device with Notifee and do not use Cloud Functions or Cloud Scheduler.

The admin Settings switch only gates chat pushes. It does not change the Firebase billing plan. Turn the switch off before downgrading to Spark; chat data and in-app chat continue to work without server push notifications.

## Firestore rules

The repository's root `firestore.rules` includes the rules supplied for the app plus an owner-only rule for `pushTokens/{userId}`. The token document is not client-readable. `firebase.json` points to this file.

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

The Android app also needs a fresh native build after adding React Native Firebase Messaging. Users must install that build, sign in, and allow HearthOS notifications before the project can send pushes to their device. Cloud Functions deployment also requires billing to be enabled for the Firebase project.
