import React, { useCallback, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    ScrollView,
    StyleSheet,
    Switch,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import {
    DAILY_WATER_GOAL_ML,
    emptyWaterTrackerData,
    getWaterNotificationPreference,
    getLocalDateKey,
    loadWaterTrackerData,
    saveWaterTrackerData,
    setWaterNotificationPreference,
    type WaterIntakeEntry,
    type WaterTrackerData,
} from '../services/WaterTrackerService';

const QUICK_ADD_AMOUNTS = [250, 500, 1000];

function getTodayEntries(data: WaterTrackerData): WaterIntakeEntry[] {
    return data.records[getLocalDateKey()] ?? [];
}

function getAmountForDay(data: WaterTrackerData, date: Date): number {
    return (data.records[getLocalDateKey(date)] ?? [])
        .reduce((sum, entry) => sum + entry.amountMl, 0);
}

function formatAmount(amountMl: number): string {
    return amountMl >= 1000 && amountMl % 1000 === 0
        ? `${amountMl / 1000} L`
        : `${amountMl.toLocaleString()} ml`;
}

function getLastSevenDays(data: WaterTrackerData) {
    return Array.from({ length: 7 }, (_, index) => {
        const date = new Date();
        date.setHours(0, 0, 0, 0);
        date.setDate(date.getDate() - (6 - index));

        return {
            key: getLocalDateKey(date),
            label: date.toLocaleDateString(undefined, { weekday: 'short' }),
            amountMl: getAmountForDay(data, date),
            isToday: index === 6,
        };
    });
}

export default function WaterTrackerScreen() {
    const [tracker, setTracker] = useState<WaterTrackerData>(emptyWaterTrackerData);
    const [loading, setLoading] = useState(true);
    const [customAmount, setCustomAmount] = useState('');
    const [waterReminderEnabled, setWaterReminderEnabled] = useState(false);
    const trackerRef = useRef(tracker);
    const pendingSaveRef = useRef<Promise<void>>(Promise.resolve());

    const persistTracker = useCallback((next: WaterTrackerData) => {
        trackerRef.current = next;
        setTracker(next);
        pendingSaveRef.current = pendingSaveRef.current
            .catch(() => undefined)
            .then(() => saveWaterTrackerData(next));
        return pendingSaveRef.current;
    }, []);

    useFocusEffect(
        useCallback(() => {
            let active = true;

            const load = async () => {
                try {
                    const [saved, reminderEnabled] = await Promise.all([
                        loadWaterTrackerData(),
                        getWaterNotificationPreference(),
                    ]);
                    if (!active) return;

                    trackerRef.current = saved;
                    setTracker(saved);
                    setWaterReminderEnabled(reminderEnabled);
                } catch {
                    if (active) {
                        Alert.alert('Could not load water tracker', 'Please reopen this screen and try again.');
                    }
                } finally {
                    if (active) setLoading(false);
                }
            };

            load();
            return () => {
                active = false;
            };
        }, [persistTracker]),
    );

    const addWater = useCallback(async (amountMl: number) => {
        if (!Number.isFinite(amountMl) || amountMl <= 0 || amountMl > 5000) {
            Alert.alert('Check the amount', 'Enter an amount from 1 to 5,000 ml.');
            return;
        }

        const dateKey = getLocalDateKey();
        const entry: WaterIntakeEntry = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            amountMl,
            timestamp: Date.now(),
        };
        const current = trackerRef.current;
        const next: WaterTrackerData = {
            ...current,
            records: {
                ...current.records,
                [dateKey]: [...(current.records[dateKey] ?? []), entry],
            },
        };

        try {
            await persistTracker(next);
        } catch {
            Alert.alert('Could not save water intake', 'Please try logging that amount again.');
        }
    }, [persistTracker]);

    const handleReminderToggle = useCallback(async (enabled: boolean) => {
        try {
            const saved = await setWaterNotificationPreference(enabled);
            if (!saved) {
                Alert.alert(
                    'Notifications are off',
                    'Allow notifications for HearthOS in device settings to receive hourly water reminders.',
                );
                return;
            }
            setWaterReminderEnabled(enabled);
        } catch {
            Alert.alert('Could not set the reminder', 'Please try again.');
        }
    }, []);

    const todayEntries = getTodayEntries(tracker);
    const todayTotalMl = todayEntries.reduce((sum, entry) => sum + entry.amountMl, 0);
    const progress = Math.min(todayTotalMl / DAILY_WATER_GOAL_ML, 1);
    const remainingMl = Math.max(DAILY_WATER_GOAL_ML - todayTotalMl, 0);
    const recentEntries = [...todayEntries].reverse().slice(0, 5);
    const lastSevenDays = getLastSevenDays(tracker);

    if (loading) {
        return (
            <View style={styles.loading}>
                <ActivityIndicator size="large" color="#34D399" />
            </View>
        );
    }

    return (
        <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
            <View style={styles.header}>
                <Text style={styles.eyebrow}>YOUR DAILY HYDRATION</Text>
                <Text style={styles.title}>Water Tracker</Text>
                <Text style={styles.subtitle}>A little water, one glass at a time.</Text>
            </View>

            <View style={styles.goalCard}>
                <View style={styles.goalHeader}>
                    <View>
                        <Text style={styles.cardLabel}>TODAY'S GOAL</Text>
                        <Text style={styles.goalValue}>5.0 L</Text>
                    </View>
                    <View style={styles.progressBadge}>
                        <Text style={styles.progressBadgeText}>{Math.round(progress * 100)}%</Text>
                    </View>
                </View>

                <View style={styles.progressTrack}>
                    <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
                </View>

                <View style={styles.totalRow}>
                    <Text style={styles.totalValue}>{formatAmount(todayTotalMl)}</Text>
                    <Text style={styles.remainingText}>
                        {remainingMl > 0 ? `${formatAmount(remainingMl)} left` : 'Goal reached!'}
                    </Text>
                </View>
            </View>

            <View style={styles.section}>
                <Text style={styles.sectionTitle}>Log water</Text>
                <Text style={styles.sectionHint}>Choose an amount to add to today's total.</Text>
                <View style={styles.quickAddRow}>
                    {QUICK_ADD_AMOUNTS.map(amount => (
                        <TouchableOpacity
                            key={amount}
                            accessibilityRole="button"
                            accessibilityLabel={`Add ${amount} millilitres of water`}
                            style={styles.quickAddButton}
                            onPress={() => addWater(amount)}
                        >
                            <Text style={styles.quickAddPlus}>+</Text>
                            <Text style={styles.quickAddAmount}>{formatAmount(amount)}</Text>
                        </TouchableOpacity>
                    ))}
                </View>

                <View style={styles.customRow}>
                    <TextInput
                        accessibilityLabel="Custom water amount in millilitres"
                        style={styles.customInput}
                        value={customAmount}
                        onChangeText={value => setCustomAmount(value.replace(/[^0-9]/g, ''))}
                        keyboardType="number-pad"
                        placeholder="Custom amount in ml"
                        placeholderTextColor="#94A3B8"
                        maxLength={4}
                    />
                    <TouchableOpacity
                        accessibilityRole="button"
                        style={[styles.addButton, !customAmount && styles.addButtonDisabled]}
                        disabled={!customAmount}
                        onPress={async () => {
                            await addWater(Number(customAmount));
                            setCustomAmount('');
                        }}
                    >
                        <Text style={styles.addButtonText}>Add</Text>
                    </TouchableOpacity>
                </View>
            </View>

            <View style={styles.reminderCard}>
                <View style={styles.reminderCopy}>
                    <Text style={styles.reminderTitle}>Hourly water reminder</Text>
                    <Text style={styles.reminderHint}>
                        {waterReminderEnabled
                            ? 'A reminder will arrive every hour.'
                            : 'Get a “Drink more water” notification every hour.'}
                    </Text>
                </View>
                <Switch
                    accessibilityLabel="Hourly water reminder"
                    value={waterReminderEnabled}
                    onValueChange={handleReminderToggle}
                    trackColor={{ false: '#475569', true: '#059669' }}
                    thumbColor={waterReminderEnabled ? '#D1FAE5' : '#E2E8F0'}
                />
            </View>

            <View style={styles.section}>
                <Text style={styles.sectionTitle}>Last 7 days</Text>
                <View style={styles.historyCard}>
                    {lastSevenDays.map(day => {
                        const height = Math.max(6, Math.round(72 * Math.min(day.amountMl / DAILY_WATER_GOAL_ML, 1)));
                        return (
                            <View key={day.key} style={styles.dayColumn}>
                                <Text style={styles.dayAmount}>
                                    {day.amountMl > 0 ? `${(day.amountMl / 1000).toFixed(day.amountMl % 1000 ? 1 : 0)}L` : '—'}
                                </Text>
                                <View style={styles.dayBarTrack}>
                                    <View
                                        style={[
                                            styles.dayBar,
                                            { height },
                                            day.amountMl >= DAILY_WATER_GOAL_ML && styles.dayBarComplete,
                                        ]}
                                    />
                                </View>
                                <Text style={[styles.dayLabel, day.isToday && styles.todayLabel]}>{day.isToday ? 'Today' : day.label}</Text>
                            </View>
                        );
                    })}
                </View>
            </View>

            <View style={styles.section}>
                <Text style={styles.sectionTitle}>Today's entries</Text>
                {recentEntries.length === 0 ? (
                    <Text style={styles.emptyText}>Your water entries will appear here.</Text>
                ) : (
                    <View style={styles.entriesCard}>
                        {recentEntries.map(entry => (
                            <View key={entry.id} style={styles.entryRow}>
                                <Text style={styles.entryAmount}>+{formatAmount(entry.amountMl)}</Text>
                                <Text style={styles.entryTime}>
                                    {new Date(entry.timestamp).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                                </Text>
                            </View>
                        ))}
                        {todayEntries.length > recentEntries.length && (
                            <Text style={styles.moreEntries}>
                                And {todayEntries.length - recentEntries.length} earlier {todayEntries.length - recentEntries.length === 1 ? 'entry' : 'entries'}
                            </Text>
                        )}
                    </View>
                )}
            </View>

            <Text style={styles.storageHint}>Your daily totals are saved on this device.</Text>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: '#062D23' },
    content: { padding: 20, paddingBottom: 36, gap: 18 },
    loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#062D23' },
    header: { paddingTop: 8, paddingBottom: 4 },
    eyebrow: { color: '#6EE7B7', fontSize: 11, fontWeight: '800', letterSpacing: 1.6 },
    title: { color: '#F8FAFC', fontSize: 28, fontWeight: '800', marginTop: 6 },
    subtitle: { color: '#A7C8BA', fontSize: 14, marginTop: 5 },
    goalCard: { backgroundColor: '#0B3D31', borderRadius: 22, padding: 20, borderWidth: 1, borderColor: '#155443' },
    goalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    cardLabel: { color: '#A7C8BA', fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
    goalValue: { color: '#FFFFFF', fontSize: 34, fontWeight: '800', marginTop: 4 },
    progressBadge: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: '#064E3B' },
    progressBadgeText: { color: '#A7F3D0', fontSize: 14, fontWeight: '800' },
    progressTrack: { height: 12, backgroundColor: '#164D3D', borderRadius: 8, overflow: 'hidden', marginTop: 20 },
    progressFill: { height: '100%', backgroundColor: '#34D399', borderRadius: 8 },
    totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 },
    totalValue: { color: '#FFFFFF', fontSize: 19, fontWeight: '700' },
    remainingText: { color: '#A7C8BA', fontSize: 13, fontWeight: '600' },
    section: { gap: 10 },
    sectionTitle: { color: '#F8FAFC', fontSize: 18, fontWeight: '800' },
    sectionHint: { color: '#A7C8BA', fontSize: 13, marginTop: -5 },
    quickAddRow: { flexDirection: 'row', gap: 9 },
    quickAddButton: { flex: 1, minHeight: 76, backgroundColor: '#0B3D31', borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#155443' },
    quickAddPlus: { color: '#6EE7B7', fontSize: 20, fontWeight: '700' },
    quickAddAmount: { color: '#F8FAFC', fontSize: 14, fontWeight: '700', marginTop: 2 },
    customRow: { flexDirection: 'row', gap: 9 },
    customInput: { flex: 1, height: 48, backgroundColor: '#FFFFFF', borderRadius: 13, paddingHorizontal: 14, color: '#0F172A', fontSize: 14 },
    addButton: { height: 48, minWidth: 76, alignItems: 'center', justifyContent: 'center', backgroundColor: '#059669', borderRadius: 13, paddingHorizontal: 18 },
    addButtonDisabled: { opacity: 0.5 },
    addButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
    reminderCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#0B3D31', borderRadius: 18, borderWidth: 1, borderColor: '#155443', padding: 16 },
    reminderCopy: { flex: 1, gap: 4 },
    reminderTitle: { color: '#F8FAFC', fontSize: 15, fontWeight: '800' },
    reminderHint: { color: '#A7C8BA', fontSize: 12, lineHeight: 17 },
    historyCard: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: '#0B3D31', borderRadius: 18, borderWidth: 1, borderColor: '#155443', paddingHorizontal: 12, paddingTop: 14, paddingBottom: 12 },
    dayColumn: { alignItems: 'center', justifyContent: 'flex-end', minWidth: 36, gap: 6 },
    dayAmount: { color: '#A7C8BA', fontSize: 10, fontWeight: '700' },
    dayBarTrack: { height: 74, width: 15, backgroundColor: '#164D3D', borderRadius: 8, justifyContent: 'flex-end', overflow: 'hidden' },
    dayBar: { width: '100%', backgroundColor: '#34D399', borderRadius: 8 },
    dayBarComplete: { backgroundColor: '#A3E635' },
    dayLabel: { color: '#A7C8BA', fontSize: 10, fontWeight: '600' },
    todayLabel: { color: '#6EE7B7', fontWeight: '800' },
    entriesCard: { backgroundColor: '#0B3D31', borderRadius: 16, borderWidth: 1, borderColor: '#155443', paddingHorizontal: 15 },
    entryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 13, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#21614D' },
    entryAmount: { color: '#F8FAFC', fontSize: 14, fontWeight: '700' },
    entryTime: { color: '#A7C8BA', fontSize: 13 },
    moreEntries: { color: '#A7C8BA', fontSize: 12, paddingVertical: 11 },
    emptyText: { color: '#A7C8BA', fontSize: 13, paddingVertical: 4 },
    storageHint: { color: '#72978A', textAlign: 'center', fontSize: 11, paddingTop: 2 },
});
