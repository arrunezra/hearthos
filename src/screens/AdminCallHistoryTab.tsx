
import React, { useEffect, useState, useCallback } from 'react';
import {
   ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Pressable,
  View,
} from 'react-native';

import {
  collection,
  doc,
  getDoc,
  getFirestore,
  onSnapshot,
} from '@react-native-firebase/firestore';

import { getAuth, getIdToken } from '@react-native-firebase/auth';

import {
  ChevronLeft,
  Phone,
  PhoneCall,
  UserRound,
  RefreshCw,
  Check,
  Square,
  CheckSquare,
  Trash2,
} from 'lucide-react-native';

import { HStack, Text, VStack } from '@/src/components/HOSGluestackUI';
import ScreenContainer from '@/src/components/ScreenContainer';
import CallDialModal from '@/src/components/CallDialModal';
import {
  moderateScale,
  scale,
  verticalScale,
} from '@/src/utils/scaling';

const API_BASE_URL = 'https://hearthos.jeasuns.com/api';

interface CallHistoryItem {
  id: string;
  number: string;
  name: string;
  date: number;
  durationSeconds: number;
  type: number;
}

const callTypeLabel = (type: number) =>
  ({
    1: 'Incoming',
    2: 'Outgoing',
    3: 'Missed',
    4: 'Voicemail',
    5: 'Rejected',
    6: 'Blocked',
  } as Record<number, string>)[type] || 'Call';

