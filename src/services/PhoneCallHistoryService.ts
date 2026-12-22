import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { doc, getDoc, getFirestore, updateDoc } from '@react-native-firebase/firestore';
import { getAuth, getIdToken } from '@react-native-firebase/auth';

const PHONE_CALL_HISTORY_API =
  'https://hearthos.jeasuns.com/api/contacts/phone-call-history-sync.php';

const syncLocks = new Set<string>();

interface CallHistoryRecord {
  id: string | number;
  number?: string;
  name?: string;
  date?: number;
  durationSeconds?: number;
  type?: number;
}

async function getHeaders(userId: string) {
  const user = getAuth().currentUser;
  if (!user || user.uid !== userId) throw new Error('Please sign in again.');
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${await getIdToken(user)}`,
  };
}

async function parseResponse(response: Response) {
  const result = await response.json();
  if (!response.ok || !result?.success) {
    throw new Error(result?.message || `Request failed (${response.status}).`);
  }
  return result;
}

export async function syncPhoneCallHistory(userId: string): Promise<void> {
  if (!userId || Platform.OS !== 'android' || syncLocks.has(userId)) return;
  syncLocks.add(userId);

  try {
    const permitted = await PermissionsAndroid.check(
      PermissionsAndroid.PERMISSIONS.READ_CALL_LOG,
    );
    if (!permitted) {
      // Sharing preference intentionally remains in Firestore.
      await updateDoc(doc(getFirestore(), 'users', userId), {
        callHistorySyncEnabled: false,
      });
      return;
    }

    const profile = await getDoc(doc(getFirestore(), 'users', userId));
    if (profile.data()?.callHistorySyncEnabled !== true) return;

    const reader = NativeModules.PhoneCallHistory;
    if (!reader?.getCallLogs) {
      throw new Error(
        'Android call history reader is unavailable. Rebuild and reinstall HearthOS.',
      );
    }

    const headers = await getHeaders(userId);
    const stateResponse = await fetch(
      `${PHONE_CALL_HISTORY_API}?userId=${encodeURIComponent(userId)}`,
      { method: 'GET', headers },
    );
    const state = await parseResponse(stateResponse);
    const lastSyncAt = Number(state.lastSyncAt || 0);

    const records: CallHistoryRecord[] = await reader.getCallLogs();
    const pending = records
    .filter(record => Number(record.date || 0) > lastSyncAt)
    .sort((a, b) => Number(a.date || 0) - Number(b.date || 0))
    .slice(-50);

    // Send all pending records in 50-record batches. The server advances the
    // cursor only to the greatest date in each successfully saved batch.
    for (let start = 0; start < pending.length; start += 50) {
      const batch = pending.slice(start, start + 50);
      const response = await fetch(PHONE_CALL_HISTORY_API, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          userId,
          records: batch.map(record => ({
            id: String(record.id),
            number: String(record.number || ''),
            name: String(record.name || ''),
            date: Number(record.date || 0),
            durationSeconds: Number(record.durationSeconds || 0),
            type: Number(record.type || 0),
          })),
        }),
      });
      await parseResponse(response);
    }

    console.log('[Phone call history] Sync completed:', {
      userId,
      uploaded: pending.length,
    });
  } catch (error) {
    console.error('[Phone call history] Sync failed:', error);
  } finally {
    syncLocks.delete(userId);
  }
}
