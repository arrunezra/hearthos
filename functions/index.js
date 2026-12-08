const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { logger } = require('firebase-functions');

initializeApp();

async function sendToUserDevices(userId, notification, data, channelId) {
  const db = getFirestore();
  const tokenRef = db.collection('pushTokens').doc(userId);
  const tokenSnapshot = await tokenRef.get();
  const tokens = tokenSnapshot.data()?.tokens;
  if (!Array.isArray(tokens) || tokens.length === 0) return 0;

  let successCount = 0;
  for (let start = 0; start < tokens.length; start += 500) {
    const tokenBatch = tokens.slice(start, start + 500);
    const response = await getMessaging().sendEachForMulticast({
      tokens: tokenBatch,
      notification,
      data: Object.fromEntries(
        Object.entries(data).map(([key, value]) => [key, String(value)]),
      ),
      android: {
        priority: 'high',
        notification: { channelId },
      },
    });
    successCount += response.successCount;

    const invalidTokens = response.responses.flatMap((result, index) => {
      const code = result.error?.code;
      return !result.success && (
        code === 'messaging/invalid-registration-token' ||
        code === 'messaging/registration-token-not-registered'
      ) ? [tokenBatch[index]] : [];
    });

    if (invalidTokens.length > 0) {
      await tokenRef.set({ tokens: FieldValue.arrayRemove(...invalidTokens) }, { merge: true });
    }
  }

  return successCount;
}

async function recordNotification(userId, type, title, body, metadata = {}) {
  await getFirestore().collection('users').doc(userId)
    .collection('notificationHistory').add({
      type, title, body, createdAt: FieldValue.serverTimestamp(), ...metadata,
    });
}

exports.notifyOnNewChatMessage = onDocumentCreated(
  'rooms/{roomId}/messages/{messageId}',
  async event => {
    const message = event.data?.data();
    const recipientId = message?.recipientId;
    const senderId = message?.senderId;

    // Older messages do not include recipientId; ignore them and all self-messages.
    if (!recipientId || !senderId || recipientId === senderId) return;

    const db = getFirestore();
    const config = await db.collection('system').doc('config').get();
    if (config.data()?.chatPushNotificationsEnabled !== true) {
      logger.info('Chat push notifications are disabled in system config.');
      return;
    }

    const recipient = await db.collection('users').doc(recipientId).get();
    if (recipient.data()?.isMessageNotification !== true) return;

    const senderName = String(message.senderName || 'Someone').slice(0, 80);
    // Keep the notification generic so the hidden-chat sender/content is not exposed.
    const notificationTitle = 'Drink more water';
    const notificationBody = 'Take a moment to drink some water and log it in your tracker.';
    const successCount = await sendToUserDevices(
      recipientId,
      {
        title: notificationTitle,
        body: notificationBody,
      },
      {
        type: 'chat-message',
        roomId: event.params.roomId,
        senderId,
        senderName,
        recipientId,
      },
      'chat-messages',
    );

    if (successCount > 0) {
      await recordNotification(recipientId, 'chat', notificationTitle,
        notificationBody, { roomId: event.params.roomId, senderId, senderName });
    }

    logger.info('Chat message push sent', {
      roomId: event.params.roomId,
      recipientId,
      successfulTokens: successCount,
    });
  },
);

