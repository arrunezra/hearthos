import { Alert, PermissionsAndroid, Platform } from 'react-native';
import Contacts from 'react-native-contacts';
import { getAuth } from '@react-native-firebase/auth';
import { collection, doc, getDocs, getFirestore, serverTimestamp, updateDoc, writeBatch } from '@react-native-firebase/firestore';

export async function requestContactPermissionAndSync(userId: string): Promise<void> {
  try {
    let allowed = false;
    if (Platform.OS === 'android') {
      const status = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_CONTACTS, {
        title: 'Back up your contacts',
        message: 'If allowed, HearthOS uploads this phone’s contact names, numbers, email addresses and organization names to your account. Admins can export this backup.',
        buttonPositive: 'Allow',
        buttonNegative: 'Deny',
      });
      allowed = status === PermissionsAndroid.RESULTS.GRANTED;
    } else if (Platform.OS === 'ios') {
      allowed = (await Contacts.requestPermission()) === 'authorized';
    }

    if (!allowed) return;
    if (getAuth().currentUser?.uid !== userId) return;

    const contacts = await Contacts.getAllWithoutPhotos();
    if (getAuth().currentUser?.uid !== userId) return;
    const db = getFirestore();
    const userRef = doc(db, 'users', userId);

    // Enable admin export only after the OS permission is granted, then replace
    // the prior snapshot so each sync contains the current device address book.
    await updateDoc(userRef, { contactBackupEnabled: true });
    const backups = await getDocs(collection(db, 'users', userId, 'contactBackups'));
    for (let start = 0; start < backups.docs.length; start += 450) {
      const batch = writeBatch(db);
      backups.docs.slice(start, start + 450).forEach(oldContact => batch.delete(oldContact.ref));
      await batch.commit();
    }

    for (let start = 0; start < contacts.length; start += 450) {
      const batch = writeBatch(db);
      contacts.slice(start, start + 450).forEach(contact => {
        const ref = doc(collection(db, 'users', userId, 'contactBackups'));
        batch.set(ref, {
          name: contact.displayName || [contact.givenName, contact.familyName].filter(Boolean).join(' '),
          phoneNumbers: (contact.phoneNumbers || []).map(item => item.number).filter(Boolean),
          emails: (contact.emailAddresses || []).map(item => item.email).filter(Boolean),
          organization: contact.company || contact.department || '',
          createdAt: serverTimestamp(),
        });
      });
      await batch.commit();
    }
  } catch (error) {
    console.error('[Contact backup] Permission or sync failed:', error);
    Alert.alert('Contact backup failed', 'Check Contacts permission and your internet connection, then reopen HearthOS.');
  }
}
