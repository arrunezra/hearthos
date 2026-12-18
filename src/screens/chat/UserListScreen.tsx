import React, { useState, useEffect } from 'react';
import { Alert, FlatList, TextInput, TouchableOpacity, View } from 'react-native';
import { collection, doc, getDoc, getFirestore, onSnapshot, query, where, writeBatch } from '@react-native-firebase/firestore';
import auth, { getAuth } from '@react-native-firebase/auth';
import { Box, Text, VStack, HStack } from '@/src/components/HOSGluestackUI';
import { User, ChevronRight, Search, Star } from 'lucide-react-native';
import { scale, moderateScale, verticalScale } from '@/src/utils/scaling';
import ScreenContainer from '@/src/components/ScreenContainer';

interface UserProfile {
    uid: string;
    email: string;
    role: string;
    displayName?: string;
    isDefault?: boolean;
}

export default function UserListScreen({ navigation }: any) {
    const [users, setUsers] = useState<UserProfile[]>([]);
    const [search, setSearch] = useState('');
    const db = getFirestore();

    const currentUser = getAuth().currentUser;
    useEffect(() => {
        if (!currentUser) return;

        let unsubscribeUsers: () => void;
        const db = getFirestore(); // Initialize the modular database reference instance

        // 🎯 Use modular doc() and getDoc() helpers
        const userDocRef = doc(db, 'users', currentUser.uid);

        getDoc(userDocRef)
            .then((docSnap) => {
                if (!docSnap.exists) {
                    return;
                }

                const myProfile = docSnap.data();
                const usersCollectionRef = collection(db, 'users');
                let usersQuery;

                if (myProfile?.role === 'admin') {
                    // 🚀 Admin Rule: Show non-admin users whose chat is enabled
                    usersQuery = query(
                        usersCollectionRef,
                        where('role', '!=', 'admin'),
                        where('isChatEnable', '==', true)
                    );
                } else {
                    // 🚀 User Rule: Show admin accounts whose chat is enabled
                    usersQuery = query(
                        usersCollectionRef,
                        where('role', '==', 'admin'),
                        where('isChatEnable', '==', true)
                    );
                }

                // 🎯 Open the database stream listener using functional onSnapshot()
                unsubscribeUsers = onSnapshot(
                    usersQuery,
                    (snap) => {
                        if (!snap) return;

                        // 🚀 Map docs and filter out any items where isChatEnable explicitly equals false
                        const list = snap.docs
                            .map((d) => ({ uid: d.id, ...d.data() } as UserProfile))
                            .filter((user: any) => user.isChatEnable !== false);

                        setUsers(list);
                    },
                    (error) => {
                        console.error("User data streaming sequence broken:", error);
                    }
                );
            })
            .catch((err) => {
                console.error("Failed to fetch initial profile doc:", err);
            });

        // 🧼 Cleanup: Unsubscribe from firestore data streams cleanly
        return () => {
            if (unsubscribeUsers) unsubscribeUsers();
        };
    }, [currentUser]);

    // 🚀 Handle long press selection using high-performance Firestore Atomic Batches
    const handleSetDefaultUser = (selectedUser: UserProfile) => {
        const selectedName = selectedUser.displayName || selectedUser.email?.split('@')[0] || 'this user';
        Alert.alert(
            "Set Default User",
            `Are you sure you want to set ${selectedName} as the default room contact?`,
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Yes, Set Default",
                    onPress: async () => {
                        try {
                            const batch = writeBatch(db);

                            users.forEach((u) => {
                                const userRef = doc(db, 'users', u.uid);
                                if (u.uid === selectedUser.uid) {
                                    batch.update(userRef, { isDefault: true });
                                } else {
                                    batch.update(userRef, { isDefault: false });
                                }
                            });

                            await batch.commit();
                            //console.log(`Successfully synced default system configuration for UID: ${selectedUser.uid}`);
                        } catch (err) {
                            console.error("Failed committing atomic configuration sync batch:", err);
                            Alert.alert("Database Error", "Failed to update default user rules inside Firestore.");
                        }
                    }
                }
            ]
        );
    };

    const visibleUsers = users.filter(user => {
        const term = search.trim().toLocaleLowerCase();
        if (!term) return true;
        return `${user.displayName || ''} ${user.email || ''}`.toLocaleLowerCase().includes(term);
    });

    return (
        <ScreenContainer backgroundColor="#022C22" showHeader={false} scrollable={false}>
            <VStack style={{ flex: 1, gap: verticalScale(14), paddingTop: verticalScale(8) }}>
                <HStack style={{ alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: scale(4) }}>
                    <VStack style={{ gap: verticalScale(3) }}>
                        <Text style={{ color: 'white', fontSize: moderateScale(25), fontWeight: '800' }}>Chats</Text>
                        <Text style={{ color: '#A7F3D0', fontSize: moderateScale(12) }}>Choose someone to start a conversation</Text>
                    </VStack>
                    <View style={{ minWidth: scale(38), height: scale(34), paddingHorizontal: scale(10), borderRadius: scale(17), alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' }}>
                        <Text style={{ color: 'white', fontSize: moderateScale(12), fontWeight: '700' }}>{users.length}</Text>
                    </View>
                </HStack>

                <HStack style={{ minHeight: verticalScale(48), alignItems: 'center', gap: scale(9), paddingHorizontal: scale(13), borderRadius: scale(15), backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: 'rgba(167,243,208,0.18)' }}>
                    <Search color="#A7F3D0" size={scale(18)} />
                    <TextInput
                        value={search}
                        onChangeText={setSearch}
                        placeholder="Search people"
                        placeholderTextColor="#A7F3D0"
                        accessibilityLabel="Search chat users"
                        style={{ flex: 1, color: 'white', fontSize: moderateScale(14), paddingVertical: verticalScale(9) }}
                    />
                </HStack>

                <FlatList
                data={visibleUsers}
                keyExtractor={item => item.uid}
                contentContainerStyle={{ paddingBottom: verticalScale(12), flexGrow: 1 }}
                ItemSeparatorComponent={() => <View style={{ height: verticalScale(9) }} />}
                ListEmptyComponent={<Text style={{ padding: scale(24), color: '#A7F3D0', textAlign: 'center', fontSize: moderateScale(13) }}>{search.trim() ? 'No users match your search.' : 'No chat users are available yet.'}</Text>}
                renderItem={({ item }) => (
                    <TouchableOpacity
                        onLongPress={() => handleSetDefaultUser(item)}
                        onPress={() => navigation.navigate('ChatScreen', { targetUser: item })}
                        delayLongPress={650}
                        activeOpacity={0.82}
                        style={{ minHeight: verticalScale(76), padding: scale(13), borderRadius: scale(17), borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#F8FAFC' }}
                    >
                        <HStack className="justify-between items-center">
                            <HStack style={{ flex: 1, minWidth: 0, gap: scale(12) }} className="items-center">
                                <Box style={{ width: scale(48), height: scale(48), borderRadius: scale(24), backgroundColor: '#D1FAE5', borderWidth: 1, borderColor: '#A7F3D0' }} className="items-center justify-center">
                                    <Text style={{ color: '#047857', fontSize: moderateScale(17), fontWeight: '800' }}>{(item.displayName || item.email?.split('@')[0] || 'U').trim().charAt(0).toUpperCase()}</Text>
                                </Box>
                                <VStack style={{ flex: 1, minWidth: 0, gap: verticalScale(3) }}>
                                    <Text numberOfLines={1} style={{ fontSize: moderateScale(15), color: '#0F172A', fontWeight: '700' }}>{item.displayName || item.email?.split('@')[0] || 'User'}</Text>
                                </VStack>
                            </HStack>
                            <HStack style={{ flexShrink: 0, alignItems: 'center', gap: scale(11), paddingLeft: scale(8), paddingRight: scale(2) }}>
                                {item.isDefault && <Star color="#D97706" fill="#FBBF24" size={scale(17)} />}
                                <ChevronRight color="#047857" size={scale(19)} />
                            </HStack>
                        </HStack>
                    </TouchableOpacity>
                )}
            />
            </VStack>
        </ScreenContainer>
    );
}
