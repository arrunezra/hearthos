import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { collection, doc, getDoc, getDocs, getFirestore, limit, query, where } from '@react-native-firebase/firestore';
import { getAuth } from '@react-native-firebase/auth';
import ChatScreen from './ChatScreen';
import { Text } from '@/src/components/HOSGluestackUI';
import { moderateScale, scale } from '@/src/utils/scaling';

export default function DirectChatTab({ navigation }: any) {
  const [targetUser, setTargetUser] = useState<any | null>(null);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const currentUser = getAuth().currentUser;
    if (!currentUser) {
      setMessage('Sign in to open chat.');
      setLoading(false);
      return;
    }

    let active = true;
    void (async () => {
      try {
        const db = getFirestore();
        const profileSnapshot = await getDoc(doc(db, 'users', currentUser.uid));
        const profile = profileSnapshot.data();
        if (profile?.role !== 'user') {
          if (active) setMessage('This chat tab is for user accounts.');
          return;
        }
        if (profile.isChatEnable === false) {
          if (active) setMessage('Chat is disabled for your account. Contact an administrator.');
          return;
        }

        const adminQuery = query(
          collection(db, 'users'),
          where('role', '==', 'admin'),
          where('isChatEnable', '==', true),
          limit(1),
        );
        const adminSnapshot = await getDocs(adminQuery);
        if (adminSnapshot.empty) {
          if (active) setMessage('No active administrator chat is available.');
          return;
        }
        const admin = adminSnapshot.docs[0];
        if (active) setTargetUser({ uid: admin.id, ...admin.data() });
      } catch (error) {
        console.error('[Chat tab] Could not open the user chat:', error);
        if (active) setMessage('Could not load chat. Check your sign-in and connection, then try again.');
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => { active = false; };
  }, []);

  if (targetUser) {
    return <ChatScreen route={{ params: { targetUser } }} navigation={navigation} />;
  }

  return (
    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: scale(24), backgroundColor: '#022C22' }}>
      {loading ? <ActivityIndicator color="#34D399" /> : <Text style={{ color: 'white', textAlign: 'center', fontSize: moderateScale(14) }}>{message}</Text>}
    </View>
  );
}
