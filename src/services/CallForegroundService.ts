import { Platform } from 'react-native';
import notifee, {
    AndroidCategory,
    AndroidForegroundServiceType,
    AndroidImportance,
} from '@notifee/react-native';

const ACTIVE_CALL_CHANNEL = 'active-calls';

let foregroundTaskRegistered = false;

export function registerCallForegroundService() {
    if (Platform.OS !== 'android' || foregroundTaskRegistered) return;

    // Keep the foreground service alive until the active call explicitly ends.
    notifee.registerForegroundService(() => new Promise<void>(() => {}));
    foregroundTaskRegistered = true;
}

export async function startCallForegroundService(roomId: string, isVideoCall: boolean, peerName?: string) {
    if (Platform.OS !== 'android') return;
    registerCallForegroundService();

    await notifee.createChannel({
        id: ACTIVE_CALL_CHANNEL,
        name: 'Active calls',
        importance: AndroidImportance.LOW,
    });

    const displayName = peerName?.trim();
    const callType = isVideoCall ? 'Video' : 'Audio';

    await notifee.displayNotification({
        id: `active-call-${roomId}`,
        title: displayName ? `${callType} call with ${displayName}` : `${callType} call in progress`,
        body: 'Tap to return to your call.',
        android: {
            channelId: ACTIVE_CALL_CHANNEL,
            category: AndroidCategory.CALL,
            asForegroundService: true,
            foregroundServiceTypes: [
                AndroidForegroundServiceType.FOREGROUND_SERVICE_TYPE_MICROPHONE,
                ...(isVideoCall ? [AndroidForegroundServiceType.FOREGROUND_SERVICE_TYPE_CAMERA] : []),
            ],
            ongoing: true,
            autoCancel: false,
            onlyAlertOnce: true,
            pressAction: { id: 'default' },
        },
    });
}

export async function stopCallForegroundService(roomId: string) {
    if (Platform.OS !== 'android') return;

    await Promise.allSettled([
        notifee.cancelNotification(`active-call-${roomId}`),
        notifee.stopForegroundService(),
    ]);
}