export default function AdminCallHistoryTab() {
  const uid = getAuth().currentUser?.uid;
  const db = getFirestore();

  const [users, setUsers] = useState<any[]>([]);
  const [selectedUser, setSelectedUser] = useState<any | null>(null);
  const [calls, setCalls] = useState<CallHistoryItem[]>([]);

  const [loadingUsers, setLoadingUsers] = useState(true);
  const [loadingCalls, setLoadingCalls] = useState(false);

  const [usersError, setUsersError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [dialVisible, setDialVisible] = useState(false);

  const [selectedCallIds, setSelectedCallIds] = useState<string[]>([]);
  const [deletingCalls, setDeletingCalls] = useState(false);

  // --------------------------------------------------
  // Load users from Firestore
  // --------------------------------------------------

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
          if (active) {
            setAccessDenied(true);
            setLoadingUsers(false);
          }
          return;
        }

        unsubscribeUsers = onSnapshot(
          collection(db, 'users'),
          snapshot => {
            if (!active || !snapshot) return;

            const userList: any[] = snapshot.docs
              .map(item => ({
                uid: item.id,
                ...item.data(),
              }))
              .filter(
                (user: any) =>
                  user.uid !== uid && user.role !== 'admin',
              )
              .sort((a: any, b: any) =>
                String(a.displayName || a.uid).localeCompare(
                  String(b.displayName || b.uid),
                ),
              );

            setUsers(userList);
            setLoadingUsers(false);
          },
          error => {
            console.error(
              '[Admin calls] Could not load users:',
              error,
            );

            if (active) {
              setUsersError(error.message);
              setLoadingUsers(false);
            }
          },
        );
      } catch (error: any) {
        if (active) {
          setAccessDenied(true);
          setLoadingUsers(false);
        }

        Alert.alert(
          'Admin access required',
          error?.message || 'Sign in as an administrator.',
        );
      }
    })();

    return () => {
      active = false;
      unsubscribeUsers?.();
    };
  }, [db, uid]);

  // --------------------------------------------------
  // Fetch call history from PHP / MySQL
  // --------------------------------------------------

  const loadCallHistory = useCallback(async (userId: string) => {
    if (!userId) return;

    setLoadingCalls(true);
    setCalls([]);
    setSelectedCallIds([]);
    try {
      const currentUser = getAuth().currentUser;

      if (!currentUser) {
        throw new Error('Firebase authentication required.');
      }

      //const token = await getIdToken(currentUser);

      const url =
        `${API_BASE_URL}/contacts/phone-call-history-manage.php` +
        `?action=list&userId=${encodeURIComponent(userId)}`;

      console.log('[Admin calls] Calling PHP API:', url);

      const response = await fetch(url, {
        method: 'GET',
        headers: {
          //Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });

      const responseText = await response.text();

      console.log(
        '[Admin calls] API status:',
        response.status,
      );

      if (!response.ok) {
        throw new Error(
          `API error ${response.status}: ${responseText}`,
        );
      }

      let result: any;

      try {
        result = JSON.parse(responseText);
      } catch {
        throw new Error('Invalid JSON response from call history API.');
      }

      console.log('[Admin calls] API response:', result);

      // Supports common PHP response formats.
      const records =
        Array.isArray(result)
          ? result
          : Array.isArray(result.records)
            ? result.records
            : Array.isArray(result.data)
              ? result.data
              : Array.isArray(result.data?.records)
                ? result.data.records
                : [];

      const formattedCalls: CallHistoryItem[] = records.map(
        (item: any, index: number) => ({
          id: String(
            item.call_log_id ??
            item.id ??
            item.callLogId ??
            index,
          ),
          number: String(item.number ?? ''),
          name: String(item.name ?? ''),
          date: Number(
            item.call_date ??
            item.date ??
            0,
          ),
          durationSeconds: Number(
            item.duration_seconds ??
            item.durationSeconds ??
            0,
          ),
          type: Number(
            item.call_type ??
            item.type ??
            0,
          ),
        }),
      );

      formattedCalls.sort((a, b) => b.date - a.date);

      setCalls(formattedCalls);
    } catch (error: any) {
      console.error(
        '[Admin calls] PHP call history fetch failed:',
        error,
      );

      Alert.alert(
        'Could not load call history',
        error?.message || 'Please try again.',
      );

      setCalls([]);
    } finally {
      setLoadingCalls(false);
    }
  }, []);

  // --------------------------------------------------
  // Fetch whenever admin selects a user
  // --------------------------------------------------

  useEffect(() => {
    if (!selectedUser?.uid) {
      setCalls([]);
      setLoadingCalls(false);
      return;
    }

    // Important: Do not depend on callHistorySyncEnabled.
    // Existing MySQL records should still be fetched.
    void loadCallHistory(selectedUser.uid);
  }, [selectedUser?.uid, loadCallHistory]);

  const toggleCallSelection = (id: string) => {
  setSelectedCallIds(previous =>
    previous.includes(id)
      ? previous.filter(item => item !== id)
      : [...previous, id],
  );
  };

  const selectAllCalls = () => {
    if (selectedCallIds.length === calls.length) {
      setSelectedCallIds([]);
    } else {
      setSelectedCallIds(calls.map(item => item.id));
    }
  };

  const deleteSelectedCalls = () => {
    if (!selectedUser?.uid || selectedCallIds.length === 0) {
      return;
    }

    Alert.alert(
      'Delete selected calls?',
      `Are you sure you want to permanently delete ${selectedCallIds.length} call records?`,
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              setDeletingCalls(true);

              const response = await fetch(
                `${API_BASE_URL}/contacts/phone-call-history-manage.php`,
                {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                  },
                  body: JSON.stringify({
                    action: 'delete',
                    userId: selectedUser.uid,
                    callLogIds: selectedCallIds,
                  }),
                },
              );

              const result = await response.json();

              if (!response.ok || result.success !== true) {
                throw new Error(
                  result.message || 'Unable to delete call history.',
                );
              }

              const deletedIds = [...selectedCallIds];

              setCalls(previous =>
                previous.filter(item => !deletedIds.includes(item.id)),
              );

              setSelectedCallIds([]);

              Alert.alert(
                'Success',
                `${result.deleted ?? deletedIds.length} call records deleted successfully.`,
              );
            } catch (error: any) {
              console.error('[Admin calls] Delete error:', error);

              Alert.alert(
                'Delete failed',
                error?.message || 'Please try again.',
              );
            } finally {
              setDeletingCalls(false);
            }
          },
        },
      ],
    );
  };

  const deleteSingleCall = (callId: string, callName?: string) => {
  if (!selectedUser?.uid) return;

  Alert.alert(
    'Delete call record?',
    `Are you sure you want to delete this call record${callName ? ` (${callName})` : ''}?`,
    [
      {
        text: 'Cancel',
        style: 'cancel',
      },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            setDeletingCalls(true);

            const response = await fetch(
              `${API_BASE_URL}/contacts/phone-call-history-manage.php`,
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  action: 'delete',
                  userId: selectedUser.uid,
                  callLogIds: [callId],
                }),
              },
            );

            const result = await response.json();

            if (!response.ok || result.success !== true) {
              throw new Error(
                result.message || 'Unable to delete call record.',
              );
            }

            setCalls(previous =>
              previous.filter(item => item.id !== callId),
            );

            setSelectedCallIds(previous =>
              previous.filter(id => id !== callId),
            );

          } catch (error: any) {
            console.error('[Admin calls] Delete error:', error);

            Alert.alert(
              'Delete failed',
              error?.message || 'Please try again.',
            );
          } finally {
            setDeletingCalls(false);
          }
        },
      },
    ],
  );
};

  // --------------------------------------------------
  // Refresh
  // --------------------------------------------------

  const refreshCallHistory = () => {
    if (selectedUser?.uid) {
      void loadCallHistory(selectedUser.uid);
    }
  };

  // --------------------------------------------------
  // Dial
  // --------------------------------------------------

  const dial = async (number: string) => {
    if (!number) return;

    try {
      await Linking.openURL(`tel:${encodeURIComponent(number)}`);
    } catch {
      Alert.alert(
        'Could not open phone dialer',
        'Check that this device has a phone app available.',
      );
    }
  };

  const selectedName =
    selectedUser?.displayName || 'Selected user';

  // --------------------------------------------------
  // UI
  // --------------------------------------------------

  return (
    <ScreenContainer
      showHeader
      headerTitle="Call History"
      headerTheme="green"
      role="admin"
      scrollable={false}
      showBackButton={false}
      showRightIcon={false}
      backgroundColor="#022C22"
    >
      {!accessDenied && (
        <HStack
          style={{
            alignSelf: 'flex-start',
            backgroundColor: '#065F46',
            borderRadius: scale(16),
            paddingHorizontal: scale(12),
            paddingVertical: verticalScale(5),
            marginBottom: verticalScale(10),
          }}
        >
          <Text
            style={{
              color: '#D1FAE5',
              fontSize: moderateScale(12),
              fontWeight: '700',
            }}
          >
            Admin
          </Text>
        </HStack>
      )}

      {accessDenied ? (
        <VStack
          style={{
            flex: 1,
            justifyContent: 'center',
            alignItems: 'center',
            gap: verticalScale(9),
          }}
        >
          <Text
            style={{
              color: 'white',
              fontSize: moderateScale(17),
              fontWeight: '700',
            }}
          >
            Admin access required
          </Text>

          <Text
            style={{
              color: '#A7F3D0',
              textAlign: 'center',
              fontSize: moderateScale(13),
            }}
          >
            Sign in with an administrator account to view users' call history.
          </Text>
        </VStack>
      ) : selectedUser ? (
        <VStack style={{ flex: 1, gap: verticalScale(10) }}>
          <Pressable
            onPress={() => setSelectedUser(null)}
            accessibilityRole="button"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: scale(4),
              paddingVertical: scale(4),
            }}
          >
            <ChevronLeft color="#A7F3D0" size={scale(20)} />
            <Text
              style={{
                color: '#A7F3D0',
                fontSize: moderateScale(13),
                fontWeight: '600',
              }}
            >
              All users
            </Text>
          </Pressable>

           <HStack
  style={{
    alignItems: 'center',
    justifyContent: 'space-between',
  }}
>
  <Text
    style={{
      color: 'white',
      fontSize: moderateScale(15),
      fontWeight: '700',
    }}
  >
    {selectedName} · {calls.length} calls
  </Text>

  <Pressable
    onPress={refreshCallHistory}
    disabled={loadingCalls || deletingCalls}
    style={{
      padding: scale(8),
      borderRadius: scale(20),
      backgroundColor: '#065F46',
    }}
  >
    <RefreshCw color="#A7F3D0" size={scale(18)} />
  </Pressable>
</HStack>

{!loadingCalls && calls.length > 0 && (
  <HStack
    style={{
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: verticalScale(5),
    }}
  >
    <Pressable
      onPress={selectAllCalls}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: scale(7),
      }}
    >
      {selectedCallIds.length === calls.length ? (
        <CheckSquare color="#34D399" size={scale(19)} />
      ) : (
        <Square color="#A7F3D0" size={scale(19)} />
      )}

      <Text
        style={{
          color: '#A7F3D0',
          fontSize: moderateScale(13),
          fontWeight: '600',
        }}
      >
        {selectedCallIds.length === calls.length
          ? 'Deselect All'
          : 'Select All'}
      </Text>
    </Pressable>

    <Pressable
      onPress={deleteSelectedCalls}
      disabled={selectedCallIds.length === 0 || deletingCalls}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: scale(6),
        paddingHorizontal: scale(12),
        paddingVertical: verticalScale(8),
        borderRadius: scale(9),
        backgroundColor:
          selectedCallIds.length > 0 ? '#DC2626' : '#475569',
        opacity: selectedCallIds.length > 0 ? 1 : 0.5,
      }}
    >
      {deletingCalls ? (
        <ActivityIndicator color="white" size="small" />
      ) : (
        <Trash2 color="white" size={scale(16)} />
      )}

      <Text
        style={{
          color: 'white',
          fontSize: moderateScale(12),
          fontWeight: '700',
        }}
      >
        Delete ({selectedCallIds.length})
      </Text>
    </Pressable>
  </HStack>
)}

          {loadingCalls ? (
            <ActivityIndicator
              color="#34D399"
              style={{ marginTop: verticalScale(18) }}
            />
          ) : (
            <FlatList
              data={calls}
              keyExtractor={item => item.id}
              contentContainerStyle={{
                paddingBottom: verticalScale(88),
                flexGrow: 1,
              }}
              ListEmptyComponent={
                <Text
                  style={{
                    padding: scale(18),
                    textAlign: 'center',
                    fontSize: moderateScale(13),
                  }}
                  className="text-emerald-100"
                >
                  No synced call history.
                </Text>
              }
              renderItem={({ item }) => (
                <HStack
                  style={{
                    padding: scale(13),
                    borderRadius: scale(13),
                    marginBottom: verticalScale(9),
                    gap: scale(10),
                  }}
                  className="items-center justify-between bg-slate-50"
                >
                  <VStack
                    style={{
                      flex: 1,
                      gap: verticalScale(4),
                    }}
                  >
                    <Text
                      style={{ fontSize: moderateScale(15) }}
                      className="font-bold text-slate-800"
                    >
                      {item.name || item.number || 'Unknown number'}
                    </Text>

                    {!!item.name && (
                      <Text
                        style={{ fontSize: moderateScale(12) }}
                        className="text-slate-500"
                      >
                        {item.number || 'Number unavailable'}
                      </Text>
                    )}

                    <Text
                      style={{ fontSize: moderateScale(11) }}
                      className="text-slate-500"
                    >
                      {callTypeLabel(item.type)} ·{' '}
                      {Math.floor(item.durationSeconds / 60)}m{' '}
                      {item.durationSeconds % 60}s ·{' '}
                      {item.date
                        ? new Date(item.date).toLocaleString()
                        : 'Date unavailable'}
                    </Text>
                  </VStack>

                  <Pressable
                    onPress={() => void dial(item.number)}
                    disabled={!item.number}
                    accessibilityRole="button"
                    accessibilityLabel={`Call ${item.name || item.number || 'number'}`}
                    hitSlop={8}
                    style={{
                      padding: scale(10),
                      borderRadius: scale(22),
                      backgroundColor: item.number
                        ? '#D1FAE5'
                        : '#E2E8F0',
                    }}
                  >
                    <Phone
                      color={item.number ? '#047857' : '#94A3B8'}
                      size={scale(19)}
                    />
                  </Pressable>
                  <Pressable
                    onPress={() => deleteSingleCall(item.id, item.name || item.number)}
                    disabled={deletingCalls}
                    hitSlop={8}
                    style={{
                      padding: 4,
                      marginLeft: 4,
                      opacity: deletingCalls ? 0.5 : 1,
                    }}
                  >
                    <Trash2
                      size={scale(20)}
                      color="#DC2626"
                    />
                  </Pressable>
                </HStack>
              )}
            />
          )}
        </VStack>
      ) : (
        <VStack style={{ flex: 1, gap: verticalScale(10) }}>
          <Text
            style={{
              color: '#A7F3D0',
              fontSize: moderateScale(12),
            }}
          >
            Choose a user to view their call history.
          </Text>

          {loadingUsers ? (
            <ActivityIndicator
              color="#34D399"
              style={{ marginTop: verticalScale(18) }}
            />
          ) : usersError ? (
            <VStack
              style={{
                padding: scale(16),
                borderRadius: scale(13),
                gap: verticalScale(7),
              }}
              className="bg-white/10"
            >
              <Text
                style={{
                  color: 'white',
                  fontSize: moderateScale(15),
                  fontWeight: '700',
                }}
              >
                Could not load the user list
              </Text>

              <Text
                style={{
                  color: '#A7F3D0',
                  fontSize: moderateScale(13),
                }}
              >
                {usersError}
              </Text>
            </VStack>
          ) : (
            <FlatList
              data={users}
              keyExtractor={item => item.uid}
              contentContainerStyle={{
                paddingBottom: verticalScale(88),
                flexGrow: 1,
              }}
              ListEmptyComponent={
                <Text
                  style={{
                    padding: scale(18),
                    textAlign: 'center',
                  }}
                  className="text-emerald-100"
                >
                  No user accounts found.
                </Text>
              }
              renderItem={({ item }) => (
                <Pressable
                  onPress={() => setSelectedUser(item)}
                  accessibilityRole="button"
                  accessibilityLabel={`View ${item.displayName || 'user'} call history`}
                  style={{
                    padding: scale(13),
                    borderRadius: scale(13),
                    marginBottom: verticalScale(9),
                  }}
                  className="bg-slate-50"
                >
                  <HStack
                    style={{ gap: scale(10) }}
                    className="items-center justify-between"
                  >
                    <HStack
                      style={{
                        flex: 1,
                        gap: scale(10),
                      }}
                      className="items-center"
                    >
                      <View
                        style={{
                          width: scale(38),
                          height: scale(38),
                          borderRadius: scale(19),
                          backgroundColor: '#D1FAE5',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <UserRound
                          color="#047857"
                          size={scale(19)}
                        />
                      </View>

                      <VStack
                        style={{
                          flex: 1,
                          gap: verticalScale(2),
                        }}
                      >
                        <Text
                          style={{ fontSize: moderateScale(14) }}
                          className="font-bold text-slate-800"
                        >
                          {item.displayName || item.uid}
                        </Text>

                        <Text
                          style={{
                            fontSize: moderateScale(11),
                            color:
                              item.callHistorySyncEnabled === true
                                ? '#047857'
                                : '#B45309',
                          }}
                        >
                          {item.callHistorySyncEnabled === true
                            ? 'Sharing enabled'
                            : 'Sharing currently disabled'}
                        </Text>
                      </VStack>
                    </HStack>

                    <Phone color="#047857" size={scale(19)} />
                  </HStack>
                </Pressable>
              )}
            />
          )}
        </VStack>
      )}

      {!accessDenied && (
        <Pressable
          onPress={() => setDialVisible(true)}
          accessibilityRole="button"
          accessibilityLabel="Start a phone call"
          style={{
            position: 'absolute',
            right: scale(20),
            bottom: verticalScale(22),
            width: scale(58),
            height: scale(58),
            borderRadius: scale(29),
            backgroundColor: '#10B981',
            alignItems: 'center',
            justifyContent: 'center',
            elevation: 8,
          }}
        >
          <PhoneCall color="white" size={scale(25)} />
        </Pressable>
      )}

      <CallDialModal
        visible={dialVisible}
        onClose={() => setDialVisible(false)}
      />
    </ScreenContainer>
  );
}
