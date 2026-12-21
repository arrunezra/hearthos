import AsyncStorage from '@react-native-async-storage/async-storage';
import notifee, {
  AlarmType, AndroidCategory, AndroidImportance, AndroidNotificationSetting,
  AuthorizationStatus, EventType, TriggerType,
} from '@notifee/react-native';
import { Platform } from 'react-native';

export interface Reminder {
  id: string;
  reason: string;
  timestamp: number;
}

const storageKey = (owner: string) => `hearthos.reminders.v1.${owner}`;
const channelId = 'reminder-alarms-v1';

export async function loadReminders(owner: string): Promise<Reminder[]> {
  const stored = await AsyncStorage.getItem(storageKey(owner));
  if (!stored) return [];
  const parsed = JSON.parse(stored);
  return Array.isArray(parsed)
    ? parsed.filter((item): item is Reminder =>
      typeof item?.id === 'string' && typeof item.reason === 'string' && Number.isFinite(item.timestamp))
    : [];
}

export function saveReminders(owner: string, reminders: Reminder[]): Promise<void> {
  return AsyncStorage.setItem(storageKey(owner), JSON.stringify(reminders));
}

export async function scheduleReminder(reminder: Reminder): Promise<void> {
  const settings = await notifee.requestPermission();
  if (settings.authorizationStatus !== AuthorizationStatus.AUTHORIZED &&
      settings.authorizationStatus !== AuthorizationStatus.PROVISIONAL) {
    throw new Error('Allow notifications in device settings to receive reminders.');
  }
  if (Platform.OS === 'android' && settings.android.alarm === AndroidNotificationSetting.DISABLED) {
    throw new Error('Allow Alarms & reminders in Android settings, then save again.');
  }
  if (Platform.OS === 'android') {
    await notifee.createChannel({
      id: channelId, name: 'Reminder alarms', importance: AndroidImportance.HIGH,
      sound: 'default', vibration: true,
    });
  }
  await notifee.createTriggerNotification({
    id: reminder.id,
    title: 'Reminder alarm',
    body: reminder.reason,
    android: {
      channelId, category: AndroidCategory.ALARM, loopSound: true, ongoing: true,
      color: '#10B981', smallIcon: 'ic_reminder_bell',
      pressAction: { id: 'default' },
      actions: [{ title: 'Stop alarm', icon: 'ic_reminder_stop', pressAction: { id: 'stop-reminder' } }],
    },
  }, {
    type: TriggerType.TIMESTAMP,
    timestamp: reminder.timestamp,
    ...(Platform.OS === 'android' ? { alarmManager: { type: AlarmType.SET_EXACT_AND_ALLOW_WHILE_IDLE } } : {}),
  });
}

export async function cancelReminder(id: string): Promise<void> {
  await notifee.cancelNotification(id);
}

export async function handleReminderEvent({ type, detail }: { type: EventType; detail: { pressAction?: { id: string }; notification?: { id?: string } } }) {
  if (type === EventType.ACTION_PRESS && detail.pressAction?.id === 'stop-reminder' && detail.notification?.id) {
    await cancelReminder(detail.notification.id);
  }
}
