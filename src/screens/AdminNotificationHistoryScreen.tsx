import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Platform, Pressable, Share } from 'react-native';
import { collection, deleteDoc, doc, getDoc, getFirestore, onSnapshot, orderBy, query, writeBatch } from '@react-native-firebase/firestore';
import { getAuth } from '@react-native-firebase/auth';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { Download, Trash2 } from 'lucide-react-native';
import { HStack, Text, VStack } from '@/src/components/HOSGluestackUI';
import ScreenContainer from '@/src/components/ScreenContainer';
import { moderateScale, scale, verticalScale } from '@/src/utils/scaling';

export default function AdminNotificationHistoryScreen({ navigation, route }: any) {
  const targetUser = route.params?.targetUser;
  const [entries, setEntries] = useState<any[]>([]);
  const displayEntries = React.useMemo(() => {
    const seenChatRooms = new Set<string>();
    return entries.reduce((result: any[], entry) => {
      if (entry.type === 'chat' && entry.roomId) {
        if (seenChatRooms.has(entry.roomId)) {
          const visible = result.find(item => item.type === 'chat' && item.roomId === entry.roomId);
          if (visible) visible.duplicateIds = [...(visible.duplicateIds || []), entry.id];
          return result;
        }
        seenChatRooms.add(entry.roomId);
        result.push({ ...entry, duplicateIds: [] });
        return result;
      }
      result.push(entry);
      return result;
    }, []);
  }, [entries]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let active = true;
    (async () => {
      try {
        const adminId = getAuth().currentUser?.uid;
        if (!adminId) throw new Error('Sign in as an administrator first.');
        const db = getFirestore();
        const profile = await getDoc(doc(db, 'users', adminId));
        if (profile.data()?.role !== 'admin') throw new Error('Admin access is required.');
        if (!targetUser?.uid) throw new Error('No user was selected.');
        const historyQuery = query(
          collection(db, 'users', targetUser.uid, 'notificationHistory'),
          orderBy('createdAt', 'desc'),
        );
        unsubscribe = onSnapshot(historyQuery, snapshot => {
          if (active) setEntries(snapshot.docs.map(item => ({ id: item.id, ...item.data() })));
        }, error => {
          Alert.alert('Could not load notifications', error.message);
        });
      } catch (error: any) {
        Alert.alert('Access denied', error?.message || 'Could not load notification history.');
      } finally { if (active) setLoading(false); }
    })();
    return () => { active = false; unsubscribe?.(); };
  }, [targetUser?.uid]);

  const deleteEntry = (entry: any) => Alert.alert(
    'Delete notification?',
    'This removes this notification from the user’s history.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        try {
          const ids = [entry.id, ...(entry.duplicateIds || [])];
          for (const id of ids) {
            await deleteDoc(doc(getFirestore(), 'users', targetUser.uid, 'notificationHistory', id));
          }
        } catch (error: any) {
          Alert.alert('Delete failed', error?.message || 'Could not delete this notification.');
        }
      } },
    ],
  );

  const deleteAll = () => Alert.alert(
    'Delete all history?',
    `Permanently delete all ${entries.length} notifications for ${targetUser?.displayName || targetUser?.email || 'this user'}?`,
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete all', style: 'destructive', onPress: async () => {
        try {
          for (let start = 0; start < entries.length; start += 450) {
            const batch = writeBatch(getFirestore());
            entries.slice(start, start + 450).forEach(entry => {
              batch.delete(doc(getFirestore(), 'users', targetUser.uid, 'notificationHistory', entry.id));
            });
            await batch.commit();
          }
        } catch (error: any) {
          Alert.alert('Delete failed', error?.message || 'Could not delete the full history.');
        }
      } },
    ],
  );

  const exportHistory = async () => {
    if (displayEntries.length === 0) {
      Alert.alert('No notifications', 'There is no notification history to export.');
      return;
    }
    setExporting(true);
    try {
      const headers = ['createdAt', 'type', 'appName', 'packageName', 'title', 'body', 'senderName', 'roomId'];
      const cell = (value: any) => `"${String(value ?? '').replace(/"/g, '""')}"`;
      const csv = [headers.map(cell).join(','), ...displayEntries.map(entry => headers.map(key => {
        const value = entry[key];
        const formatted = key === 'createdAt' ? value?.toDate?.()?.toISOString?.() || value : value;
        return cell(formatted);
      }).join(','))].join('\n');
      const username = String(targetUser?.displayName || targetUser?.email || targetUser.uid)
        .replace(/[^a-z0-9_-]/gi, '_');
      const filename = `notification_history_${username}_${Date.now()}.csv`;
      const path = `${ReactNativeBlobUtil.fs.dirs.CacheDir}/${filename}`;
      await ReactNativeBlobUtil.fs.writeFile(path, '\uFEFF' + csv, 'utf8');
      if (Platform.OS === 'android') {
        await ReactNativeBlobUtil.MediaCollection.copyToMediaStore(
          { name: filename, parentFolder: 'HearthOS', mimeType: 'text/csv' }, 'Download', path,
        );
        Alert.alert('Export saved', `${filename} is in Downloads/HearthOS.`);
      } else {
        await Share.share({ title: filename, url: `file://${path}` });
      }
    } catch (error: any) {
      Alert.alert('Export failed', error?.message || 'Could not export notification history.');
    } finally { setExporting(false); }
  };

  const timeText = (value: any) => {
    const date = value?.toDate?.();
    return date ? date.toLocaleString() : 'Time unavailable';
  };

  const title = targetUser?.displayName || targetUser?.email || 'User';
  return <ScreenContainer
    showHeader
    headerTitle="Notification History"
    headerTheme="green"
    role="admin"
    scrollable={false}
    onBackPress={() => navigation.goBack()}
  >
    <VStack style={{ flex: 1, gap: verticalScale(10) }}>
      <Text style={{ fontSize: moderateScale(13) }} className="text-slate-300">{title} · {displayEntries.length} notifications</Text>
      <HStack style={{ gap: scale(10) }}>
        <Pressable onPress={exportHistory} disabled={exporting} style={{ flex: 1, padding: scale(12), borderRadius: scale(10) }} className="bg-emerald-700">
          <HStack style={{ gap: scale(8) }} className="items-center justify-center"><Download color="white" size={scale(18)} /><Text className="font-bold text-white">{exporting ? 'Exporting…' : 'Export CSV'}</Text></HStack>
        </Pressable>
        <Pressable onPress={deleteAll} disabled={entries.length === 0} style={{ flex: 1, padding: scale(12), borderRadius: scale(10), opacity: entries.length ? 1 : 0.5 }} className="bg-red-700">
          <HStack style={{ gap: scale(8) }} className="items-center justify-center"><Trash2 color="white" size={scale(18)} /><Text className="font-bold text-white">Delete all</Text></HStack>
        </Pressable>
      </HStack>

      {loading ? <ActivityIndicator color="#E65100" /> : <FlatList
        data={displayEntries}
        keyExtractor={item => item.id}
        contentContainerStyle={{ paddingBottom: scale(10), flexGrow: 1 }}
        ListEmptyComponent={<Text style={{ padding: scale(16) }} className="text-slate-300">No notification history yet.</Text>}
        renderItem={({ item }) => (
          <HStack style={{ padding: scale(13), borderRadius: scale(12), marginBottom: verticalScale(9), gap: scale(10) }} className="bg-slate-50 items-start justify-between">
            <VStack style={{ flex: 1, gap: verticalScale(4) }}>
              <Text style={{ fontSize: moderateScale(15) }} className="font-bold text-slate-800">{item.title || item.appName || 'Notification'}</Text>
              <Text style={{ fontSize: moderateScale(13) }} className="text-slate-600">{item.body || ''}</Text>
              <Text style={{ fontSize: moderateScale(11) }} className="text-slate-400">{item.appName ? `${item.appName} · ` : ''}{item.type || 'notification'} · {timeText(item.createdAt)}</Text>
            </VStack>
            <Pressable accessibilityLabel="Delete notification" onPress={() => deleteEntry(item)} hitSlop={8} style={{ padding: scale(7) }}>
              <Trash2 color="#B91C1C" size={scale(19)} />
            </Pressable>
          </HStack> 
        )}
      />}
    </VStack>
  </ScreenContainer>;
}
