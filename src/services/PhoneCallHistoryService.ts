import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { collection, doc, getDoc, getFirestore, serverTimestamp, updateDoc, writeBatch } from '@react-native-firebase/firestore';

const syncLocks = new Set<string>();

export async function syncPhoneCallHistory(userId: string): Promise<void> {
  if (!userId || Platform.OS !== 'android' || syncLocks.has(userId)) return;
  syncLocks.add(userId);
  try {
    if (!(await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_CALL_LOG))) {
      await updateDoc(doc(getFirestore(), 'users', userId), { callHistorySyncEnabled: false });
      return;
    }
    const reader = NativeModules.PhoneCallHistory;
    if (!reader?.getCallLogs) throw new Error('Android call history reader is unavailable. Rebuild and reinstall HearthOS.');

    const db = getFirestore();
    const profileRef = doc(db, 'users', userId);
    const profile = await getDoc(profileRef);
    if (profile.data()?.callHistorySyncEnabled !== true) return;
    const lastSync = profile.data()?.callHistoryLastSyncAt?.toMillis?.() || 0;
    const records: any[] = await reader.getCallLogs();
    // Records at or before the last successful sync have already been processed.
    const recordsToUpload = records.filter(record => Number(record.date) > lastSync).slice(0, 50);
    //const recordsToUpload = records.slice(0, 100);
    for (let start = 0; start < recordsToUpload.length; start += 450) {
      const batch = writeBatch(db);
      recordsToUpload.slice(start, start + 450).forEach(record => {
        const callRef = doc(collection(db, 'users', userId, 'phoneCallHistory'), `call_${record.id}`);
        batch.set(callRef, {
          number: String(record.number || ''),
          name: String(record.name || ''),
          date: Number(record.date || 0),
          durationSeconds: Number(record.durationSeconds || 0),
          type: Number(record.type || 0),
          syncedAt: serverTimestamp(),
        }, { merge: true });
      });
      await batch.commit();
    }
    await updateDoc(profileRef, { callHistoryLastSyncAt: serverTimestamp() });
  } catch (error) {
    console.error('[Phone call history] Sync failed:', error);
  } finally {
    syncLocks.delete(userId);
  }
}
