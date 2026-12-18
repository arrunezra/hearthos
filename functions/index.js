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
        notification: {
          channelId,
          ...(data.notificationTag ? { tag: String(data.notificationTag) } : {}),
        },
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
  const history = getFirestore().collection('users').doc(userId)
    .collection('notificationHistory');
  const entry = {
    type, title, body, createdAt: FieldValue.serverTimestamp(), ...metadata,
  };

  // Keep one rolling history row per chat room instead of one row per message.
  if ((type === 'chat' && metadata.roomId) || (type === 'custom' && metadata.requestId)) {
    const historyId = type === 'chat' ? `chat_${metadata.roomId}` : `custom_${metadata.requestId}`;
    await history.doc(historyId).set(entry, { merge: true });
    return;
  }

  await history.add(entry);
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
    if (recipient.data()?.activeChatRoomId) {
      logger.info('Skipping chat push because the recipient has a chat screen open.', {
        roomId: event.params.roomId,
        recipientId,
      });
      return;
    }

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
        historyId: `chat_${event.params.roomId}`,
        notificationTag: `hearthos_chat_${event.params.messageId}`,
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

exports.notifyOnIncomingCall = onDocumentCreated(
  'calls/{roomId}',
  async event => {
    const call = event.data?.data();
    const callerId = call?.callerId;
    const recipientId = call?.receiverId;
    if (call?.status !== 'ringing' || !callerId || !recipientId || callerId === recipientId) return;

    const title = 'HearthOS';
    const body = 'Tap to check what’s new.';
    const successfulDevices = await sendToUserDevices(
      recipientId,
      { title, body },
      {
        type: 'incoming-call',
        roomId: event.params.roomId,
        callerId,
        receiverId: recipientId,
        isVideoCall: call.isVideoCall === true ? 'true' : 'false',
        notificationTag: `hearthos_call_${event.params.roomId}`,
      },
      'incoming-calls',
    );

    if (successfulDevices > 0) {
      await recordNotification(recipientId, 'call', title, body, {
        roomId: event.params.roomId,
        callerId,
      });
    }

    logger.info('Incoming call push sent', {
      roomId: event.params.roomId,
      recipientId,
      successfulDevices,
    });
  },
);

exports.sendAdminCustomPush = onDocumentCreated(
  { document: 'adminPushRequests/{requestId}', timeoutSeconds: 300 },
  async event => {
    const requestRef = event.data?.ref;
    const request = event.data?.data();
    if (!requestRef || !request) return;

    try {
      const { createdBy, title, body, selectedUserIds } = request;
      if (typeof createdBy !== 'string' || !Array.isArray(selectedUserIds) ||
          selectedUserIds.length === 0 || selectedUserIds.length > 200 ||
          typeof title !== 'string' || typeof body !== 'string') {
        await requestRef.set({ status: 'failed', error: 'Invalid request.' }, { merge: true });
        return;
      }

      const db = getFirestore();
      const admin = await db.collection('users').doc(createdBy).get();
      if (admin.data()?.role !== 'admin') {
        await requestRef.set({ status: 'failed', error: 'Admin access required.' }, { merge: true });
        return;
      }

      await requestRef.set({ status: 'sending' }, { merge: true });
      let sentUsers = 0;
      let sentDevices = 0;
      let skippedOptOut = 0;
      let failedUsers = 0;

      for (const userId of [...new Set(selectedUserIds)]) {
        try {
          const profile = await db.collection('users').doc(userId).get();
          if (!profile.exists || profile.data()?.role === 'admin' ||
              profile.data()?.isMessageNotification !== true) {
            skippedOptOut += 1;
            continue;
          }

          const count = await sendToUserDevices(
            userId,
            { title: title.trim(), body: body.trim() },
            {
              type: 'custom-push',
              historyId: `custom_${event.params.requestId}`,
              notificationTag: `hearthos_custom_${event.params.requestId}`,
              requestId: event.params.requestId,
              recipientId: userId,
            },
            'chat-messages',
          );
          if (count > 0) {
            sentUsers += 1;
            sentDevices += count;
            await recordNotification(userId, 'custom', title.trim(), body.trim(), {
              requestId: event.params.requestId,
            });
          }
        } catch (error) {
          failedUsers += 1;
          logger.error('Could not send admin custom push to user.', { userId, error });
        }
      }

      await requestRef.set({
        status: failedUsers > 0 ? 'partial' : 'complete',
        sentUsers,
        sentDevices,
        skippedOptOut,
        failedUsers,
        completedAt: FieldValue.serverTimestamp(),
        selectedUserIds: FieldValue.delete(),
      }, { merge: true });
    } catch (error) {
      logger.error('Admin custom push request failed.', { requestId: event.params.requestId, error });
      await requestRef.set({
        status: 'failed',
        error: 'The notification could not be processed.',
        completedAt: FieldValue.serverTimestamp(),
        selectedUserIds: FieldValue.delete(),
      }, { merge: true });
    }
  },
);

