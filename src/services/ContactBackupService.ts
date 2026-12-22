
import {
  Alert,
  PermissionsAndroid,
  Platform,
} from 'react-native';

import Contacts from 'react-native-contacts';

import { getAuth } from '@react-native-firebase/auth';

// --------------------------------------------------
// API Configuration
// --------------------------------------------------

const CONTACT_SYNC_API =
  'https://hearthos.jeasuns.com/api/contacts/contacts-sync.php';

// --------------------------------------------------
// Interfaces
// --------------------------------------------------

interface ContactBackup {
  name: string;
  phoneNumbers: string[];
  emails: string[];
  organization: string;
}

interface ContactSyncResponse {
  success: boolean;
  message?: string;
  statistics?: {
    received: number;
    processed: number;
    inserted: number;
    updated: number;
    duplicateInRequest: number;
    invalid: number;
    totalInDatabase: number;
  };
}

// --------------------------------------------------
// Normalize phone number
// --------------------------------------------------

const normalizePhone = (value: string): string => {
  return String(value || '').replace(/\D/g, '');
};

// --------------------------------------------------
// Normalize email
// --------------------------------------------------

const normalizeEmail = (value: string): string => {
  return String(value || '').trim().toLowerCase();
};

// --------------------------------------------------
// Generate contact fingerprint
// --------------------------------------------------

const getContactKey = (contact: ContactBackup): string => {
  const phones: string[] = [
    ...new Set(
      contact.phoneNumbers
        .map(normalizePhone)
        .filter(Boolean),
    ),
  ].sort();

  const emails: string[] = [
    ...new Set(
      contact.emails
        .map(normalizeEmail)
        .filter(Boolean),
    ),
  ].sort();

  if (phones.length > 0 || emails.length > 0) {
    return `p:${phones.join(',')}|e:${emails.join(',')}`;
  }

  return (
    `n:${contact.name.trim().toLowerCase()}` +
    `|o:${contact.organization.trim().toLowerCase()}`
  );
};

// --------------------------------------------------
// Remove duplicate contacts
// --------------------------------------------------

const removeDuplicateContacts = (
  contacts: ContactBackup[],
): ContactBackup[] => {
  const uniqueContacts = new Map<string, ContactBackup>();

  contacts.forEach(contact => {
    const key = getContactKey(contact);

    const existing = uniqueContacts.get(key);

    if (!existing) {
      uniqueContacts.set(key, contact);
      return;
    }

    // Merge data if duplicate contact contains additional information.
    uniqueContacts.set(key, {
      name: existing.name || contact.name,

      phoneNumbers: [
        ...new Set([
          ...existing.phoneNumbers,
          ...contact.phoneNumbers,
        ]),
      ],

      emails: [
        ...new Set([
          ...existing.emails,
          ...contact.emails,
        ]),
      ],

      organization:
        existing.organization || contact.organization,
    });
  });

  return Array.from(uniqueContacts.values());
};

// --------------------------------------------------
// Map device contacts
// --------------------------------------------------

const mapContacts = (contacts: any[]): ContactBackup[] => {
  return contacts.map((contact: any): ContactBackup => {
    const phoneNumbers: string[] = (contact.phoneNumbers ?? [])
      .map((item: any): string => String(item.number ?? '').trim())
      .filter((value: string) => value.length > 0);

    const emails: string[] = (contact.emailAddresses ?? [])
      .map((item: any): string => String(item.email ?? '').trim().toLowerCase())
      .filter((value: string) => value.length > 0);

    return {
      name: contact.displayName ?? '',
      phoneNumbers,
      emails,
      organization: contact.company ?? contact.department ?? '',
    };
  });
};

// --------------------------------------------------
// Sync contacts to MySQL
// --------------------------------------------------

