import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  Share,
  TouchableOpacity,
  TextInput,
} from 'react-native';

import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
} from '@react-native-firebase/firestore';
import { getAuth } from '@react-native-firebase/auth';
import ReactNativeBlobUtil from 'react-native-blob-util';
import {
  Trash2,
  Search,
  X,
  ChevronLeft,
  ChevronRight,
  Download,
  Mail,
  Phone,
  User,
  RefreshCw,
} from 'lucide-react-native';

import {
  Box,
  HStack,
  Text,
  VStack,
} from '@/src/components/HOSGluestackUI';
import {
  moderateScale,
  scale,
  verticalScale,
} from '@/src/utils/scaling';
import ScreenContainer from '@/src/components/ScreenContainer';

type ExportType = 'contacts' | 'notifications' | 'phoneCalls';

// Keep these paths consistent with the PHP files deployed on your server.
const CONTACT_LIST_API =
  'https://hearthos.jeasuns.com/api/contacts/contacts-list.php';
const CONTACT_DELETE_API =
  'https://hearthos.jeasuns.com/api/contacts/contacts-delete-all.php';

interface ContactRow {
  id: string;
  name: string;
  phoneNumbers: string[];
  emails: string[];
  organization: string;
  createdAt: string | null;
}

export default function AdminExportUsersScreen({
  navigation,
  route,
}: any) {
  const type = route.params?.type as ExportType;

  const [users, setUsers] = useState<any[]>([]);
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [contactRows, setContactRows] = useState<ContactRow[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);

  /** Get a fresh Firebase ID token for PHP API authentication. */
  const getAuthHeaders = async () => {
    const currentUser = getAuth().currentUser;

    if (!currentUser) {
      throw new Error('User authentication required. Please sign in again.');
    }

    //const token = await currentUser.getIdToken();

    return {
      'Content-Type': 'application/json',
      //Authorization: `Bearer ${token}`,
    };
  };

  /** Parse a value that may already be an array or may be JSON from MySQL. */
  const parseStringArray = (value: any): string[] => {
    if (Array.isArray(value)) {
      return value
        .map(item => {
          if (typeof item === 'string') return item;
          if (item && typeof item === 'object') {
            return item.number || item.phoneNumber || item.email || item.address || '';
          }
          return '';
        })
        .map(item => String(item).trim())
        .filter(Boolean);
    }

    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) return [];

      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.map(item => String(item ?? '').trim()).filter(Boolean);
        }
      } catch {
        // Support a plain string returned by older API versions.
      }

      return [trimmed];
    }

    return [];
  };

  /** Load users. Firestore is retained here only for the existing user directory. */
  useEffect(() => {
    let active = true;

    const loadUsers = async () => {
      try {
        const uid = getAuth().currentUser?.uid;

        if (!uid) {
          throw new Error('Sign in as an administrator first.');
        }

        const db = getFirestore();
        const profile = await getDoc(doc(db, 'users', uid));

        if (profile.data()?.role !== 'admin') {
          throw new Error('Admin access is required.');
        }

        const snapshot = await getDocs(collection(db, 'users'));
        const userList = snapshot.docs.map(d => ({
          uid: d.id,
          ...d.data(),
        }));

        if (active) {
          setUsers(userList.filter((user: any) => user.role !== 'admin'));
        }
      } catch (error: any) {
        Alert.alert(
          'Access denied',
          error?.message || 'Could not load users.',
        );
      } finally {
        if (active) setLoading(false);
      }
    };

    loadUsers();

    return () => {
      active = false;
    };
  }, []);

  /** Fetch one user's contact backup records from MySQL through PHP. */
  const fetchContactRecords = async (user: any) => {
    setSelectedUser(user);
    setContactRows([]);
    setLoadingRecords(true);

    try {
      const headers = await getAuthHeaders();
      const response = await fetch(
        `${CONTACT_LIST_API}?userid=${encodeURIComponent(user.uid)}`,
        {
          method: 'GET',
          headers,
        },
      );

      const result = await response.json();

      if (!response.ok || !result?.success) {
        throw new Error(result?.message || 'Could not load contact records.');
      }

      const data = Array.isArray(result.data) ? result.data : [];

      if (data.length === 0) {
        setContactRows([]);
        Alert.alert(
          'No contacts',
          'No contact backup records found for this user.',
        );
        return;
      }

      const rows: ContactRow[] = data.map((item: any) => ({
        id: String(item.id),
        name: item.name || '',
        phoneNumbers: parseStringArray(
          item.phoneNumbers ?? item.phone_numbers,
        ),
        emails: parseStringArray(item.emails),
        organization: item.organization || '',
        createdAt: item.created_at || item.createdAt || null,
      }));

      setContactRows(rows);
    } catch (error: any) {
      Alert.alert(
        'Failed',
        error?.message || 'Could not load contact records.',
      );
    } finally {
      setLoadingRecords(false);
    }
  };

  /** Route non-contact export types as before. */
  const handleUserPress = (user: any) => {
    if (type === 'notifications') {
      navigation.navigate('AdminNotificationHistory', {
        targetUser: user,
      });
      return;
    }

    if (type === 'phoneCalls') {
      navigation.navigate('AdminPhoneCallHistory', {
        targetUser: user,
      });
      return;
    }

    // Do not check contactBackupEnabled in Firestore. MySQL is the source
    // of truth for contact records now, so fetch the PHP API directly.
    fetchContactRecords(user);
  };

  const getContactName = (row: ContactRow) =>
    row.name?.trim() || 'Unknown Contact';

  const getPhoneNumbers = (row: ContactRow) => row.phoneNumbers || [];

  const getEmails = (row: ContactRow) => row.emails || [];

  const getOrganization = (row: ContactRow) => row.organization || '';

  const getDate = (value: any) => {
    if (!value) return '';

    try {
      const date = value?.toDate?.() || new Date(value);
      return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
    } catch {
      return '';
    }
  };

  /** Export the currently loaded MySQL contact records to CSV. */
  const exportCSV = async () => {
    if (!selectedUser || contactRows.length === 0 || exporting) return;

    setExporting(true);

    try {
      const headers = [
        'name',
        'phoneNumbers',
        'emails',
        'organization',
        'createdAt',
      ];

      const csvCell = (value: any) =>
        `"${String(value ?? '').replace(/"/g, '""')}"`;

      const csv = [
        headers.map(csvCell).join(','),
        ...contactRows.map(row =>
          [
            getContactName(row),
            getPhoneNumbers(row).join('; '),
            getEmails(row).join('; '),
            getOrganization(row),
            getDate(row.createdAt),
          ]
            .map(csvCell)
            .join(','),
        ),
      ].join('\n');

      const safeName = String(
        selectedUser.displayName || selectedUser.email || selectedUser.uid,
      ).replace(/[^a-z0-9_-]/gi, '_');

      const filename = `contacts_${safeName}_${Date.now()}.csv`;
      const path = `${ReactNativeBlobUtil.fs.dirs.CacheDir}/${filename}`;

      await ReactNativeBlobUtil.fs.writeFile(path, '\uFEFF' + csv, 'utf8');

      if (Platform.OS === 'android') {
        await ReactNativeBlobUtil.MediaCollection.copyToMediaStore(
          {
            name: filename,
            parentFolder: 'HearthOS',
            mimeType: 'text/csv',
          },
          'Download',
          path,
        );

        Alert.alert(
          'Export successful',
          `${filename} saved in Downloads/HearthOS.`,
        );
      } else {
        await Share.share({
          title: filename,
          url: `file://${path}`,
        });
      }
    } catch (error: any) {
      Alert.alert(
        'Export failed',
        error?.message || 'Could not export contacts.',
      );
    } finally {
      setExporting(false);
    }
  };

  /** Delete all contacts for the selected user through the PHP API. */
  const deleteAll = (user: any, rows: ContactRow[]) => {
    if (!rows.length || deleting) return;

    Alert.alert(
      'Delete all contact backups?',
      `Permanently delete all ${rows.length} contact records for ${
        user?.displayName || user?.email || 'this user'
      }? This action cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete all',
          style: 'destructive',
          onPress: async () => {
            setDeleting(true);

            try {
              const headers = await getAuthHeaders();
              const response = await fetch(CONTACT_DELETE_API, {
                method: 'POST',
                headers,
                body: JSON.stringify({ userId: user.uid }),
              });

              const result = await response.json();

              if (!response.ok || !result?.success) {
                throw new Error(
                  result?.message || 'Could not delete contact records.',
                );
              }

              setContactRows([]);
              setSearchText('');

              Alert.alert(
                'Deleted successfully',
                `${result.deleted ?? rows.length} contact backup records deleted successfully.`,
              );
            } catch (error: any) {
              Alert.alert(
                'Delete failed',
                error?.message || 'Could not delete all contact records.',
              );
            } finally {
              setDeleting(false);
            }
          },
        },
      ],
    );
  };

  /** Reload contacts from MySQL. */
  const reloadContacts = async () => {
    if (!selectedUser || refreshing || loadingRecords) return;

    setRefreshing(true);
    setSearchText('');

    try {
      await fetchContactRecords(selectedUser);
    } finally {
      setRefreshing(false);
    }
  };

  const filteredContacts = useMemo(() => {
    const search = searchText.trim().toLowerCase();
    if (!search) return contactRows;

    return contactRows.filter(row => {
      const searchableText = [
        getContactName(row),
        ...getPhoneNumbers(row),
        ...getEmails(row),
        getOrganization(row),
      ]
        .join(' ')
        .toLowerCase();

      return searchableText.includes(search);
    });
  }, [contactRows, searchText]);

  const title =
    type === 'contacts'
      ? 'Contact Backup'
      : type === 'phoneCalls'
        ? 'Phone Call History'
        : 'Notification History';

  const renderContact = ({ item, index }: any) => {
    const phones = getPhoneNumbers(item);
    const emails = getEmails(item);
    const organization = getOrganization(item);

    return (
      <Box
        className="bg-slate-50"
        style={{
          padding: scale(14),
          borderRadius: scale(12),
          marginBottom: verticalScale(10),
        }}
      >
        <HStack className="items-center justify-between">
          <HStack
            className="items-center"
            style={{ gap: scale(10), flex: 1 }}
          >
            <Box
              className="bg-emerald-100 items-center justify-center"
              style={{
                width: scale(40),
                height: scale(40),
                borderRadius: scale(20),
              }}
            >
              <User color="#047857" size={scale(20)} />
            </Box>

            <VStack style={{ flex: 1 }}>
              <Text
                className="font-bold text-slate-800"
                style={{ fontSize: moderateScale(14) }}
              >
                {getContactName(item)}
              </Text>
              <Text
                className="text-slate-400"
                style={{ fontSize: moderateScale(11) }}
              >
                Record #{index + 1}
              </Text>
            </VStack>
          </HStack>
        </HStack>

        {phones.map((phone: string, i: number) => (
          <HStack
            key={`phone-${item.id}-${i}`}
            className="items-center"
            style={{ gap: scale(8), marginTop: verticalScale(10) }}
          >
            <Phone size={scale(15)} color="#64748B" />
            <Text
              className="text-slate-600"
              style={{ fontSize: moderateScale(12) }}
            >
              {phone}
            </Text>
          </HStack>
        ))}

        {emails.map((email: string, i: number) => (
          <HStack
            key={`email-${item.id}-${i}`}
            className="items-center"
            style={{ gap: scale(8), marginTop: verticalScale(8) }}
          >
            <Mail size={scale(15)} color="#64748B" />
            <Text
              className="text-slate-600"
              style={{ fontSize: moderateScale(12) }}
            >
              {email}
            </Text>
          </HStack>
        ))}

        {!!organization && (
          <Text
            className="text-slate-500"
            style={{
              fontSize: moderateScale(12),
              marginTop: verticalScale(8),
            }}
          >
            Organization: {organization}
          </Text>
        )}

        <Text
          className="text-slate-400"
          style={{
            fontSize: moderateScale(10),
            marginTop: verticalScale(8),
          }}
        >
          Created: {getDate(item.createdAt)}
        </Text>
      </Box>
    );
  };

  return (
    <ScreenContainer
      showHeader
      headerTitle={title}
      headerTheme="green"
      role="admin"
      scrollable={false}
      backgroundColor="#022C22"
    >
      {loading ? (
        <ActivityIndicator color="#E65100" />
      ) : selectedUser ? (
        <FlatList
          data={filteredContacts}
          keyExtractor={item => item.id}
          renderItem={renderContact}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            padding: scale(12),
            paddingBottom: scale(25),
          }}
          ListHeaderComponent={
            <VStack style={{ marginBottom: verticalScale(15) }}>
              <TouchableOpacity
                onPress={() => {
                  setSelectedUser(null);
                  setContactRows([]);
                  setSearchText('');
                }}
                style={{ marginBottom: verticalScale(15) }}
              >
                <HStack className="items-center" style={{ gap: scale(8) }}>
                  <ChevronLeft color="#FFFFFF" size={scale(20)} />
                  <Text className="text-white">Back to users</Text>
                </HStack>
              </TouchableOpacity>

              <HStack className="items-center justify-between">
                <VStack style={{ flex: 1 }}>
                  <Text
                    className="text-white font-bold"
                    style={{ fontSize: moderateScale(16) }}
                  >
                    {selectedUser.displayName ||
                      selectedUser.email ||
                      'User Contacts'}
                  </Text>
                  <Text
                    className="text-emerald-200"
                    style={{ fontSize: moderateScale(12) }}
                  >
                    {filteredContacts.length} / {contactRows.length} contacts
                  </Text>
                </VStack>

                <HStack style={{ gap: scale(7) }} className="items-center">
                  <TouchableOpacity
                    onPress={reloadContacts}
                    disabled={refreshing || deleting || exporting || loadingRecords}
                    style={{
                      backgroundColor: '#475569',
                      padding: scale(10),
                      borderRadius: scale(8),
                      opacity: refreshing ? 0.6 : 1,
                    }}
                  >
                    {refreshing ? (
                      <ActivityIndicator color="#FFFFFF" size="small" />
                    ) : (
                      <RefreshCw color="#FFFFFF" size={scale(17)} />
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => deleteAll(selectedUser, contactRows)}
                    disabled={
                      deleting || exporting || refreshing || contactRows.length === 0
                    }
                    style={{
                      backgroundColor: '#DC2626',
                      padding: scale(10),
                      borderRadius: scale(8),
                      opacity: deleting ? 0.6 : 1,
                    }}
                  >
                    {deleting ? (
                      <ActivityIndicator color="#FFFFFF" size="small" />
                    ) : (
                      <Trash2 color="#FFFFFF" size={scale(16)} />
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={exportCSV}
                    disabled={
                      exporting || deleting || refreshing || contactRows.length === 0
                    }
                    style={{
                      backgroundColor: '#059669',
                      padding: scale(10),
                      borderRadius: scale(8),
                      opacity: exporting ? 0.6 : 1,
                    }}
                  >
                    {exporting ? (
                      <ActivityIndicator color="#FFFFFF" size="small" />
                    ) : (
                      <Download color="#FFFFFF" size={scale(16)} />
                    )}
                  </TouchableOpacity>
                </HStack>
              </HStack>

              <HStack
                className="items-center bg-white"
                style={{
                  marginTop: verticalScale(15),
                  paddingHorizontal: scale(12),
                  height: verticalScale(44),
                  borderRadius: scale(10),
                  gap: scale(8),
                }}
              >
                <Search color="#64748B" size={scale(19)} />
                <TextInput
                  value={searchText}
                  onChangeText={setSearchText}
                  placeholder="Search name, phone, email..."
                  placeholderTextColor="#94A3B8"
                  style={{
                    flex: 1,
                    color: '#1E293B',
                    fontSize: moderateScale(13),
                    paddingVertical: 0,
                  }}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                {!!searchText && (
                  <TouchableOpacity onPress={() => setSearchText('')}>
                    <X color="#64748B" size={scale(18)} />
                  </TouchableOpacity>
                )}
              </HStack>
            </VStack>
          }
          ListEmptyComponent={
            loadingRecords ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text
                className="text-white text-center"
                style={{ padding: scale(20) }}
              >
                {searchText
                  ? 'No matching contacts found.'
                  : 'No contact records found.'}
              </Text>
            )
          }
        />
      ) : (
        <FlatList
          data={users}
          keyExtractor={item => item.uid}
          contentContainerStyle={{
            paddingVertical: scale(8),
            paddingHorizontal: scale(12),
          }}
          ListEmptyComponent={
            <Text className="text-white" style={{ padding: scale(18) }}>
              No users found.
            </Text>
          }
          renderItem={({ item }) => (
            <TouchableOpacity
              onPress={() => handleUserPress(item)}
              disabled={loadingRecords}
              style={{
                padding: scale(14),
                borderRadius: scale(12),
                marginBottom: verticalScale(10),
                opacity: loadingRecords ? 0.6 : 1,
              }}
              className="bg-slate-50"
            >
              <HStack className="items-center justify-between">
                <HStack
                  style={{ gap: scale(12) }}
                  className="items-center"
                >
                  <Box
                    style={{
                      width: scale(40),
                      height: scale(40),
                      borderRadius: scale(20),
                    }}
                    className="bg-slate-200 items-center justify-center"
                  >
                    <User color="#64748B" size={scale(20)} />
                  </Box>

                  <VStack>
                    <Text
                      style={{ fontSize: moderateScale(15) }}
                      className="font-bold text-slate-800"
                    >
                      {item.displayName || item.email || item.uid}
                    </Text>
                    <Text
                      style={{ fontSize: moderateScale(12) }}
                      className="text-slate-500"
                    >
                      {item.email || item.uid}
                    </Text>
                  </VStack>
                </HStack>

                <ChevronRight color="#94A3B8" size={scale(20)} />
              </HStack>
            </TouchableOpacity>
          )}
        />
      )}
    </ScreenContainer>
  );
}
