import AsyncStorage from '@react-native-async-storage/async-storage';
import notifee, {
    AndroidImportance,
    AuthorizationStatus,
    TimeUnit,
    TriggerType,
} from '@notifee/react-native';

export const DAILY_WATER_GOAL_ML = 5000;
const WATER_TRACKER_STORAGE_KEY = 'hearthos.water-tracker.v1';
const WATER_REMINDER_PREFERENCE_KEY = 'hearthos.water-reminder-enabled.v1';
const WATER_REMINDER_NOTIFICATION_ID = 'hourly-water-reminder';
const WATER_REMINDER_CHANNEL_ID = 'water-reminders';

export interface WaterIntakeEntry {
    id: string;
    amountMl: number;
    timestamp: number;
}

export interface WaterTrackerData {
    records: Record<string, WaterIntakeEntry[]>;
}

export const emptyWaterTrackerData: WaterTrackerData = {
    records: {},
};

export function getLocalDateKey(date: Date = new Date()): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return year + '-' + month + '-' + day;
}

export async function loadWaterTrackerData(): Promise<WaterTrackerData> {
    const stored = await AsyncStorage.getItem(WATER_TRACKER_STORAGE_KEY);
    if (!stored) return emptyWaterTrackerData;

    try {
        const parsed = JSON.parse(stored) as Partial<WaterTrackerData>;
        const records = parsed.records && typeof parsed.records === 'object'
            ? parsed.records
            : {};

        return {
            records: Object.fromEntries(
                Object.entries(records).map(([date, entries]) => [
                    date,
                    Array.isArray(entries)
                        ? entries.filter((entry): entry is WaterIntakeEntry =>
                            typeof entry?.id === 'string' &&
                            Number.isFinite(entry.amountMl) && entry.amountMl > 0 &&
                            Number.isFinite(entry.timestamp),
                        )
                        : [],
                ]),
            ),
        };
    } catch {
        return emptyWaterTrackerData;
    }
}

export function saveWaterTrackerData(data: WaterTrackerData): Promise<void> {
    return AsyncStorage.setItem(WATER_TRACKER_STORAGE_KEY, JSON.stringify(data));
}

async function scheduleHourlyWaterReminder(): Promise<void> {
    await notifee.createChannel({
        id: WATER_REMINDER_CHANNEL_ID,
        name: 'Water reminders',
        importance: AndroidImportance.DEFAULT,
    });

    await notifee.cancelTriggerNotification(WATER_REMINDER_NOTIFICATION_ID);
    await notifee.createTriggerNotification(
        {
            id: WATER_REMINDER_NOTIFICATION_ID,
            title: 'Drink more water',
            body: 'Take a moment to drink some water and log it in your tracker.',
            android: {
                channelId: WATER_REMINDER_CHANNEL_ID,
                tag: 'hourly-water-reminder',
                pressAction: { id: 'default' },
            },
        },
        {
            type: TriggerType.INTERVAL,
            interval: 1,
            timeUnit: TimeUnit.HOURS,
        },
    );
}

export async function getWaterNotificationPreference(): Promise<boolean> {
    return (await AsyncStorage.getItem(WATER_REMINDER_PREFERENCE_KEY)) === 'true';
}

export async function restoreWaterReminderSchedule(): Promise<void> {
    if (!(await getWaterNotificationPreference())) return;

    const permission = await notifee.getNotificationSettings();
    if (permission.authorizationStatus < AuthorizationStatus.AUTHORIZED) return;

    const scheduledIds = await notifee.getTriggerNotificationIds();
    if (!scheduledIds.includes(WATER_REMINDER_NOTIFICATION_ID)) {
        await scheduleHourlyWaterReminder();
    }
}

export async function setWaterNotificationPreference(enabled: boolean): Promise<boolean> {
    if (enabled) {
        const permission = await notifee.requestPermission();
        if (permission.authorizationStatus < AuthorizationStatus.AUTHORIZED) return false;

        await scheduleHourlyWaterReminder();
    } else {
        await notifee.cancelTriggerNotification(WATER_REMINDER_NOTIFICATION_ID);
    }

    await AsyncStorage.setItem(WATER_REMINDER_PREFERENCE_KEY, String(enabled));
    return true;
}
