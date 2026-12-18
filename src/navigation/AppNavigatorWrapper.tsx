import React, { useEffect, useRef } from 'react';
import { useNavigation } from '@react-navigation/native';
import { getFirestore, collection, query, where, onSnapshot } from '@react-native-firebase/firestore';
import { getInitialNotification, getMessaging, onNotificationOpenedApp } from '@react-native-firebase/messaging';

export default function AppNavigatorWrapper({ children, currentUser }: any) {
    const navigation = useNavigation<any>();
    // 🧠 Keep track of the current room to prevent multiple navigation triggers
    const currentActiveRoom = useRef<string | null>(null);
    const notificationCallRoomId = useRef<string | null>(null);

    useEffect(() => {
        if (!currentUser?.uid) return;
        const messaging = getMessaging();

        const markNotificationCall = (message: any) => {
            if (message?.data?.type !== 'incoming-call' || typeof message.data.roomId !== 'string') return;
            notificationCallRoomId.current = message.data.roomId;
            const state = navigation.getState?.();
            const currentRoute = state?.routes?.[state.index];
            if (currentRoute?.name === 'CallScreen' && currentRoute.params?.roomId === message.data.roomId) {
                navigation.setParams({ requireDoubleTap: true });
            }
        };

        void getInitialNotification(messaging).then(markNotificationCall).catch(error => {
            console.warn('[Call notification] Could not read launch notification:', error);
        });
        const unsubscribeOpened = onNotificationOpenedApp(messaging, markNotificationCall);
        return unsubscribeOpened;
    }, [currentUser?.uid, navigation]);

    useEffect(() => {
        if (!currentUser?.uid) return;

        const db = getFirestore();

        // 🚀 THE FIX: Remove the strict 'status == ringing' query constraint from the global watcher.
        // Instead, listen to ALL active calls where this user is the receiver.
        const callQuery = query(
            collection(db, 'calls'),
            where('receiverId', '==', currentUser.uid)
        );

        const unsubscribe = onSnapshot(callQuery, (snapshot) => {
            if (!snapshot || snapshot.empty) {
                currentActiveRoom.current = null;
                return;
            }

            const ringingCalls = snapshot.docs
                .map(callDoc => ({ id: callDoc.id, data: callDoc.data() }))
                .filter(call => call.data.status === 'ringing' && call.data.callerId && call.data.receiverId)
                .sort((a, b) => (b.data.createdAt?.toMillis?.() ?? 0) - (a.data.createdAt?.toMillis?.() ?? 0));
            const activeCall = ringingCalls[0];
            if (!activeCall) {
                currentActiveRoom.current = null;
                return;
            }

            const callData = activeCall.data;
            const currentRoomId = activeCall.id;
            const createdAt = callData.createdAt?.toMillis?.();
            // Do not resurrect abandoned call records after the caller's app has gone away.
            if (createdAt && Date.now() - createdAt > 90_000) {
                currentActiveRoom.current = null;
                return;
            }

            // 🎯 Handle the incoming ring state transitions safely
            const navigationState = navigation.getState?.();
            const currentRoute = navigationState?.routes?.[navigationState.index];
            if (currentActiveRoom.current !== currentRoomId && currentRoute?.name !== 'CallScreen') {
                currentActiveRoom.current = currentRoomId;

                navigation.navigate('CallScreen', {
                    roomId: currentRoomId,
                    isVideoCall: callData.isVideoCall,
                    isIncoming: true,
                    requireDoubleTap: notificationCallRoomId.current === currentRoomId,
                    callerId: callData.callerId,
                    receiverId: callData.receiverId,
                    callerName: callData.callerName || 'Unknown caller',
                });
            }

            // 🎯 If it updates to connected, User B is already on the CallScreen, 
            // so we don't need to navigate again. The screen itself handles the connection!
        }, (error) => {
            console.error("[Global Call Watcher] Stream connection error:", error);
        });

        return () => unsubscribe();
    }, [currentUser, navigation]);

    return <>{children}</>;
}
