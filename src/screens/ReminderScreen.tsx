import React, { useEffect, useState } from 'react';
import { Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import notifee from '@notifee/react-native';
import { getAuth } from '@react-native-firebase/auth';
import { Bell, CalendarDays, ChevronRight, Trash2 } from 'lucide-react-native';
import ScreenContainer from '@/src/components/ScreenContainer';
import { cancelReminder, deleteReminder, loadReminders, Reminder, saveReminder, scheduleReminder } from '@/src/services/ReminderService';

const pad = (n: number) => String(n).padStart(2, '0');
const dayStart = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const nextMinute = () => new Date((Math.floor(Date.now() / 60000) + 1) * 60000);
const hour12 = (date: Date) => pad(date.getHours() % 12 || 12);
const periodOf = (date: Date): 'AM' | 'PM' => date.getHours() < 12 ? 'AM' : 'PM';
const timeLabel = (date: Date) => `${hour12(date)}:${pad(date.getMinutes())} ${periodOf(date)}`;
const dateLabel = (date: Date) => date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export default function ReminderScreen() {
  const owner = getAuth().currentUser?.uid || 'guest';
  const [items, setItems] = useState<Reminder[]>([]);
  const [reason, setReason] = useState('');
  const [reasonHeight, setReasonHeight] = useState(46);
  const [selectedReminder, setSelectedReminder] = useState<Reminder | null>(null);
  const [day, setDay] = useState(() => dayStart(nextMinute()));
  const [month, setMonth] = useState(() => dayStart(nextMinute()));
  const [hour, setHour] = useState(() => hour12(nextMinute()));
  const [minute, setMinute] = useState(() => pad(nextMinute().getMinutes()));
  const [period, setPeriod] = useState<'AM' | 'PM'>(() => periodOf(nextMinute()));
  const [calendar, setCalendar] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    setReady(false);
    setItems([]);
    if (owner === 'guest') return () => { active = false; };
    void loadReminders(owner).then(data => { if (active) { setItems(data); setReady(true); } })
      .catch(error => { if (active) Alert.alert('Could not load reminders', error?.message); });
    return () => { active = false; };
  }, [owner]);

  const add = async () => {
    if (busy || !ready) return;
    const h = Number(hour), m = Number(minute);
    if (!reason.trim()) { Alert.alert('Enter a reason'); return; }
    if (!/^\d{1,2}$/.test(hour) || !/^\d{1,2}$/.test(minute) || h < 1 || h > 12 || m > 59) {
      Alert.alert('Invalid time', 'Enter an hour from 1 to 12 and minutes from 00 to 59.'); return;
    }
    const hour24 = (h % 12) + (period === 'PM' ? 12 : 0);
    const timestamp = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour24, m).getTime();
    if (timestamp <= Date.now()) { Alert.alert('Choose a future date and time'); return; }
    const item: Reminder = { id: `reminder-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, reason: reason.trim(), timestamp };
    setBusy(true);
    try {
      await scheduleReminder(item);
      const updated = [...items, item].sort((a, b) => a.timestamp - b.timestamp);
      try { await saveReminder(owner, item); }
      catch (error) { await cancelReminder(item.id); throw error; }
      setItems(updated);
      setReason('');
      setReasonHeight(46);
      const next = nextMinute();
      setDay(dayStart(next)); setHour(hour12(next)); setMinute(pad(next.getMinutes())); setPeriod(periodOf(next));
      Alert.alert('Reminder saved', 'A sound notification is scheduled for the selected time.');
    } catch (error: any) {
      const message = error?.message || 'Please try again.';
      if (Platform.OS === 'android' && message.includes('Alarms & reminders')) {
        Alert.alert('Allow exact alarms', message, [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Open settings', onPress: () => { void notifee.openAlarmPermissionSettings(); } },
        ]);
      } else Alert.alert('Could not save reminder', message);
    } finally { setBusy(false); }
  };

  const remove = (item: Reminder) => Alert.alert('Delete reminder?', item.reason, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => {
      void (async () => {
        if (busy) return;
        setBusy(true);
        try {
          await deleteReminder(owner, item.id);
          const updated = items.filter(value => value.id !== item.id);
          setItems(updated);
          await cancelReminder(item.id);
        } catch { Alert.alert('Could not delete reminder', 'Please try again.'); }
        finally { setBusy(false); }
      })();
    } },
  ]);

  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const changeMonth = (delta: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + delta, 1));

  return (
    <ScreenContainer showHeader headerTitle="Reminder" headerTheme="green" showBackButton={false} showRightIcon={false} backgroundColor="#022C22" scrollable={false}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <View style={styles.heading}><Bell color="#6EE7B7" size={22} /><Text style={styles.title}>New reminder</Text></View>
          <Text style={styles.label}>Reason</Text>
          <TextInput
            accessibilityLabel="Reminder reason"
            value={reason} onChangeText={setReason} placeholder="What should I remember?"
            placeholderTextColor="#94A3B8" maxLength={200} multiline
            scrollEnabled={reasonHeight >= 180}
            onContentSizeChange={event => setReasonHeight(Math.min(180, Math.max(46, Math.ceil(event.nativeEvent.contentSize.height))))}
            style={[styles.input, styles.reasonInput, { height: reasonHeight }]}
          />
          <Text style={styles.label}>Date</Text>
          <Pressable style={styles.inputRow} onPress={() => { setMonth(new Date(day.getFullYear(), day.getMonth(), 1)); setCalendar(true); }}>
            <Text style={styles.value}>{dateLabel(day)}</Text><CalendarDays color="#6EE7B7" size={20} />
          </Pressable>
          <Text style={styles.label}>Time</Text>
          <View style={styles.timeRow}>
            <TextInput accessibilityLabel="Hour" value={hour} onChangeText={setHour} keyboardType="number-pad" maxLength={2} style={[styles.input, styles.timeInput]} />
            <Text style={styles.value}>:</Text>
            <TextInput accessibilityLabel="Minute" value={minute} onChangeText={setMinute} keyboardType="number-pad" maxLength={2} style={[styles.input, styles.timeInput]} />
            <View style={styles.periodRow}>
              {(['AM', 'PM'] as const).map(value => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: period === value }} onPress={() => setPeriod(value)} style={[styles.periodButton, period === value && styles.chosenPeriod]}>
                <Text style={styles.value}>{value}</Text>
              </Pressable>)}
            </View>
          </View>
          <Pressable disabled={busy || !ready} onPress={() => void add()} style={[styles.save, (busy || !ready) && { opacity: 0.55 }]}>
            <Text style={styles.saveText}>Set reminder</Text>
          </Pressable>
        </View>
        <Text style={styles.title}>Your reminders</Text>
        {!items.length && ready && <Text style={styles.label}>No reminders yet.</Text>}
        {owner === 'guest' && <Text style={styles.label}>Sign in to save reminders.</Text>}
        {items.map(item => <View key={item.id} style={styles.item}>
          <Pressable accessibilityRole="button" accessibilityLabel={`View reminder: ${item.reason}`} onPress={() => setSelectedReminder(item)} style={styles.itemContent}>
            <Text style={styles.value} numberOfLines={2}>{item.reason}</Text>
            <Text style={styles.label}>{dateLabel(new Date(item.timestamp))} · {timeLabel(new Date(item.timestamp))}{item.timestamp <= Date.now() ? ' · Due' : ''}</Text>
          </Pressable>
          <Pressable accessibilityLabel="View reminder details" onPress={() => setSelectedReminder(item)} style={{ padding: 8 }}><ChevronRight color="#6EE7B7" size={20} /></Pressable>
          <Pressable accessibilityLabel="Delete reminder" disabled={busy} onPress={() => remove(item)} style={{ padding: 10 }}><Trash2 color="#FDA4AF" size={20} /></Pressable>
        </View>)}
      </ScrollView>
      <Modal visible={!!selectedReminder} transparent animationType="fade" onRequestClose={() => setSelectedReminder(null)}>
        <View style={styles.overlay}>
          {selectedReminder && <View style={styles.detailCard}>
            <View style={styles.heading}><Bell color="#6EE7B7" size={22} /><Text style={styles.title}>Reminder details</Text></View>
            <ScrollView style={styles.detailScroll} contentContainerStyle={styles.detailContent}>
              <Text style={styles.label}>Reason</Text>
              <Text selectable style={styles.detailReason}>{selectedReminder.reason}</Text>
              <Text style={styles.label}>Date</Text>
              <Text style={styles.value}>{dateLabel(new Date(selectedReminder.timestamp))}</Text>
              <Text style={styles.label}>Time</Text>
              <Text style={styles.value}>{timeLabel(new Date(selectedReminder.timestamp))}</Text>
              <Text style={styles.label}>Status</Text>
              <Text style={styles.value}>{selectedReminder.timestamp <= Date.now() ? 'Due' : 'Upcoming'}</Text>
            </ScrollView>
            <Pressable accessibilityRole="button" onPress={() => setSelectedReminder(null)} style={styles.save}>
              <Text style={styles.saveText}>Close</Text>
            </Pressable>
          </View>}
        </View>
      </Modal>
      <Modal visible={calendar} transparent animationType="fade" onRequestClose={() => setCalendar(false)}>
        <View style={styles.overlay}><View style={styles.calendar}>
          <View style={styles.monthRow}>
            <Pressable onPress={() => changeMonth(-1)} style={styles.arrow}><Text style={styles.value}>‹</Text></Pressable>
            <Text style={styles.title}>{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</Text>
            <Pressable onPress={() => changeMonth(1)} style={styles.arrow}><Text style={styles.value}>›</Text></Pressable>
          </View>
          <View style={styles.grid}>
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((label, i) => <Text key={i} style={styles.cell}>{label}</Text>)}
            {Array.from({ length: first.getDay() }, (_, i) => <View key={`blank-${i}`} style={styles.cell} />)}
            {Array.from({ length: days }, (_, i) => {
              const date = new Date(month.getFullYear(), month.getMonth(), i + 1);
              const past = date < dayStart(new Date());
              return <Pressable key={i} disabled={past} style={[styles.cell, date.getTime() === day.getTime() && styles.chosen]} onPress={() => { setDay(date); setCalendar(false); }}>
                <Text style={{ color: past ? '#64748B' : 'white' }}>{i + 1}</Text>
              </Pressable>;
            })}
          </View>
          <Pressable onPress={() => setCalendar(false)} style={styles.arrow}><Text style={styles.value}>Cancel</Text></Pressable>
        </View></View>
      </Modal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  card: { backgroundColor: '#064E3B', borderRadius: 18, padding: 16, gap: 10 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  title: { color: 'white', fontSize: 19, fontWeight: '700' },
  label: { color: '#A7F3D0', fontSize: 13, marginTop: 3 },
  input: { backgroundColor: '#022C22', borderRadius: 10, paddingHorizontal: 12, minHeight: 46, color: 'white', fontSize: 16 },
  reasonInput: { textAlignVertical: 'top', paddingTop: 12, paddingBottom: 10 },
  inputRow: { backgroundColor: '#022C22', borderRadius: 10, padding: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  value: { color: 'white', fontSize: 16 },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  timeInput: { width: 64, textAlign: 'center' },
  periodRow: { flexDirection: 'row', backgroundColor: '#022C22', borderRadius: 10, padding: 3 },
  periodButton: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8 },
  chosenPeriod: { backgroundColor: '#059669' },
  save: { backgroundColor: '#059669', borderRadius: 12, padding: 13, alignItems: 'center', marginTop: 4 },
  saveText: { color: 'white', fontWeight: '700', fontSize: 16 },
  item: { backgroundColor: '#064E3B', borderRadius: 14, padding: 14, flexDirection: 'row', alignItems: 'center' },
  itemContent: { flex: 1 },
  detailCard: { backgroundColor: '#064E3B', borderRadius: 18, padding: 18, maxHeight: '80%', gap: 12 },
  detailScroll: { flexGrow: 0 },
  detailContent: { gap: 8 },
  detailReason: { color: 'white', fontSize: 17, lineHeight: 25, backgroundColor: '#022C22', borderRadius: 10, padding: 12 },
  overlay: { flex: 1, backgroundColor: '#0009', justifyContent: 'center', padding: 22 },
  calendar: { backgroundColor: '#064E3B', borderRadius: 18, padding: 16 },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  arrow: { padding: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginVertical: 12 },
  cell: { width: '14.2857%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center', color: '#A7F3D0' },
  chosen: { backgroundColor: '#059669', borderRadius: 30 },
});
