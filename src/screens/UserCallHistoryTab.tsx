import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, AppState, FlatList, Linking, PermissionsAndroid, Platform, Pressable, Switch, View } from 'react-native';
import { collection, doc, getFirestore, onSnapshot, orderBy, query, updateDoc } from '@react-native-firebase/firestore';
import { getAuth } from '@react-native-firebase/auth';
import { Phone, PhoneCall } from 'lucide-react-native';
import { HStack, Text, VStack } from '@/src/components/HOSGluestackUI';
import ScreenContainer from '@/src/components/ScreenContainer';
import CallDialModal from '@/src/components/CallDialModal';
import { syncPhoneCallHistory } from '@/src/services/PhoneCallHistoryService';
import { moderateScale, scale, verticalScale } from '@/src/utils/scaling';

const callTypeLabel = (type: number) => ({ 1: 'Incoming', 2: 'Outgoing', 3: 'Missed', 4: 'Voicemail', 5: 'Rejected', 6: 'Blocked' } as Record<number, string>)[type] || 'Call';

export default function UserCallHistoryTab() {
  const uid = getAuth().currentUser?.uid;
  const db = getFirestore();
  const [calls, setCalls] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [permissionGranted, setPermissionGranted] = useState(false);
  const [sharingEnabled, setSharingEnabled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dialVisible, setDialVisible] = useState(false);

  const refreshPermission = useCallback(async () => {
    if (Platform.OS !== 'android') return setPermissionGranted(false);
    const granted = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_CALL_LOG);
    setPermissionGranted(granted);
  }, []);

  useEffect(() => {
    if (!uid) {
      setLoading(false);
      return;
    }
    const profileUnsubscribe = onSnapshot(doc(db, 'users', uid), snapshot => {
      setSharingEnabled(snapshot.data()?.callHistorySyncEnabled === true);
    });
    const historyUnsubscribe = onSnapshot(
      query(collection(db, 'users', uid, 'phoneCallHistory'), orderBy('date', 'desc')),
      snapshot => {
        setCalls(snapshot.docs.map(item => ({ id: item.id, ...item.data() })));
        setLoading(false);
      },
      error => {
        console.error('[Calls] Could not load personal call history:', error);
        setLoading(false);
      },
    );
    void refreshPermission();
    return () => {
      profileUnsubscribe();
      historyUnsubscribe();
    };
  }, [db, refreshPermission, uid]);

  useEffect(() => {
    if (!uid || Platform.OS !== 'android') return;
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        void refreshPermission();
        if (sharingEnabled) void syncPhoneCallHistory(uid);
      }
    });
    return () => subscription.remove();
  }, [refreshPermission, sharingEnabled, uid]);

  const setHistorySharing = async (enabled: boolean) => {
    if (!uid || Platform.OS !== 'android') {
      Alert.alert('Android only', 'Call history access is available on Android.');
      return;
    }
    setSaving(true);
    try {
      if (enabled) {
        const confirmed = await new Promise<boolean>(resolve => Alert.alert(
          'Share call history with admins?',
          'HearthOS will sync your call history to your account. Admins can view it while sharing is enabled. You can turn this off any time.',
          [
            { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
            { text: 'Continue', onPress: () => resolve(true) },
          ],
          { cancelable: false, onDismiss: () => resolve(false) },
        ));
        if (!confirmed) return;

        let granted = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_CALL_LOG);
        if (!granted) {
          granted = (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_CALL_LOG, {
            title: 'Allow call history access',
            message: 'HearthOS needs access to sync the call history you chose to share with admins.',
            buttonPositive: 'Allow',
            buttonNegative: 'Not now',
          })) === PermissionsAndroid.RESULTS.GRANTED;
        }
        setPermissionGranted(granted);
        if (!granted) {
          Alert.alert('Permission needed', 'Allow call history access in Android settings to enable sharing.');
          return;
        }
        await updateDoc(doc(db, 'users', uid), { callHistorySyncEnabled: true });
        setSharingEnabled(true);
        await syncPhoneCallHistory(uid);
      } else {
        await updateDoc(doc(db, 'users', uid), { callHistorySyncEnabled: false });
        setSharingEnabled(false);
      }
    } catch (error: any) {
      Alert.alert('Could not update call history sharing', error?.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const dial = async (number: string) => {
    if (!number) return;
    try { await Linking.openURL(`tel:${encodeURIComponent(number)}`); }
    catch { Alert.alert('Could not open phone dialer', 'Check that this device has a phone app available.'); }
  };

  return (
    <ScreenContainer showHeader headerTitle="Call History" headerTheme="green" role="user" scrollable={false} showBackButton={false} showRightIcon={false} backgroundColor="#022C22">
      <VStack style={{ flex: 1, gap: verticalScale(10) }}>
        <HStack style={{ padding: scale(12), borderRadius: scale(14), gap: scale(10) }} className="items-center justify-between bg-white/10">
          <VStack style={{ flex: 1, gap: verticalScale(3) }}>
            <Text style={{ fontSize: moderateScale(14) }} className="font-bold text-white">Share call history</Text>
            <Text style={{ fontSize: moderateScale(11) }} className="text-emerald-100">{permissionGranted ? (sharingEnabled ? 'Admins can view synced history.' : 'Permission is allowed; sharing is off.') : 'Android call log permission is required.'}</Text>
          </VStack>
          <Switch value={sharingEnabled} disabled={saving || Platform.OS !== 'android'} onValueChange={value => void setHistorySharing(value)} trackColor={{ false: '#64748B', true: '#10B981' }} thumbColor="white" accessibilityLabel="Share call history with admins" />
        </HStack>
        {!permissionGranted && <Pressable onPress={() => void setHistorySharing(true)} style={{ padding: scale(13), borderRadius: scale(12), backgroundColor: '#B45309' }}>
          <Text style={{ textAlign: 'center', color: 'white', fontWeight: '700', fontSize: moderateScale(13) }}>Allow call history access and share</Text>
        </Pressable>}
        {loading ? <ActivityIndicator color="#34D399" style={{ marginTop: verticalScale(18) }} /> : <FlatList
          data={calls}
          keyExtractor={item => item.id}
          contentContainerStyle={{ paddingBottom: verticalScale(86), flexGrow: 1 }}
          ListEmptyComponent={<Text style={{ padding: scale(18), textAlign: 'center', fontSize: moderateScale(13) }} className="text-emerald-100">{permissionGranted ? 'No synced call history yet.' : 'Allow call history access to sync and view your recent calls.'}</Text>}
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
      </VStack>
      <Pressable onPress={() => setDialVisible(true)} accessibilityRole="button" accessibilityLabel="Start a phone call" style={{ position: 'absolute', right: scale(20), bottom: verticalScale(22), width: scale(58), height: scale(58), borderRadius: scale(29), backgroundColor: '#10B981', alignItems: 'center', justifyContent: 'center', elevation: 8 }}>
        <PhoneCall color="white" size={scale(25)} />
      </Pressable>
      <CallDialModal visible={dialVisible} onClose={() => setDialVisible(false)} />
    </ScreenContainer>
  );
}
