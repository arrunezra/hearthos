import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Linking, Modal, PermissionsAndroid, Platform, Pressable, TextInput, View } from 'react-native';
import Contacts, { type Contact } from 'react-native-contacts';
import { Phone, Search, UserRound, X } from 'lucide-react-native';
import { Text } from '@/src/components/HOSGluestackUI';
import { moderateScale, scale, verticalScale } from '@/src/utils/scaling';

type Props = { visible: boolean; onClose: () => void };

function getContactName(contact: Contact) {
  return contact.displayName || [contact.givenName, contact.middleName, contact.familyName].filter(Boolean).join(' ') || 'Unnamed contact';
}

export default function CallDialModal({ visible, onClose }: Props) {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadContacts = async () => {
    setLoading(true);
    setPermissionDenied(false);
    setLoadError(null);
    try {
      let allowed = false;
      if (Platform.OS === 'android') {
        allowed = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_CONTACTS);
        if (!allowed) {
          allowed = (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_CONTACTS, {
            title: 'Choose a contact to call',
            message: 'HearthOS reads your contacts only to let you choose a phone number. Contact details are not uploaded by this dialer.',
            buttonPositive: 'Allow',
            buttonNegative: 'Not now',
          })) === PermissionsAndroid.RESULTS.GRANTED;
        }
      } else if (Platform.OS === 'ios') {
        let status = await Contacts.checkPermission();
        if (status !== 'authorized' && status !== 'limited') status = await Contacts.requestPermission();
        allowed = status === 'authorized' || status === 'limited';
      }

      if (!allowed) {
        setPermissionDenied(true);
        return;
      }

      const loadedContacts = await Contacts.getAllWithoutPhotos();
      const seenNumbers = new Set<string>();
      const uniqueContacts = loadedContacts
        .sort((a, b) => getContactName(a).localeCompare(getContactName(b), undefined, { sensitivity: 'base', numeric: true }))
        .map(contact => ({
          ...contact,
          phoneNumbers: (contact.phoneNumbers || []).filter(phone => {
            const key = (phone.number || '').replace(/\D/g, '');
            if (!key || seenNumbers.has(key)) return false;
            seenNumbers.add(key);
            return true;
          }),
        }))
        .filter(contact => contact.phoneNumbers.length > 0);
      setContacts(uniqueContacts);
    } catch (error) {
      console.error('[Call dialer] Could not load device contacts:', error);
      setLoadError('Could not load contacts. Check Contacts access and try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!visible) return;
    setSearch('');
    setSelectedId(null);
    void loadContacts();
  }, [visible]);

  const filteredContacts = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    if (!term) return contacts;
    const digits = term.replace(/\D/g, '');
    return contacts.filter(contact => {
      const name = getContactName(contact).toLocaleLowerCase();
      return name.includes(term) || (!!digits && contact.phoneNumbers.some(phone => phone.number.replace(/\D/g, '').includes(digits)));
    });
  }, [contacts, search]);

  const dialNumber = async (number: string) => {
    try {
      await Linking.openURL(`tel:${encodeURIComponent(number.trim())}`);
      onClose();
    } catch {
      Alert.alert('Could not open phone dialer', 'Check that this device has a phone app available.');
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'center', padding: scale(18), backgroundColor: 'rgba(2, 12, 9, 0.72)' }}>
        <View style={{ height: '82%', borderRadius: scale(22), padding: scale(18), gap: verticalScale(12), backgroundColor: '#F8FAFC' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: moderateScale(19), fontWeight: '700', color: '#0F172A' }}>Choose a contact</Text>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close contacts" hitSlop={10}>
              <X color="#475569" size={scale(22)} />
            </Pressable>
          </View>

          <View style={{ minHeight: verticalScale(46), flexDirection: 'row', alignItems: 'center', gap: scale(8), borderRadius: scale(13), paddingHorizontal: scale(12), backgroundColor: 'white', borderWidth: 1, borderColor: '#CBD5E1' }}>
            <Search color="#64748B" size={scale(18)} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search name or number"
              placeholderTextColor="#94A3B8"
              accessibilityLabel="Search contacts"
              style={{ flex: 1, color: '#0F172A', fontSize: moderateScale(14), paddingVertical: verticalScale(8) }}
            />
          </View>

          {loading ? <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: verticalScale(10) }}>
            <ActivityIndicator color="#047857" />
            <Text style={{ color: '#475569', fontSize: moderateScale(13) }}>Loading contacts…</Text>
          </View> : permissionDenied || loadError ? <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: verticalScale(12), paddingHorizontal: scale(8) }}>
            <Text style={{ color: '#475569', textAlign: 'center', fontSize: moderateScale(13) }}>{loadError || 'Contacts access is needed to choose a number.'}</Text>
            <Pressable onPress={() => void loadContacts()} accessibilityRole="button" style={{ paddingHorizontal: scale(16), paddingVertical: verticalScale(11), borderRadius: scale(12), backgroundColor: '#047857' }}>
              <Text style={{ color: 'white', fontWeight: '700', fontSize: moderateScale(13) }}>Allow contact access</Text>
            </Pressable>
          </View> : <FlatList
            data={filteredContacts}
            keyExtractor={item => item.recordID}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: verticalScale(8), flexGrow: 1 }}
            ListEmptyComponent={<Text style={{ padding: scale(18), textAlign: 'center', color: '#64748B', fontSize: moderateScale(13) }}>{contacts.length ? 'No matching contacts.' : 'No contacts with phone numbers found.'}</Text>}
            renderItem={({ item }) => {
              const phoneNumbers = (item.phoneNumbers || []).filter(phone => phone.number?.trim());
              const expanded = selectedId === item.recordID;
              return <View style={{ marginBottom: verticalScale(7), borderRadius: scale(13), backgroundColor: 'white', borderWidth: 1, borderColor: expanded ? '#6EE7B7' : '#E2E8F0', overflow: 'hidden' }}>
                <Pressable
                  onPress={() => phoneNumbers.length === 1 ? void dialNumber(phoneNumbers[0].number) : setSelectedId(expanded ? null : item.recordID)}
                  accessibilityRole="button"
                  accessibilityLabel={phoneNumbers.length === 1 ? `Call ${getContactName(item)}` : `Choose a number for ${getContactName(item)}`}
                  style={{ minHeight: verticalScale(57), paddingHorizontal: scale(12), flexDirection: 'row', alignItems: 'center', gap: scale(10) }}
                >
                  <View style={{ width: scale(36), height: scale(36), borderRadius: scale(18), alignItems: 'center', justifyContent: 'center', backgroundColor: '#D1FAE5' }}><UserRound color="#047857" size={scale(18)} /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: '#0F172A', fontWeight: '700', fontSize: moderateScale(14) }}>{getContactName(item)}</Text>
                    <Text style={{ color: '#64748B', fontSize: moderateScale(11) }}>{phoneNumbers.length === 1 ? phoneNumbers[0].number : `${phoneNumbers.length} phone numbers · tap to choose`}</Text>
                  </View>
                  <Phone color="#047857" size={scale(18)} />
                </Pressable>
                {expanded && phoneNumbers.map((phone, index) => <Pressable
                  key={`${item.recordID}-${phone.number}-${index}`}
                  onPress={() => void dialNumber(phone.number)}
                  accessibilityRole="button"
                  accessibilityLabel={`Call ${getContactName(item)} at ${phone.number}`}
                  style={{ minHeight: verticalScale(43), paddingHorizontal: scale(18), paddingLeft: scale(58), borderTopWidth: 1, borderTopColor: '#E2E8F0', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
                >
                  <View>
                    <Text style={{ color: '#334155', fontSize: moderateScale(13), fontWeight: '600' }}>{phone.number}</Text>
                    {!!phone.label && <Text style={{ color: '#64748B', fontSize: moderateScale(10) }}>{phone.label}</Text>}
                  </View>
                  <Phone color="#047857" size={scale(16)} />
                </Pressable>)}
              </View>;
            }}
          />}
        </View>
      </View>
    </Modal>
  );
}
