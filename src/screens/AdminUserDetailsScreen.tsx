import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Linking, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { getAuth } from '@react-native-firebase/auth';
import { collection, doc, getFirestore, onSnapshot, updateDoc } from '@react-native-firebase/firestore';
import { ChevronDown, ChevronUp, ExternalLink, UserRound } from 'lucide-react-native';
import ScreenContainer from '../components/ScreenContainer';

type UserRow = { id: string; data: Record<string, any> };

const fieldLabel = (key: string) =>
  key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());

const isWebUrl = (value: string) => /^https?:\/\//i.test(value);

function displayValue(value: any): string {
  if (value == null) return '—';
  if (typeof value?.toDate === 'function') return value.toDate().toLocaleString();
  if (typeof value === 'object') {
    try { return JSON.stringify(value); } catch { return String(value); }
  }
  return String(value);
}

export default function AdminUserDetailsScreen() {
  const uid = getAuth().currentUser?.uid;
  const db = getFirestore();
  const [admin, setAdmin] = useState<boolean | null>(null);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [saving, setSaving] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!uid) { setAdmin(false); return; }
    return onSnapshot(doc(db, 'users', uid), snapshot => {
      setAdmin(snapshot.data()?.role === 'admin');
    }, () => setAdmin(false));
  }, [db, uid]);

  useEffect(() => {
    if (admin !== true) return;
    setLoading(true);
    return onSnapshot(collection(db, 'users'), snapshot => {
      const rows = snapshot.docs.map(item => ({ id: item.id, data: item.data() }));
      rows.sort((a, b) => String(a.data.displayName || a.id).localeCompare(String(b.data.displayName || b.id)));
      setUsers(rows);
      setError('');
      setLoading(false);
    }, err => {
      setError(err.message || 'Could not load users.');
      setLoading(false);
    });
  }, [admin, db]);

  const changeBoolean = async (id: string, key: string, value: boolean) => {
    const pendingKey = JSON.stringify([id, key]);
    if (!admin || saving.has(pendingKey)) return;
    setSaving(current => new Set(current).add(pendingKey));
    try {
      await updateDoc(doc(db, 'users', id), { [key]: value });
    } catch (err: any) {
      Alert.alert('Could not update field', err?.message || 'Please try again.');
    } finally {
      setSaving(current => {
        const next = new Set(current);
        next.delete(pendingKey);
        return next;
      });
    }
  };

  const openUrl = async (url: string) => {
    try { await Linking.openURL(url); }
    catch { Alert.alert('Could not open link'); }
  };

  return (
    <ScreenContainer headerTitle="User Details" headerTheme="green" scrollable={false} showRightIcon={false}>
      {admin === null || (admin && loading) ? <ActivityIndicator color="#059669" /> :
        !admin ? <Text>Admin access required.</Text> :
        error ? <Text>{error}</Text> :
        <FlatList
          data={users}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={<Text style={styles.muted}>No users found.</Text>}
          renderItem={({ item }) => {
            const isOpen = expanded === item.id;
            return <View style={styles.card}>
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: isOpen }}
                onPress={() => setExpanded(isOpen ? null : item.id)} style={styles.header}>
                <View style={styles.avatar}><UserRound color="#047857" size={20} /></View>
                <Text style={styles.name}>{item.data.displayName || item.id}</Text>
                {isOpen ? <ChevronUp color="#047857" size={20} /> : <ChevronDown color="#047857" size={20} />}
              </Pressable>
              {isOpen && Object.entries(item.data).map(([key, value]) => (
                <View key={key} style={styles.field}>
                  <Text style={styles.label}>{fieldLabel(key)}</Text>
                  {typeof value === 'boolean' ? <Switch
                    accessibilityLabel={fieldLabel(key)}
                    value={value}
                    disabled={saving.has(JSON.stringify([item.id, key]))}
                    onValueChange={next => void changeBoolean(item.id, key, next)}
                    trackColor={{ false: '#CBD5E1', true: '#A7F3D0' }}
                    thumbColor={value ? '#059669' : '#94A3B8'}
                  /> : typeof value === 'string' && isWebUrl(value) ?
                    <Pressable accessibilityRole="link" onPress={() => void openUrl(value)} style={styles.link}>
                      <Text style={styles.linkText}>{value}</Text><ExternalLink color="#047857" size={16} />
                    </Pressable> : <Text selectable style={styles.value}>{displayValue(value)}</Text>}
                </View>
              ))}
            </View>;
          }}
        />}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  list: { paddingBottom: 24, gap: 10 },
  card: { backgroundColor: '#F8FAFC', borderRadius: 14, padding: 14 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { backgroundColor: '#D1FAE5', padding: 9, borderRadius: 20 },
  name: { flex: 1, fontSize: 16, fontWeight: '700', color: '#0F172A' },
  field: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#CBD5E1', paddingVertical: 10, gap: 5, marginTop: 4 },
  label: { color: '#475569', fontSize: 13, fontWeight: '600' },
  value: { color: '#0F172A', fontSize: 15 },
  muted: { color: '#64748B', padding: 12 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  linkText: { color: '#047857', fontSize: 14, flex: 1, textDecorationLine: 'underline' },
});
