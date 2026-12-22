import AsyncStorage from '@react-native-async-storage/async-storage';
import notifee, {
  AlarmType, AndroidCategory, AndroidImportance, AndroidNotificationSetting,
  AuthorizationStatus, EventType, TriggerType,
} from '@notifee/react-native';
import { Platform } from 'react-native';
import { getAuth, getIdToken } from '@react-native-firebase/auth';
import { API_BASE_URL_DEV } from '../utils/environment';

export interface Reminder {
  id: string;
  reason: string;
  timestamp: number;
}

const storageKey = (owner: string) => `hearthos.reminders.v1.${owner}`;
const channelId = 'reminder-alarms-v1';

async function reminderRequest(owner: string, body?: object): Promise<any> {
  const user = getAuth().currentUser;
  if (!user || user.uid !== owner) throw new Error('Please sign in to use reminders.');
  // Reminder lists are user-specific and can change after every save or delete.
  const endpoint = `${API_BASE_URL_DEV}/reminders/reminders-sync.php`;
  const url = body ? endpoint : `${endpoint}?_ts=${Date.now()}`;
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Bearer ${await getIdToken(user)}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const responseText = await response.text();
  let result: any;
  try {
    result = JSON.parse(responseText);
  } catch {
    throw new Error(`Reminder endpoint returned a non-JSON response (HTTP ${response.status}, ${response.headers.get('content-type') || 'unknown content type'}) from ${endpoint}.`);
  }
  if (!response.ok || !result?.success) throw new Error(result?.message || 'Reminder request failed.');
  return result;
}

export async function loadReminders(owner: string): Promise<Reminder[]> {
  if (!owner || owner === 'guest') throw new Error('Please sign in to use reminders.');
  // Import the previous local records once, retaining them until every upload succeeds.
  const stored = await AsyncStorage.getItem(storageKey(owner));
  if (stored) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(stored);
    } catch {
      throw new Error('The locally saved reminder data could not be read. It has been retained for recovery.');
    }
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (typeof item?.id === 'string' && typeof item.reason === 'string' && Number.isFinite(item.timestamp)) {
          await reminderRequest(owner, { action: 'import', ...item });
        }
      }
      await AsyncStorage.removeItem(storageKey(owner));
    }
  }
  const result = await reminderRequest(owner);
  return Array.isArray(result.reminders) ? result.reminders : [];
}

export async function saveReminder(owner: string, reminder: Reminder): Promise<void> {
  await reminderRequest(owner, { action: 'save', ...reminder });
}

export async function deleteReminder(owner: string, id: string): Promise<void> {
  await reminderRequest(owner, { action: 'delete', id });
}

export async function restoreReminderSchedule(owner: string): Promise<void> {
  const reminders = await loadReminders(owner);
  const settings = await notifee.getNotificationSettings();
  if (settings.authorizationStatus !== AuthorizationStatus.AUTHORIZED &&
      settings.authorizationStatus !== AuthorizationStatus.PROVISIONAL) return;
  if (Platform.OS === 'android' && settings.android.alarm === AndroidNotificationSetting.DISABLED) return;
  const scheduled = new Set(await notifee.getTriggerNotificationIds());
  for (const reminder of reminders) {
    if (reminder.timestamp > Date.now() && !scheduled.has(reminder.id)) await scheduleReminder(reminder);
  }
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
  await notifee.cancelTriggerNotification(id);
  await notifee.cancelNotification(id);
}

export async function handleReminderEvent({ type, detail }: { type: EventType; detail: { pressAction?: { id: string }; notification?: { id?: string } } }) {
  if (type === EventType.ACTION_PRESS && detail.pressAction?.id === 'stop-reminder' && detail.notification?.id) {
    await cancelReminder(detail.notification.id);
  }
}
