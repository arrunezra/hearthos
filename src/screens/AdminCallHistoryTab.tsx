import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Linking, Pressable, View } from 'react-native';
import { collection, doc, getDoc, getFirestore, onSnapshot, orderBy, query } from '@react-native-firebase/firestore';
import { getAuth } from '@react-native-firebase/auth';
import { ChevronLeft, Phone, PhoneCall, UserRound } from 'lucide-react-native';
import { HStack, Text, VStack } from '@/src/components/HOSGluestackUI';
import ScreenContainer from '@/src/components/ScreenContainer';
import CallDialModal from '@/src/components/CallDialModal';
import { moderateScale, scale, verticalScale } from '@/src/utils/scaling';

const callTypeLabel = (type: number) => ({ 1: 'Incoming', 2: 'Outgoing', 3: 'Missed', 4: 'Voicemail', 5: 'Rejected', 6: 'Blocked' } as Record<number, string>)[type] || 'Call';

export default function AdminCallHistoryTab() {
  const uid = getAuth().currentUser?.uid;
  const db = getFirestore();
  const [users, setUsers] = useState<any[]>([]);
  const [selectedUser, setSelectedUser] = useState<any | null>(null);
  const [calls, setCalls] = useState<any[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [loadingCalls, setLoadingCalls] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [dialVisible, setDialVisible] = useState(false);

  useEffect(() => {
    if (!uid) {
      setAccessDenied(true);
      setLoadingUsers(false);
      return;
    }
    let unsubscribeUsers: (() => void) | undefined;
    let active = true;
    void (async () => {
      try {
        const adminSnapshot = await getDoc(doc(db, 'users', uid));
        if (adminSnapshot.data()?.role !== 'admin') {
          if (active) setAccessDenied(true);
          return;
        }
        unsubscribeUsers = onSnapshot(collection(db, 'users'), snapshot => {
          if (!active || !snapshot) return;
          const userList: any[] = snapshot.docs
            .map(item => ({ uid: item.id, ...item.data() } as any))
            .filter((user: any) => user.uid !== uid && user.role !== 'admin')
            .sort((a: any, b: any) => String(a.displayName || a.uid).localeCompare(String(b.displayName || b.uid)));
          setUsers(userList);
          setLoadingUsers(false);
        }, error => {
          console.error('[Admin calls] Could not load users:', error);
          if (active) {
            setUsersError(error.message);
            setLoadingUsers(false);
          }
        });
      } catch (error: any) {
        if (active) {
          setAccessDenied(true);
          setLoadingUsers(false);
        }
        Alert.alert('Admin access required', error?.message || 'Sign in as an administrator.');
      }
    })();
    return () => {
      active = false;
      unsubscribeUsers?.();
    };
  }, [db, uid]);

  useEffect(() => {
    setCalls([]);
    if (!selectedUser?.uid || selectedUser.callHistorySyncEnabled !== true) {
      setLoadingCalls(false);
      return;
    }
    setLoadingCalls(true);
    return onSnapshot(
      query(collection(db, 'users', selectedUser.uid, 'phoneCallHistory'), orderBy('date', 'desc')),
      snapshot => {
        setCalls(snapshot.docs.map(item => ({ id: item.id, ...item.data() })));
        setLoadingCalls(false);
      },
      error => {
        console.error('[Admin calls] Could not read selected user call history:', error);
        setLoadingCalls(false);
        Alert.alert('Could not load call history', error.message);
      },
    );
  }, [db, selectedUser?.callHistorySyncEnabled, selectedUser?.uid]);

  useEffect(() => {
    if (!selectedUser) return;
    const refreshedUser = users.find(user => user.uid === selectedUser.uid);
    if (refreshedUser && refreshedUser.callHistorySyncEnabled !== selectedUser.callHistorySyncEnabled) {
      setSelectedUser(refreshedUser);
    }
  }, [selectedUser, users]);

  const dial = async (number: string) => {
    if (!number) return;
    try { await Linking.openURL(`tel:${encodeURIComponent(number)}`); }
    catch { Alert.alert('Could not open phone dialer', 'Check that this device has a phone app available.'); }
  };

  const selectedName = selectedUser?.displayName || 'Selected user';

  return (
    <ScreenContainer showHeader headerTitle="Call History" headerTheme="green" role="admin" scrollable={false} showBackButton={false} showRightIcon={false} backgroundColor="#022C22">
      {!accessDenied && <HStack style={{ alignSelf: 'flex-start', backgroundColor: '#065F46', borderRadius: scale(16), paddingHorizontal: scale(12), paddingVertical: verticalScale(5), marginBottom: verticalScale(10) }}>
        <Text style={{ color: '#D1FAE5', fontSize: moderateScale(12), fontWeight: '700' }}>Admin</Text>
      </HStack>}
      {accessDenied ? <VStack style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: verticalScale(9) }}>
        <Text style={{ color: 'white', fontSize: moderateScale(17), fontWeight: '700' }}>Admin access required</Text>
        <Text style={{ color: '#A7F3D0', textAlign: 'center', fontSize: moderateScale(13) }}>Sign in with an administrator account to view users’ shared call history.</Text>
      </VStack> : selectedUser ? <VStack style={{ flex: 1, gap: verticalScale(10) }}>
        <Pressable onPress={() => setSelectedUser(null)} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: scale(4), paddingVertical: scale(4) }}>
          <ChevronLeft color="#A7F3D0" size={scale(20)} /><Text style={{ color: '#A7F3D0', fontSize: moderateScale(13), fontWeight: '600' }}>All users</Text>
        </Pressable>
        <Text style={{ color: 'white', fontSize: moderateScale(15), fontWeight: '700' }}>{selectedName} · {calls.length} calls</Text>
        {selectedUser.callHistorySyncEnabled !== true ? <VStack style={{ padding: scale(16), borderRadius: scale(13), gap: verticalScale(7) }} className="bg-white/10">
          <Text style={{ color: 'white', fontSize: moderateScale(15), fontWeight: '700' }}>Call history sharing is off</Text>
          <Text style={{ color: '#A7F3D0', fontSize: moderateScale(13) }}>This user must enable call history sharing and grant Android call-log permission on their own device. Admins cannot grant that device permission remotely.</Text>
        </VStack> : loadingCalls ? <ActivityIndicator color="#34D399" style={{ marginTop: verticalScale(18) }} /> : <FlatList
          data={calls}
          keyExtractor={item => item.id}
          contentContainerStyle={{ paddingBottom: verticalScale(88), flexGrow: 1 }}
          ListEmptyComponent={<Text style={{ padding: scale(18), textAlign: 'center', fontSize: moderateScale(13) }} className="text-emerald-100">No synced call history.</Text>}
          renderItem={({ item }) => <HStack style={{ padding: scale(13), borderRadius: scale(13), marginBottom: verticalScale(9), gap: scale(10) }} className="items-center justify-between bg-slate-50">
            <VStack style={{ flex: 1, gap: verticalScale(4) }}>
              <Text style={{ fontSize: moderateScale(15) }} className="font-bold text-slate-800">{item.name || item.number || 'Unknown number'}</Text>
              {!!item.name && <Text style={{ fontSize: moderateScale(12) }} className="text-slate-500">{item.number || 'Number unavailable'}</Text>}
              <Text style={{ fontSize: moderateScale(11) }} className="text-slate-500">{callTypeLabel(Number(item.type))} · {Math.floor(Number(item.durationSeconds || 0) / 60)}m {Number(item.durationSeconds || 0) % 60}s · {new Date(Number(item.date)).toLocaleString()}</Text>
            </VStack>
            <Pressable onPress={() => void dial(String(item.number || ''))} disabled={!item.number} accessibilityRole="button" accessibilityLabel={`Call ${item.name || item.number || 'number'}`} hitSlop={8} style={{ padding: scale(10), borderRadius: scale(22), backgroundColor: item.number ? '#D1FAE5' : '#E2E8F0' }}>
              <Phone color={item.number ? '#047857' : '#94A3B8'} size={scale(19)} />
            </Pressable>
          </HStack>}
        />}
      </VStack> : <VStack style={{ flex: 1, gap: verticalScale(10) }}>
        <Text style={{ color: '#A7F3D0', fontSize: moderateScale(12) }}>Choose a user to view call history they have opted to share.</Text>
        {loadingUsers ? <ActivityIndicator color="#34D399" style={{ marginTop: verticalScale(18) }} /> : usersError ? <VStack style={{ padding: scale(16), borderRadius: scale(13), gap: verticalScale(7) }} className="bg-white/10">
          <Text style={{ color: 'white', fontSize: moderateScale(15), fontWeight: '700' }}>Could not load the user list</Text>
          <Text style={{ color: '#A7F3D0', fontSize: moderateScale(13) }}>Firestore denied this request. Deploy the project’s current firestore.rules to Firebase, then reopen this tab.</Text>
        </VStack> : <FlatList
          data={users}
          keyExtractor={item => item.uid}
          contentContainerStyle={{ paddingBottom: verticalScale(88), flexGrow: 1 }}
          ListEmptyComponent={<Text style={{ padding: scale(18), textAlign: 'center' }} className="text-emerald-100">No user accounts found.</Text>}
          renderItem={({ item }) => <Pressable onPress={() => setSelectedUser(item)} accessibilityRole="button" accessibilityLabel={`View ${item.displayName || 'user'} call history`} style={{ padding: scale(13), borderRadius: scale(13), marginBottom: verticalScale(9) }} className="bg-slate-50">
            <HStack style={{ gap: scale(10) }} className="items-center justify-between">
              <HStack style={{ flex: 1, gap: scale(10) }} className="items-center">
                <View style={{ width: scale(38), height: scale(38), borderRadius: scale(19), backgroundColor: '#D1FAE5', alignItems: 'center', justifyContent: 'center' }}><UserRound color="#047857" size={scale(19)} /></View>
                <VStack style={{ flex: 1, gap: verticalScale(2) }}>
                  <Text style={{ fontSize: moderateScale(14) }} className="font-bold text-slate-800">{item.displayName || item.uid}</Text>
                  <Text style={{ fontSize: moderateScale(11), color: item.callHistorySyncEnabled === true ? '#047857' : '#B45309' }}>{item.callHistorySyncEnabled === true ? 'Sharing enabled' : 'Permission / sharing not enabled'}</Text>
                </VStack>
              </HStack>
              {item.callHistorySyncEnabled === true && <Phone color="#047857" size={scale(19)} />}
            </HStack>
          </Pressable>}
        />}
      </VStack>}
      {!accessDenied && <Pressable onPress={() => setDialVisible(true)} accessibilityRole="button" accessibilityLabel="Start a phone call" style={{ position: 'absolute', right: scale(20), bottom: verticalScale(22), width: scale(58), height: scale(58), borderRadius: scale(29), backgroundColor: '#10B981', alignItems: 'center', justifyContent: 'center', elevation: 8 }}>
        <PhoneCall color="white" size={scale(25)} />
      </Pressable>}
      <CallDialModal visible={dialVisible} onClose={() => setDialVisible(false)} />
    </ScreenContainer>
  );
}
