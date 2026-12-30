// src/navigation/AppNavigator.tsx
import React, { useEffect, useState } from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Calculator, BookCheck, Bell, Droplets, MessageCircle, PhoneCall, Wallet } from 'lucide-react-native';
import { getAuth, getIdToken } from '@react-native-firebase/auth';
import { doc, getFirestore, onSnapshot } from '@react-native-firebase/firestore';
import CalculatorScreen from '../screens/CalculatorScreen';
import NotesSummaryScreen from '../screens/notes/NotesSummaryScreen';
import WaterTrackerScreen from '../screens/WaterTrackerScreen';
import ReminderScreen from '../screens/ReminderScreen';
import AdminCallHistoryTab from '../screens/AdminCallHistoryTab';
import DirectChatTab from '../screens/DirectChatTab';
import UserListScreen from '../screens/chat/UserListScreen';
import { verticalScale } from '../utils/scaling';
import MoneyManagementScreen from '../screens/money/MoneyManagementScreen';
// import CalculatorScreen from '../screens/CalculatorScreen';
// import TrackerScreen from '../screens/TrackerScreen';
// import { Calculator, Radar, Wallet } from '../components/HOSIconUI';
// import { scale, verticalScale } from '../utils/scaling';
// // import ParentRadarScreen from '../screens/radar/ParentRadarScreen';
// import NotesScreen from '../screens/NotesScreen';
// import { MessageCircle } from 'lucide-react-native';

const Tab = createBottomTabNavigator();

export function TabNavigator({ currentUser: appUser }: any) {
   const authUser = appUser || getAuth().currentUser;
const uid = authUser?.uid;

const [accountRole, setAccountRole] = useState<'user' | 'admin' | null>(null);
const [showAdminCallHistory, setShowAdminCallHistory] = useState(false);

useEffect(() => {
    return onSnapshot(doc(getFirestore(), 'system', 'config'), snapshot => {
        setShowAdminCallHistory(snapshot.data()?.showAdminCallHistory === true);
    }, error => {
        console.error('[Navigation] Could not load call history preference:', error);
        setShowAdminCallHistory(false);
    });
}, []);

useEffect(() => {
    setAccountRole(null);

    if (!uid || !authUser) {
        return;
    }

    let active = true;
    let unsubscribe: (() => void) | undefined;

    void getIdToken(authUser)
        .then(() => {
            if (!active) return;

            unsubscribe = onSnapshot(
                doc(getFirestore(), 'users', uid),
                snapshot => {
                    if (!active || !snapshot.exists()) return;

                    const role = snapshot.data()?.role;

                    setAccountRole(
                        role === 'admin' || role === 'user' ? role : null
                    );
                },
                (error: any) => {
                    console.error('[Navigation] Could not load account role:', {
                        code: error.code,
                        authProjectId: authUser.app.options.projectId,
                        firestoreProjectId: getFirestore().app.options.projectId,
                        error,
                    });

                    setAccountRole(null);
                }
            );
        })
        .catch((error: any) => {
            console.error('[Navigation] Firebase Auth token unavailable:', error);
            setAccountRole(null);
        });

    return () => {
        active = false;
        unsubscribe?.();
    };
}, [authUser, uid]);

    return (
        <Tab.Navigator
            screenOptions={({ route }) => ({
                tabBarActiveTintColor: '#055f3fff',
                tabBarInactiveTintColor: '#757575',
                tabBarStyle: route.name === 'Money' ? { display: 'none' } : {
                    height: verticalScale(62),
                    paddingBottom: verticalScale(8),
                    paddingTop: verticalScale(8),
                    backgroundColor: '#062d23ff',
                    borderTopWidth: 0,
                },
                headerShown: false,
                tabBarIcon: ({ color, size }) => {
                    switch (route.name) {
                        case 'Calculator': return <Calculator color={color} size={size} />;
                        case 'Tasks': return <BookCheck color={color} size={size} />;
                        case 'Water': return <Droplets color={color} size={size} />;
                        case 'Reminder': return <Bell color={color} size={size} />;
                        case 'Calls': return <PhoneCall color={color} size={size} />;
                        case 'Chat': return <MessageCircle color={color} size={size} />;
                        case 'Money': return <Wallet color={color} size={size} />;
                        default: return <Calculator color={color} size={size} />;
                    }
                },
            })}
        >
            <Tab.Screen name="Calculator" component={CalculatorScreen} options={{ title: 'KG Price Tool' }} />
            <Tab.Screen name="Tasks" component={NotesSummaryScreen} options={{ title: 'Task' }} />
            <Tab.Screen name="Water" component={WaterTrackerScreen} options={{ title: 'Water' }} />
            <Tab.Screen name="Money" component={MoneyManagementScreen} options={{ title: 'Money' }} />
            <Tab.Screen name="Reminder" component={ReminderScreen} options={{ title: 'Reminder' }} />
            {accountRole === 'admin' && showAdminCallHistory && <Tab.Screen
                name="Calls"
                component={AdminCallHistoryTab}
                options={{ title: 'Call Logs' }}
            />}
            {/* {(accountRole === 'user' || accountRole === 'admin') && <Tab.Screen
                name="Chat"
                component={accountRole === 'admin' ? UserListScreen : DirectChatTab}
                options={{ title: 'Chat' }}
            />} */}
        </Tab.Navigator>
    );
}

