import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Platform, Pressable, Share } from 'react-native';
import { collection, deleteDoc, doc, getDoc, getFirestore, onSnapshot, orderBy, query } from '@react-native-firebase/firestore';
import { getAuth } from '@react-native-firebase/auth';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { Download, Trash2 } from 'lucide-react-native';
import { HStack, Text, VStack } from '@/src/components/HOSGluestackUI';
import ScreenContainer from '@/src/components/ScreenContainer';
import { moderateScale, scale, verticalScale } from '@/src/utils/scaling';

export default function AdminPhoneCallHistoryScreen({ navigation, route }: any) {
  const targetUser = route.params?.targetUser;
  const [calls, setCalls] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [syncEnabled, setSyncEnabled] = useState(false);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    (async () => {
      try {
        const adminId = getAuth().currentUser?.uid;
        if (!adminId) throw new Error('Sign in as an administrator first.');
        const db = getFirestore();
        const admin = await getDoc(doc(db, 'users', adminId));
        if (admin.data()?.role !== 'admin') throw new Error('Admin access is required.');
        if (!targetUser?.uid) throw new Error('No user was selected.');
        const targetProfile = await getDoc(doc(db, 'users', targetUser.uid));
        const enabled = targetProfile.data()?.callHistorySyncEnabled === true;
        if (active) setSyncEnabled(enabled);
        if (!enabled) {
          if (active) setCalls([]);
          return;
        }
        const callQuery = query(
          collection(db, 'users', targetUser.uid, 'phoneCallHistory'),
          orderBy('date', 'desc'),
        );
        unsubscribe = onSnapshot(callQuery, snapshot => {
          if (active) setCalls(snapshot.docs.map(item => ({ id: item.id, ...item.data() })));
        }, error => Alert.alert('Could not load call history', error.message));
      } catch (error: any) {
        Alert.alert('Access denied', error?.message || 'Could not load call history.');
      } finally { if (active) setLoading(false); }
    })();
    return () => { active = false; unsubscribe?.(); };
  }, [targetUser?.uid]);

  const exportHistory = async () => {
    if (!calls.length) { Alert.alert('No call history', 'There are no call records to export.'); return; }
    setExporting(true);
    try {
      const headers = ['date', 'name', 'number', 'type', 'durationSeconds'];
      const cell = (value: any) => `"${String(value ?? '').replace(/"/g, '""')}"`;
      const csv = [headers.map(cell).join(','), ...calls.map(call => headers.map(key => {
        const value = key === 'date' ? new Date(Number(call.date)).toISOString() : call[key];
        return cell(value);
      }).join(','))].join('\n');
      const safeName = String(targetUser?.displayName || targetUser?.email || targetUser.uid).replace(/[^a-z0-9_-]/gi, '_');
      const filename = `phone_call_history_${safeName}_${Date.now()}.csv`;
      const path = `${ReactNativeBlobUtil.fs.dirs.CacheDir}/${filename}`;
      await ReactNativeBlobUtil.fs.writeFile(path, '\uFEFF' + csv, 'utf8');
      if (Platform.OS === 'android') {
        await ReactNativeBlobUtil.MediaCollection.copyToMediaStore(
          { name: filename, parentFolder: 'HearthOS', mimeType: 'text/csv' }, 'Download', path,
        );
        Alert.alert('Export saved', `${filename} is in Downloads/HearthOS.`);
      } else await Share.share({ title: filename, url: `file://${path}` });
    } catch (error: any) {
      Alert.alert('Export failed', error?.message || 'Could not export call history.');
    } finally { setExporting(false); }
  };

  const removeCall = (call: any) => Alert.alert('Delete call record?', 'This removes the record from HearthOS history.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: async () => {
      try { await deleteDoc(doc(getFirestore(), 'users', targetUser.uid, 'phoneCallHistory', call.id)); }
      catch (error: any) { Alert.alert('Delete failed', error?.message || 'Could not delete this record.'); }
    } },
  ]);

  const typeLabel = (type: number) => ({ 1: 'Incoming', 2: 'Outgoing', 3: 'Missed', 4: 'Voicemail', 5: 'Rejected', 6: 'Blocked' } as Record<number, string>)[type] || 'Call';
  return <ScreenContainer showHeader headerTitle="Phone Call History" headerTheme="green" role="admin" scrollable={false} backgroundColor="#022C22" onBackPress={() => navigation.goBack()}>
    <VStack style={{ flex: 1, gap: verticalScale(10) }}>
      <Text style={{ fontSize: moderateScale(13) }} className="text-slate-300">{targetUser?.displayName || targetUser?.email || 'User'} · {calls.length} calls</Text>
      {!loading && !syncEnabled && <VStack style={{ padding: scale(16), borderRadius: scale(13), gap: verticalScale(6) }} className="bg-white/10">
        <Text style={{ fontSize: moderateScale(15) }} className="font-bold text-white">Call history is not synced</Text>
        <Text style={{ fontSize: moderateScale(13) }} className="text-emerald-100">This user must enable “Share phone call history” in their Settings and allow Android call-log access. Their calls will appear here after HearthOS syncs them.</Text>
      </VStack>}
      <Pressable onPress={() => void exportHistory()} disabled={exporting || calls.length === 0} style={{ padding: scale(12), borderRadius: scale(10), opacity: calls.length ? 1 : 0.5 }} className="bg-emerald-700">
        <HStack style={{ gap: scale(8) }} className="items-center justify-center"><Download color="white" size={scale(18)} /><Text className="font-bold text-white">{exporting ? 'Exporting…' : 'Export CSV'}</Text></HStack>
      </Pressable>
      {loading ? <ActivityIndicator color="#E65100" /> : syncEnabled ? <FlatList
        data={calls}
        keyExtractor={item => item.id}
        contentContainerStyle={{ paddingBottom: scale(10), flexGrow: 1 }}
        ListEmptyComponent={<Text style={{ padding: scale(16) }} className="text-slate-300">No synced call history.</Text>}
        renderItem={({ item }) => (
          <HStack style={{ padding: scale(13), borderRadius: scale(12), marginBottom: verticalScale(9), gap: scale(10) }} className="bg-slate-50 items-center justify-between">
            <VStack style={{ flex: 1, gap: verticalScale(4) }}>
              <Text style={{ fontSize: moderateScale(15) }} className="font-bold text-slate-800">{item.name || item.number || 'Unknown number'}</Text>
              {!!item.name && <Text style={{ fontSize: moderateScale(12) }} className="text-slate-500">{item.number || 'Number unavailable'}</Text>}
              <Text style={{ fontSize: moderateScale(11) }} className="text-slate-500">{typeLabel(Number(item.type))} · {Math.floor(Number(item.durationSeconds || 0) / 60)}m {Number(item.durationSeconds || 0) % 60}s · {new Date(Number(item.date)).toLocaleString()}</Text>
            </VStack>
            <Pressable accessibilityLabel="Delete call record" onPress={() => removeCall(item)} hitSlop={8} style={{ padding: scale(7) }}><Trash2 color="#B91C1C" size={scale(19)} /></Pressable>
          </HStack>
        )}
      /> : null}
    </VStack>
  </ScreenContainer>;
}
