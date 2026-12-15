import notifee, {
    AndroidImportance,
    AuthorizationStatus,
} from '@notifee/react-native';
import {
    getMessaging,
    getToken,
    onMessage,
    onTokenRefresh,
} from '@react-native-firebase/messaging';
import {
    arrayRemove,
    arrayUnion,
    doc,
    getFirestore,
    onSnapshot,
    setDoc,
} from '@react-native-firebase/firestore';

const CHAT_CHANNEL_ID = 'chat-messages';
let activeChatRoomId: string | null = null;

export function setActiveChatRoom(roomId: string | null): void {
    activeChatRoomId = roomId;
}

async function savePushToken(userId: string, token: string): Promise<void> {
    await setDoc(
        doc(getFirestore(), 'pushTokens', userId),
        { tokens: arrayUnion(token) },
        { merge: true },
    );
}

async function removePushToken(userId: string, token: string): Promise<void> {
    await setDoc(
        doc(getFirestore(), 'pushTokens', userId),
        { tokens: arrayRemove(token) },
        { merge: true },
    );
}

export function initializeChatNotifications(userId: string): () => void {
    const messaging = getMessaging();
    let disposed = false;
    let activeToken: string | null = null;
    let messageNotificationsEnabled = false;
    let settingUpForeground = false;
    let unsubscribeForegroundMessage: (() => void) | null = null;
    let unsubscribeTokenRefresh: (() => void) | null = null;

    const persistToken = async (token: string) => {
        if (activeToken && activeToken !== token) {
            await removePushToken(userId, activeToken);
        }
        await savePushToken(userId, token);
        activeToken = token;
    };

    void notifee.createChannel({
        id: CHAT_CHANNEL_ID,
        name: 'Chat messages',
        importance: AndroidImportance.HIGH,
    }).catch(error => {
        console.error('[Notifications] Could not create Android channels:', error);
    });

    const unsubscribeUser = onSnapshot(
        doc(getFirestore(), 'users', userId),
        snapshot => {
            messageNotificationsEnabled = snapshot.data()?.isMessageNotification === true;

            if (!messageNotificationsEnabled) {
                unsubscribeForegroundMessage?.();
                unsubscribeForegroundMessage = null;
                return;
            }
            if (unsubscribeForegroundMessage || settingUpForeground) return;

            settingUpForeground = true;
            void (async () => {
                try {
                    const permission = await notifee.requestPermission();
                    if (
                        disposed ||
                        !messageNotificationsEnabled ||
                        permission.authorizationStatus < AuthorizationStatus.AUTHORIZED
                    ) return;

                    unsubscribeForegroundMessage = onMessage(messaging, async remoteMessage => {
                        const notificationType = remoteMessage.data?.type;
                        if (!messageNotificationsEnabled ||
                            (notificationType !== 'chat-message' && notificationType !== 'custom-push')) return;
                        if (notificationType === 'chat-message' && activeChatRoomId) return;
                        const senderName = remoteMessage.data?.senderName;
                        await notifee.displayNotification({
                            title: remoteMessage.notification?.title || (notificationType === 'chat-message' ? 'You have a new chat' : 'HearthOS'),
                            body: remoteMessage.notification?.body || (notificationType === 'chat-message'
                                ? (senderName ? 'New message from ' + senderName : 'Open HearthOS to view your message.')
                                : 'You have a new notification.'),
                            data: remoteMessage.data,
                            android: {
                                channelId: CHAT_CHANNEL_ID,
                                ...(remoteMessage.data?.notificationTag ? { tag: remoteMessage.data.notificationTag } : {}),
                                pressAction: { id: 'default' },
                            },
                        });
                    });
                } catch (error) {
                    console.error('[Chat notifications] Could not enable foreground notifications:', error);
                } finally {
                    settingUpForeground = false;
                }
            })();
        },
        error => console.error('[Chat notifications] User setting listener failed:', error),
    );

    void (async () => {
        try {
            const token = await getToken(messaging);
            if (disposed) return;
            await persistToken(token);

            unsubscribeTokenRefresh = onTokenRefresh(messaging, refreshedToken => {
                void persistToken(refreshedToken).catch(error => {
                    console.error('[Chat notifications] Could not save refreshed FCM token:', error);
                });
            });
        } catch (error) {
            console.error('[Chat notifications] Setup failed:', error);
        }
    })();

    return () => {
        disposed = true;
        unsubscribeUser();
        unsubscribeForegroundMessage?.();
        unsubscribeTokenRefresh?.();
        if (activeToken) {
            void removePushToken(userId, activeToken).catch(error => {
                console.error('[Chat notifications] Could not remove signed-out device token:', error);
            });
        }
    };
}
