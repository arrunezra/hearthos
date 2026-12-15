import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, TextInput, View } from 'react-native';
import { addDoc, collection, doc, getDoc, getDocs, getFirestore, onSnapshot, serverTimestamp } from '@react-native-firebase/firestore';
import { getAuth } from '@react-native-firebase/auth';
import { Check, Send, Users } from 'lucide-react-native';
import { HStack, Text, VStack } from '@/src/components/HOSGluestackUI';
import ScreenContainer from '@/src/components/ScreenContainer';
import { moderateScale, scale, verticalScale } from '@/src/utils/scaling';

type PushUser = { uid: string; displayName?: string; email?: string; isMessageNotification?: boolean; role?: string };

export default function AdminCustomPushScreen() {
  const db = getFirestore();
  const [users, setUsers] = useState<PushUser[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [statusText, setStatusText] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const adminId = getAuth().currentUser?.uid;
        if (!adminId) throw new Error('Sign in as an administrator first.');
        const profile = await getDoc(doc(db, 'users', adminId));
        if (profile.data()?.role !== 'admin') throw new Error('Admin access is required.');
        const snapshot = await getDocs(collection(db, 'users'));
        if (!active) return;
        setUsers(snapshot.docs
          .map(item => ({ uid: item.id, ...item.data() } as PushUser))
          .filter(user => user.role !== 'admin' && user.isMessageNotification === true)
          .sort((a, b) => (a.displayName || a.email || '').localeCompare(b.displayName || b.email || '')));
      } catch (error: any) {
        Alert.alert('Could not load users', error?.message || 'Admin access is required.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [db]);

  useEffect(() => {
    if (!requestId) return;
    let finished = false;
    const unsubscribe = onSnapshot(doc(db, 'adminPushRequests', requestId), snapshot => {
      const result = snapshot.data();
      if (!result?.status) return;
      if (result.status === 'sending') {
        setStatusText('Sending notifications…');
        return;
      }
      if (['complete', 'partial', 'failed'].includes(result.status)) {
        finished = true;
        setSending(false);
        const message = result.status === 'failed'
          ? result.error || 'The request failed.'
          : `Sent to ${result.sentUsers || 0} users (${result.sentDevices || 0} devices). Skipped: ${result.skippedOptOut || 0}. Failed: ${result.failedUsers || 0}.`;
        setStatusText(message);
        Alert.alert(result.status === 'complete' ? 'Notification sent' : 'Send result', message);
      }
    }, error => {
      finished = true;
      setSending(false);
      setStatusText('Could not check send status.');
      console.error('[Custom push] Status listener failed:', error);
    });
    const timeout = setTimeout(() => {
      if (finished) return;
      setSending(false);
      setStatusText('Still processing. Check Notifications History shortly.');
      unsubscribe();
    }, 180_000);
    return () => { clearTimeout(timeout); unsubscribe(); };
  }, [db, requestId]);

  const visibleUsers = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return users;
    return users.filter(user => `${user.displayName || ''} ${user.email || ''}`.toLowerCase().includes(term));
  }, [search, users]);

  const toggleUser = (uid: string) => {
    setSelectedIds(current => {
      if (current.includes(uid)) return current.filter(id => id !== uid);
      if (current.length >= 200) {
        Alert.alert('Selection limit', 'Select up to 200 users per custom push.');
        return current;
      }
      return [...current, uid];
    });
  };

  const toggleAllVisible = () => {
    const visibleIds = visibleUsers.map(user => user.uid);
    const allVisibleSelected = visibleIds.length > 0 && visibleIds.every(id => selectedIds.includes(id));
    if (allVisibleSelected) {
      setSelectedIds(current => current.filter(id => !visibleIds.includes(id)));
      return;
    }
    const merged = new Set([...selectedIds, ...visibleIds]);
    if (merged.size > 200) Alert.alert('Selection limit', 'Only the first 200 users can be selected.');
    setSelectedIds([...merged].slice(0, 200));
  };

  const sendPush = async () => {
    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    if (!cleanTitle || !cleanBody) {
      Alert.alert('Add notification text', 'Enter both a title and a message.');
      return;
    }
    if (cleanTitle.length > 100 || cleanBody.length > 500) {
      Alert.alert('Text is too long', 'Title can be up to 100 characters and message up to 500.');
      return;
    }
    if (selectedIds.length === 0) {
      Alert.alert('Select recipients', 'Choose at least one user with Chat message alerts enabled.');
      return;
    }
    const adminId = getAuth().currentUser?.uid;
    if (!adminId) {
      Alert.alert('Sign in required', 'Sign in as an administrator first.');
      return;
    }

    setSending(true);
    setStatusText('Queueing notification…');
    try {
      const request = await addDoc(collection(db, 'adminPushRequests'), {
        createdBy: adminId,
        title: cleanTitle,
        body: cleanBody,
        selectedUserIds: selectedIds,
        createdAt: serverTimestamp(),
      });
      setRequestId(request.id);
    } catch (error: any) {
      setSending(false);
      const message = error?.code === 'permission-denied'
        ? 'Only an admin can send custom notifications.'
        : error?.message || 'Could not queue this notification.';
      Alert.alert('Could not send notification', message);
      setStatusText('');
    }
  };

  return <ScreenContainer showHeader headerTitle="Custom Notification" headerTheme="green" role="admin" scrollable={false}>
    <VStack style={{ flex: 1, gap: verticalScale(9) }}>
      <Text style={{ fontSize: moderateScale(12) }} className="text-slate-500">
        Recipients must have Chat message alerts enabled. Select up to 200 users.
      </Text>
      <TextInput
        value={title}
        onChangeText={setTitle}
        maxLength={100}
        placeholder="Notification title"
        placeholderTextColor="#94A3B8"
        style={{ backgroundColor: '#F8FAFC', borderRadius: scale(10), paddingHorizontal: scale(12), paddingVertical: verticalScale(10), color: '#0F172A', fontSize: moderateScale(15) }}
      />
      <TextInput
        value={body}
        onChangeText={setBody}
        maxLength={500}
        multiline
        textAlignVertical="top"
        placeholder="Notification message"
        placeholderTextColor="#94A3B8"
        style={{ minHeight: verticalScale(76), maxHeight: verticalScale(110), backgroundColor: '#F8FAFC', borderRadius: scale(10), paddingHorizontal: scale(12), paddingVertical: verticalScale(10), color: '#0F172A', fontSize: moderateScale(14) }}
      />
      <HStack className="items-center justify-between">
        <HStack style={{ gap: scale(6) }} className="items-center">
          <Users size={scale(17)} color="#64748B" />
          <Text style={{ fontSize: moderateScale(13) }} className="font-bold text-slate-700">Recipients ({selectedIds.length})</Text>
        </HStack>
        <Pressable onPress={toggleAllVisible} hitSlop={8}>
          <Text style={{ fontSize: moderateScale(12) }} className="font-bold text-emerald-700">
            {visibleUsers.length > 0 && visibleUsers.every(user => selectedIds.includes(user.uid)) ? 'Clear visible' : 'Select visible'}
          </Text>
        </Pressable>
      </HStack>
      <TextInput
        value={search}
        onChangeText={setSearch}
        placeholder="Search opted-in users"
        placeholderTextColor="#94A3B8"
        style={{ backgroundColor: '#F8FAFC', borderRadius: scale(10), paddingHorizontal: scale(12), paddingVertical: verticalScale(8), color: '#0F172A', fontSize: moderateScale(13) }}
      />
      <View style={{ flex: 1, minHeight: verticalScale(90) }}>
        {loading ? <ActivityIndicator color="#E65100" /> : <FlatList
          data={visibleUsers}
          keyExtractor={item => item.uid}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={{ padding: scale(14) }} className="text-slate-500">No users with Chat message alerts enabled.</Text>}
          renderItem={({ item }) => {
            const selected = selectedIds.includes(item.uid);
            return <Pressable onPress={() => toggleUser(item.uid)} style={{ padding: scale(12), borderRadius: scale(10), marginBottom: verticalScale(7) }} className={selected ? 'bg-emerald-100 border border-emerald-600' : 'bg-slate-50 border border-slate-200'}>
              <HStack className="items-center justify-between">
                <VStack style={{ flex: 1 }}>
                  <Text style={{ fontSize: moderateScale(14) }} className="font-bold text-slate-800">{item.displayName || item.email || item.uid}</Text>
                  {!!item.email && <Text style={{ fontSize: moderateScale(11) }} className="text-slate-500">{item.email}</Text>}
                </VStack>
                {selected && <Check color="#047857" size={scale(20)} />}
              </HStack>
            </Pressable>;
          }}
        />}
      </View>
      <Pressable onPress={sendPush} disabled={sending} style={{ padding: scale(13), borderRadius: scale(11), opacity: sending ? 0.6 : 1 }} className="bg-emerald-700">
        <HStack className="items-center justify-center" style={{ gap: scale(8) }}>
          {sending ? <ActivityIndicator color="white" /> : <Send size={scale(17)} color="white" />}
          <Text style={{ fontSize: moderateScale(15) }} className="font-bold text-white">{sending ? 'Sending…' : 'Send notification'}</Text>
        </HStack>
      </Pressable>
      {!!statusText && <Text style={{ fontSize: moderateScale(11) }} className="text-slate-500">{statusText}</Text>}
    </VStack>
  </ScreenContainer>;
}