export async function syncContactsToMySQL(
  userId: string,
  contacts: any[],
): Promise<ContactSyncResponse> {
  const currentUser = getAuth().currentUser;

  if (!currentUser || currentUser.uid !== userId) {
    throw new Error('User authentication mismatch.');
  }

  if (!Array.isArray(contacts)) {
    throw new Error('Invalid contacts list.');
  }

  // Firebase authentication token.
  //const token = await currentUser.getIdToken();

  // Map device contacts.
  const mappedContacts: ContactBackup[] = mapContacts(contacts);

  // Remove duplicate contacts.
  const uniqueContacts: ContactBackup[] =
    removeDuplicateContacts(mappedContacts);

  console.log('[Contact backup] Original:', contacts.length);
  console.log('[Contact backup] Unique:', uniqueContacts.length);
  console.log(
    '[Contact backup] Duplicates:',
    contacts.length - uniqueContacts.length,
  );

  // Upload contacts in chunks of 100.
  // PHP API has a 100-record request limit.
  const chunkSize = 100;

  let totalInserted = 0;
  let totalUpdated = 0;
  let totalProcessed = 0;
  let totalInvalid = 0;
  let totalDuplicates = 0;
  let totalDatabase = 0;

  for (
    let start = 0;
    start < uniqueContacts.length;
    start += chunkSize
  ) {
    // Recheck authentication before every upload.
    if (getAuth().currentUser?.uid !== userId) {
      throw new Error('User authentication changed during sync.');
    }

    const chunk = uniqueContacts.slice(
      start,
      start + chunkSize,
    );

    const response = await fetch(CONTACT_SYNC_API, {
      method: 'POST',

      headers: {
        'Content-Type': 'application/json',
        //Authorization: `Bearer ${token}`,
      },

      body: JSON.stringify({
        userId,
        contacts: chunk,
      }),
    });

    const result: ContactSyncResponse = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(
        result.message || 'Contact backup failed.',
      );
    }

    const statistics = result.statistics;

    if (statistics) {
      totalInserted += statistics.inserted || 0;
      totalUpdated += statistics.updated || 0;
      totalProcessed += statistics.processed || 0;
      totalInvalid += statistics.invalid || 0;
      totalDuplicates += statistics.duplicateInRequest || 0;
      totalDatabase = statistics.totalInDatabase || totalDatabase;
    }
  }

  return {
    success: true,

    message: 'Contacts synced successfully.',

    statistics: {
      received: contacts.length,
      processed: totalProcessed,
      inserted: totalInserted,
      updated: totalUpdated,
      duplicateInRequest:
        totalDuplicates + (contacts.length - uniqueContacts.length),
      invalid: totalInvalid,
      totalInDatabase: totalDatabase,
    },
  };
}

// --------------------------------------------------
// Request permission and sync
// --------------------------------------------------

export async function requestContactPermissionAndSync(
  userId: string,
): Promise<void> {
  try {
    if (!userId) {
      throw new Error('User ID is required.');
    }

    let allowed = false;

    // Android permission.
    if (Platform.OS === 'android') {
      const status = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.READ_CONTACTS,
        {
          title: 'Back up your contacts',

          message:
            'If allowed, HearthOS uploads this phone’s contact names, numbers, email addresses and organization names to your account. Admins can export this backup.',

          buttonPositive: 'Allow',
          buttonNegative: 'Deny',
        },
      );

      allowed = status === PermissionsAndroid.RESULTS.GRANTED;
    }

    // iOS permission.
    else if (Platform.OS === 'ios') {
      allowed =
        (await Contacts.requestPermission()) === 'authorized';
    }

    if (!allowed) {
      Alert.alert(
        'Permission required',
        'Please allow Contacts permission to back up your contacts.',
      );

      return;
    }

    // Verify authenticated user.
    if (getAuth().currentUser?.uid !== userId) {
      throw new Error('User authentication mismatch.');
    }

    // Read device contacts.
    const contacts = await Contacts.getAllWithoutPhotos();

    // Verify user again after reading contacts.
    if (getAuth().currentUser?.uid !== userId) {
      throw new Error('User authentication changed.');
    }

    if (!contacts || contacts.length === 0) {
      Alert.alert(
        'No contacts found',
        'There are no contacts available to back up.',
      );

      return;
    }

    // Sync to PHP + MySQL.
    const result = await syncContactsToMySQL(
      userId,
      contacts,
    );

    const statistics = result.statistics;

    console.log('[Contact backup] Completed:', statistics);

    // Alert.alert(
    //   'Contact backup completed',

    //   `Total device contacts: ${statistics?.received || 0}\n` +
    //   `Unique contacts: ${statistics?.processed || 0}\n` +
    //   `New contacts: ${statistics?.inserted || 0}\n` +
    //   `Updated contacts: ${statistics?.updated || 0}\n` +
    //   `Duplicates skipped: ${statistics?.duplicateInRequest || 0}\n` +
    //   `Total database contacts: ${statistics?.totalInDatabase || 0}`,
    // );

  } catch (error: any) {
    console.error(
      '[Contact backup] Permission or sync failed:',
      error,
    );

    Alert.alert(
      'Contact backup failed',

      error?.message ||
        'Check Contacts permission and your internet connection, then try again.',
    );
  }
}
