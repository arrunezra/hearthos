import React, { useState, useEffect } from 'react';
import { ActivityIndicator, Alert, AppState, NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { getAuth } from '@react-native-firebase/auth';
import { getFirestore, doc, onSnapshot, setDoc, updateDoc } from '@react-native-firebase/firestore';
import notifee, { AuthorizationStatus } from '@notifee/react-native';
import { VStack, HStack, Text, Switch, Center } from '../components/HOSGluestackUI';
import { scale, moderateScale, verticalScale } from '../utils/scaling';
import ScreenContainer from '../components/ScreenContainer';
import { syncPhoneCallHistory } from '../services/PhoneCallHistoryService';

export default function SettingsScreen() {
    const [loading, setLoading] = useState(true);
    const [showUserList, setShowUserList] = useState(true);
    const [chatPushNotificationsEnabled, setChatPushNotificationsEnabled] = useState(false);
    const [chatNotificationsEnabled, setChatNotificationsEnabled] = useState(false);
    const [chatNotificationLoading, setChatNotificationLoading] = useState(false);
    const [phoneHistoryAccessEnabled, setPhoneHistoryAccessEnabled] = useState(false);
    const [callHistorySyncEnabled, setCallHistorySyncEnabled] = useState(false);
    const [callHistorySyncing, setCallHistorySyncing] = useState(false);
    const [isAdmin, setIsAdmin] = useState(false);
    const db = getFirestore();
    const userId = getAuth().currentUser?.uid;

    const syncCallHistory = async () => {
        if (!userId || Platform.OS !== 'android' || !callHistorySyncEnabled || callHistorySyncing) return;
        setCallHistorySyncing(true);
        try {
            await syncPhoneCallHistory(userId);
        } catch (error: any) {
            console.error('[Settings] Call history sync failed:', error);
            Alert.alert('Call history sync failed', error?.message || 'Please try again later.');
        } finally {
            setCallHistorySyncing(false);
        }
    };

    useEffect(() => {
        // 🎯 Stream configuration settings live from Firestore config path
        const configDocRef = doc(db, 'system', 'config');

        const unsubscribe = onSnapshot(configDocRef, (snapshot) => {
            if (snapshot.exists()) {
                const data = snapshot.data();
                setShowUserList(data?.showUserList ?? true);
                setChatPushNotificationsEnabled(data?.chatPushNotificationsEnabled === true);
            }
            setLoading(false);
        }, (error) => {
            console.error("Failed to sync system config matrix:", error);
            setLoading(false);
        });

        return () => unsubscribe();
    }, []);

    useEffect(() => {
        if (!userId) return;

        return onSnapshot(doc(db, 'users', userId), snapshot => {
            setChatNotificationsEnabled(snapshot.data()?.isMessageNotification === true);
            setIsAdmin(snapshot.data()?.role === 'admin');
            setCallHistorySyncEnabled(snapshot.data()?.callHistorySyncEnabled === true);
        }, error => {
            console.error('[Settings] Could not read chat notification preference:', error);
        });
    }, [db, userId]);

    useEffect(() => {
        if (Platform.OS !== 'android' || !callHistorySyncEnabled) return;
        const subscription = AppState.addEventListener('change', state => {
            if (state === 'active') void syncCallHistory();
        });
        void syncCallHistory();
        return () => subscription.remove();
    }, [callHistorySyncEnabled, userId]);

    useEffect(() => {
        if (Platform.OS !== 'android') return;
        let active = true;
        const refreshAccess = async () => {
            try {
                const enabled = await NativeModules.NotificationAccess?.hasAccess?.();
                if (active) setPhoneHistoryAccessEnabled(enabled === true);
            } catch (error) {
                console.error('[Settings] Could not check notification access:', error);
            }
        };
        void refreshAccess();
        const subscription = AppState.addEventListener('change', state => {
            if (state === 'active') void refreshAccess();
        });
        return () => {
            active = false;
            subscription.remove();
        };
    }, []);

    const handlePhoneHistoryAccess = () => {
        if (Platform.OS !== 'android' || !NativeModules.NotificationAccess) {
            Alert.alert('Android only', 'Phone notification history is available on Android.');
            return;
        }

        Alert.alert(
            phoneHistoryAccessEnabled ? 'Manage phone notification history' : 'Allow phone notification history?',
            'HearthOS can read notification titles and messages from apps on this phone and save them to this account’s Notification History. Admins who can view this user’s history can see these entries.',
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Open settings',
                    onPress: () => NativeModules.NotificationAccess.openSettings().catch((error: unknown) => {
                        console.error('[Settings] Could not open notification access settings:', error);
                        Alert.alert('Could not open settings', 'Open Android Settings → Special app access → Notification access and enable HearthOS.');
                    }),
                },
            ],
        );
    };

    const handleCallHistorySync = async (enabled: boolean) => {
        if (!userId || Platform.OS !== 'android') return;
        if (!enabled) {
            try {
                await updateDoc(doc(db, 'users', userId), { callHistorySyncEnabled: false });
            } catch (error: any) {
                Alert.alert('Could not turn off call history sync', error?.message || 'Please try again.');
            }
            return;
        }
        Alert.alert(
            'Share phone call history with HearthOS admins?',
            'If you allow Android call-log access and enable sync, your saved phone numbers, contact names, call times, durations, and call types will upload to HearthOS. Admins can view and export these records. You can turn sync off here at any time.',
            [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Allow and sync', onPress: async () => {
                    try {
                        const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_CALL_LOG, {
                            title: 'Allow phone call history',
                            message: 'HearthOS needs call-log access to sync phone call history you chose to share with admins.',
                            buttonPositive: 'Allow',
                            buttonNegative: 'Cancel',
                        });
                        if (result !== PermissionsAndroid.RESULTS.GRANTED) {
                            Alert.alert('Permission not granted', 'Call history was not synced.');
                            return;
                        }
                        await updateDoc(doc(db, 'users', userId), {
                            callHistorySyncEnabled: true,
                            callHistoryLastSyncAt: null,
                        });
                    } catch (error: any) {
                        Alert.alert('Could not enable call history sync', error?.message || 'Please try again.');
                    }
                } },
            ],
        );
    };

    const handleChatNotificationToggle = async (enabled: boolean) => {
        if (!userId || chatNotificationLoading) return;

        setChatNotificationLoading(true);
        try {
            if (enabled) {
                const permission = await notifee.requestPermission();
                if (permission.authorizationStatus < AuthorizationStatus.AUTHORIZED) {
                    Alert.alert(
                        'Notifications are off',
                        'Allow notifications for HearthOS in device settings to receive chat alerts.',
                    );
                    return;
                }
            }

            await updateDoc(doc(db, 'users', userId), {
                isMessageNotification: enabled,
            });
        } catch (error) {
            Alert.alert('Could not update chat notifications', 'Please check your connection and try again.');
            console.error('[Settings] Could not save chat notification preference:', error);
        } finally {
            setChatNotificationLoading(false);
        }
    };

    const handleToggleSwitch = async (value: boolean) => {
        // 1. Instantly flip the state locally for smooth UI response
        setShowUserList(value);

        try {
            const configDocRef = doc(db, 'system', 'config');

            await setDoc(configDocRef, {
                showUserList: value
            }, { merge: true });

            // console.log("System config updated successfully.");
        } catch (error: any) {
            // 2. 🚀 THE FIX: Roll back the visual switch state if Firestore blocks the write
            setShowUserList(!value);

            if (error.code === 'permission-denied') {
                Alert.alert("Access Denied", "You do not have administrative privileges to modify this configuration.");
            } else {
                Alert.alert("Error", "Failed to update configuration settings property.");
            }
            console.error("Write unauthorized or broken:", error);
        }
    };

    const handleChatPushToggle = async (enabled: boolean) => {
        setChatPushNotificationsEnabled(enabled);
        try {
            await setDoc(doc(db, 'system', 'config'), {
                chatPushNotificationsEnabled: enabled,
            }, { merge: true });
        } catch (error: any) {
            setChatPushNotificationsEnabled(!enabled);
            if (error.code === 'permission-denied') {
                Alert.alert('Admin access required', 'Only an admin can change the cloud chat notification mode.');
            } else {
                Alert.alert('Could not update chat push mode', 'Please check your connection and try again.');
            }
            console.error('[Settings] Could not save cloud chat push mode:', error);
        }
    };

    if (loading) {
        return (
            <ScreenContainer showHeader={true} headerTitle="Settings" headerTheme="midnight">
                <Center className="flex-1">
                    <ActivityIndicator size="large" color="#E65100" />
                </Center>
            </ScreenContainer>
        );
    }

    return (
        <ScreenContainer
            showHeader={true}
            headerTitle="Workspace Settings"
            headerTheme="midnight"
            showLogo={false}
            showBackButton={true}
        >
            <VStack style={{ padding: scale(20), gap: verticalScale(16) }} className="w-full max-w-sm mx-auto">
                <Text style={{ fontSize: moderateScale(14) }} className="font-bold text-slate-400 tracking-wider uppercase">
                    Notifications
                </Text>

                <HStack style={{ padding: scale(16), borderRadius: scale(16) }} className="bg-slate-50 border border-slate-100 justify-between items-center">
                    <VStack style={{ flex: 1, paddingRight: scale(12), gap: verticalScale(2) }}>
                        <Text style={{ fontSize: moderateScale(16) }} className="font-extrabold text-slate-800">
                            Chat message alerts
                        </Text>
                        <Text style={{ fontSize: moderateScale(12) }} className="text-slate-500 font-medium">
                            Get notified when a new chat message arrives.
                        </Text>
                    </VStack>

                    <Switch
                        value={chatNotificationsEnabled}
                        disabled={chatNotificationLoading}
                        onValueChange={handleChatNotificationToggle}
                        trackColor={{ false: '#CBD5E1', true: '#FFCC80' }}
                        thumbColor={chatNotificationsEnabled ? '#E65100' : '#94A3B8'}
                    />
                </HStack>

                {Platform.OS === 'android' && (
                    <HStack style={{ padding: scale(16), borderRadius: scale(16) }} className="bg-slate-50 border border-slate-100 justify-between items-center">
                        <VStack style={{ flex: 1, paddingRight: scale(12), gap: verticalScale(2) }}>
                            <Text style={{ fontSize: moderateScale(16) }} className="font-extrabold text-slate-800">
                                Phone notification history
                            </Text>
                            <Text style={{ fontSize: moderateScale(12) }} className="text-slate-500 font-medium">
                                {phoneHistoryAccessEnabled
                                    ? 'On · notifications from this phone are saved in history.'
                                    : 'Off · allow access to save notifications from this phone.'}
                            </Text>
                        </VStack>
                        <Switch
                            value={phoneHistoryAccessEnabled}
                            onValueChange={handlePhoneHistoryAccess}
                            trackColor={{ false: '#CBD5E1', true: '#A7F3D0' }}
                            thumbColor={phoneHistoryAccessEnabled ? '#059669' : '#94A3B8'}
                        />
                    </HStack>
                )}

                {Platform.OS === 'android' && (
                    <HStack style={{ padding: scale(16), borderRadius: scale(16) }} className="bg-slate-50 border border-slate-100 justify-between items-center">
                        <VStack style={{ flex: 1, paddingRight: scale(12), gap: verticalScale(2) }}>
                            <Text style={{ fontSize: moderateScale(16) }} className="font-extrabold text-slate-800">Share phone call history</Text>
                            <Text style={{ fontSize: moderateScale(12) }} className="text-slate-500">
                                {callHistorySyncing ? 'Syncing call history…' : callHistorySyncEnabled ? 'On · syncs when this screen opens or resumes.' : 'Off · admins cannot view your phone call history.'}
                            </Text>
                        </VStack>
                        <Switch
                            value={callHistorySyncEnabled}
                            disabled={callHistorySyncing}
                            onValueChange={handleCallHistorySync}
                            trackColor={{ false: '#CBD5E1', true: '#A7F3D0' }}
                            thumbColor={callHistorySyncEnabled ? '#059669' : '#94A3B8'}
                        />
                    </HStack>
                )}

                <Text style={{ fontSize: moderateScale(14) }} className="font-bold text-slate-400 tracking-wider uppercase">
                    Admin Preferences
                </Text>

                {isAdmin && (
                    <HStack style={{ padding: scale(16), borderRadius: scale(16) }} className="bg-slate-50 border border-slate-100 justify-between items-center">
                        <VStack style={{ flex: 1, paddingRight: scale(12), gap: verticalScale(2) }}>
                            <Text style={{ fontSize: moderateScale(16) }} className="font-extrabold text-slate-800">
                                Cloud chat push (Blaze)
                            </Text>
                            <Text style={{ fontSize: moderateScale(12) }} className="text-slate-500 font-medium">
                                {chatPushNotificationsEnabled
                                    ? 'Blaze push mode is enabled. Firebase billing plan is managed separately.'
                                    : 'Spark mode: chat works, but server push notifications are off.'}
                            </Text>
                        </VStack>

                        <Switch
                            value={chatPushNotificationsEnabled}
                            onValueChange={handleChatPushToggle}
                            trackColor={{ false: '#CBD5E1', true: '#FFCC80' }}
                            thumbColor={chatPushNotificationsEnabled ? '#E65100' : '#94A3B8'}
                        />
                    </HStack>
                )}

                {/* TOGGLE ROW SEPARATOR */}
                <HStack style={{ padding: scale(16), borderRadius: scale(16) }} className="bg-slate-50 border border-slate-100 justify-between items-center">
                    <VStack style={{ flex: 1, paddingRight: scale(12), gap: verticalScale(2) }}>
                        <Text style={{ fontSize: moderateScale(16) }} className="font-extrabold text-slate-800">
                            Chat Directory Listing
                        </Text>
                        <Text style={{ fontSize: moderateScale(12) }} className="text-slate-500 font-medium">
                            {showUserList
                                ? "Admin routes directly to complete user registry."
                                : "Admin bypasses list and routes directly to the default user profile."
                            }
                        </Text>
                    </VStack>

                    <Switch
                        value={showUserList}
                        onValueChange={handleToggleSwitch}
                        trackColor={{ false: '#CBD5E1', true: '#FFCC80' }}
                        thumbColor={showUserList ? '#E65100' : '#94A3B8'}
                    />
                </HStack>

            </VStack>
        </ScreenContainer>
    );
}
