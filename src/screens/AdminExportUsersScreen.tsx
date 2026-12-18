import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Platform, Share, TouchableOpacity } from 'react-native';
import { collection, doc, getDoc, getDocs, getFirestore, orderBy, query } from '@react-native-firebase/firestore';
import { getAuth } from '@react-native-firebase/auth';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { Box, HStack, Text, VStack } from '@/src/components/HOSGluestackUI';
import { ChevronRight, User } from 'lucide-react-native';
import { moderateScale, scale, verticalScale } from '@/src/utils/scaling';
import ScreenContainer from '@/src/components/ScreenContainer';

type ExportType = 'contacts' | 'notifications' | 'phoneCalls';

export default function AdminExportUsersScreen({ navigation, route }: any) {
  const type = route.params?.type as ExportType;
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [exportingUid, setExportingUid] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const uid = getAuth().currentUser?.uid;
        if (!uid) throw new Error('Sign in as an administrator first.');
        const db = getFirestore();
        const profile = await getDoc(doc(db, 'users', uid));
        if (profile.data()?.role !== 'admin') throw new Error('Admin access is required.');
        const snapshot = await getDocs(collection(db, 'users'));
        const userList: any[] = snapshot.docs.map(d => ({ uid: d.id, ...d.data() }));
        if (active) setUsers(userList.filter(user => user.role !== 'admin'));
      } catch (error: any) {
        Alert.alert('Access denied', error?.message || 'Could not load users.');
      } finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [type]);

  const exportUser = async (user: any) => {
    if (type === 'notifications') {
      navigation.navigate('AdminNotificationHistory', { targetUser: user });
      return;
    }
    if (type === 'phoneCalls') {
      navigation.navigate('AdminPhoneCallHistory', { targetUser: user });
      return;
    }
    if (type === 'contacts' && user.contactBackupEnabled !== true) {
      Alert.alert('No contact backup', 'This user needs to sign in on their phone and allow HearthOS Contacts permission first. Their contacts will then sync automatically.');
      return;
    }
    setExportingUid(user.uid);
    try {
      const db = getFirestore();
      const subcollection = 'contactBackups';
      const dataQuery = query(collection(db, 'users', user.uid, subcollection), orderBy('createdAt', 'desc'));
      const snapshot = await getDocs(dataQuery);
      if (snapshot.empty) {
        throw new Error('This user has not granted Contacts permission and synced a backup yet.');
      }
      const rows = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
      const headers = ['name', 'phoneNumbers', 'emails', 'organization'];
      const csvCell = (value: any) => `"${String(value ?? '').replace(/"/g, '""')}"`;
      const csv = [headers.map(csvCell).join(','), ...rows.map(row => headers.map(key => {
        const value = (row as any)[key];
        return csvCell(value && typeof value === 'object' ? JSON.stringify(value) : value?.toDate?.()?.toISOString?.() || value);
      }).join(','))].join('\n');
      const safeName = String(user.displayName || user.email || user.uid).replace(/[^a-z0-9_-]/gi, '_');
      const filename = `${type}_${safeName}_${Date.now()}.csv`;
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
      Alert.alert('Export failed', error?.message || 'Could not export this data.');
    } finally { setExportingUid(null); }
  };

  const title = type === 'contacts' ? 'Contact Backup' : type === 'phoneCalls' ? 'Phone Call History' : 'Notification History';
  return <ScreenContainer showHeader headerTitle={title} headerTheme="green" role="admin" scrollable={false} backgroundColor="#022C22">
    {loading ? <ActivityIndicator color="#E65100" /> : <FlatList
      data={users} keyExtractor={item => item.uid} contentContainerStyle={{ paddingVertical: scale(8) }}
      ListEmptyComponent={<Text style={{ padding: scale(18), fontSize: moderateScale(14) }} className="text-white">No users found.</Text>}
      renderItem={({ item }) => <TouchableOpacity onPress={() => exportUser(item)} disabled={!!exportingUid}
        style={{ padding: scale(14), borderRadius: scale(12), marginBottom: verticalScale(10) }} className="bg-slate-50">
        <HStack className="items-center justify-between">
          <HStack style={{ gap: scale(12) }} className="items-center">
            <Box style={{ width: scale(40), height: scale(40), borderRadius: scale(20) }} className="bg-slate-200 items-center justify-center"><User color="#64748B" size={scale(20)} /></Box>
            <VStack><Text style={{ fontSize: moderateScale(15) }} className="font-bold text-slate-800">{item.displayName || item.email || item.uid}</Text>
              <Text style={{ fontSize: moderateScale(12) }} className="text-slate-500">{exportingUid === item.uid ? 'Preparing CSV…' : item.email || item.uid}</Text></VStack>
          </HStack><ChevronRight color="#94A3B8" size={scale(20)} />
        </HStack>
      </TouchableOpacity>}
    />}
  </ScreenContainer>;
}
