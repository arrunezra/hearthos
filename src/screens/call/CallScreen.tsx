import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StatusBar, StyleSheet, TouchableOpacity, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getFirestore, doc, onSnapshot, serverTimestamp, updateDoc } from '@react-native-firebase/firestore';
import { getAuth } from '@react-native-firebase/auth';
import { RtcSurfaceView, VideoSourceType } from 'react-native-agora';
import { Bluetooth, Mic, MicOff, Phone, PhoneOff, Video, VideoOff, Volume2, VolumeX } from 'lucide-react-native';

import { scale, moderateScale, verticalScale } from '@/src/utils/scaling';
import { Box, Text, Center, HStack } from '@/src/components/HOSGluestackUI';
import GradientView from '@/src/components/GradientView';
import { useAgoraCall } from '@/src/hooks/useAgoraCall';
import { startCallForegroundService, stopCallForegroundService } from '@/src/services/CallForegroundService';

const getAgoraNumericUid = (firebaseUid: string): number => {
    let hash = 0;
    for (let i = 0; i < firebaseUid.length; i++) {
        hash = ((hash << 5) - hash) + firebaseUid.charCodeAt(i);
        hash |= 0;
    }
    return Math.abs(hash) % 4000000000;
};

const formatDuration = (totalSeconds: number) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

// Keep native video views stable while the duration updates independently.
const CallVideo = React.memo(function CallVideo({ uid, local = false, style }: {
    uid: number;
    local?: boolean;
    style: React.ComponentProps<typeof RtcSurfaceView>['style'];
}) {
    const canvas = useMemo(() => ({
        uid,
        sourceType: local ? VideoSourceType.VideoSourceCameraPrimary : VideoSourceType.VideoSourceRemote,
    }), [uid, local]);
    return <RtcSurfaceView canvas={canvas} style={style} />;
});

function CallDuration({ startedAt, video = false }: { startedAt: number | null; video?: boolean }) {
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        if (!startedAt) return;
        setNow(Date.now());
        const interval = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(interval);
    }, [startedAt]);
    const seconds = startedAt ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;
    return <Text numberOfLines={1} style={video ? styles.videoDuration : styles.duration}>{formatDuration(seconds)}</Text>;
}

export default function CallScreen({ route, navigation }: any) {
    const {
        roomId,
        isVideoCall = false,
        isIncoming = false,
        callerId,
        receiverId,
        requireDoubleTap = false,
        callerName: routeCallerName,
        receiverName: routeReceiverName,
    } = route.params || {};
    const insets = useSafeAreaInsets();
    const { width, height } = useWindowDimensions();
    const db = getFirestore();
    const currentUserId = getAuth().currentUser?.uid;

    const [hasAccepted, setHasAccepted] = useState(!isIncoming);
    const [isConnected, setIsConnected] = useState(false);
    const [connectedAtMs, setConnectedAtMs] = useState<number | null>(null);
    const [peerName, setPeerName] = useState<string>(
        isIncoming ? (routeCallerName || 'Incoming caller') : (routeReceiverName || 'HearthOS user'),
    );
    const isNavigatingAway = useRef(false);
    const leaveChannelRef = useRef<() => void>(() => {});

    const localUserStringId = isIncoming ? (receiverId || currentUserId) : (callerId || currentUserId);
    const remoteUserStringId = isIncoming ? callerId : receiverId;
    const localUid = getAgoraNumericUid(localUserStringId || 'guest');

    const finishLocally = useCallback(async () => {
        if (isNavigatingAway.current) return;
        isNavigatingAway.current = true;
        leaveChannelRef.current();
        await stopCallForegroundService(roomId || 'unknown');
        if (navigation.canGoBack()) navigation.goBack();
        else navigation.navigate('MainTabs');
    }, [navigation, roomId]);

    const endCall = useCallback(async (status: 'ended' | 'rejected' = 'ended') => {
        if (isNavigatingAway.current) return;
        isNavigatingAway.current = true;
        leaveChannelRef.current();
        try {
            await updateDoc(doc(db, 'calls', roomId), {
                status,
                endedAt: serverTimestamp(),
            });
        } catch (error) {
            console.warn('[Call] Call record was already closed or could not be updated.', error);
        } finally {
            await stopCallForegroundService(roomId || 'unknown');
            if (navigation.canGoBack()) navigation.goBack();
            else navigation.navigate('MainTabs');
        }
    }, [db, navigation, roomId]);

    const {
        isJoined,
        remoteUid,
        isMuted,
        isVideoDisabled,
        isSpeakerOn,
        isBluetoothOn,
        toggleSpeaker,
        selectAudioRoute,
        toggleMic,
        toggleCamera,
        leaveChannel,
    } = useAgoraCall(roomId || '', localUid, isVideoCall, hasAccepted, () => void endCall('ended'));

    useEffect(() => {
        leaveChannelRef.current = leaveChannel;
    }, [leaveChannel]);

    useEffect(() => {
        if (!roomId) return;
        const unsubscribe = onSnapshot(doc(db, 'calls', roomId), snapshot => {
            if (!snapshot.exists()) {
                void finishLocally();
                return;
            }

            const data = snapshot.data();
            if (data.status === 'ended' || data.status === 'rejected' || data.status === 'missed') {
                void finishLocally();
                return;
            }

            if (isIncoming && data.callerName) setPeerName(data.callerName);
            if (!isIncoming && data.receiverName) setPeerName(data.receiverName);

            if (data.status === 'connected') {
                setIsConnected(true);
                if (isIncoming) setHasAccepted(true);
                const connectedAt = data.connectedAt?.toMillis?.();
                if (typeof connectedAt === 'number') {
                    setConnectedAtMs(connectedAt);
                } else {
                    setConnectedAtMs(previous => previous ?? Date.now());
                }
            }
        }, error => {
            console.error('[Call] Could not follow call status:', error);
        });

        return unsubscribe;
    }, [db, finishLocally, isIncoming, roomId]);

    useEffect(() => {
        if (!isConnected || !roomId) return;
        void startCallForegroundService(roomId, isVideoCall, peerName).catch(error => {
            console.error('[Call] Could not keep the call active while the screen is off:', error);
        });
        return () => {
            void stopCallForegroundService(roomId);
        };
    }, [isConnected, isVideoCall, peerName, roomId]);

    const handleAnswerAction = async () => {
        try {
            await updateDoc(doc(db, 'calls', roomId), {
                status: 'connected',
                connectedAt: serverTimestamp(),
            });
            setHasAccepted(true);
        } catch (error) {
            console.error('[Call] Could not accept incoming call:', error);
            await endCall('ended');
        }
    };

    const callStatus = isConnected
        ? (isJoined ? 'Connected' : 'Joining call…')
        : (isIncoming ? 'Incoming call' : 'Calling…');
    const initials = peerName.trim().split(/\s+/).slice(0, 2).map((part: string) => part[0]?.toUpperCase()).join('') || 'H';

    return (
        <GradientView
            colors={['#031A15', '#064E3B', '#022C22']}
            horizontal={false}
            style={{ flex: 1, backgroundColor: '#022C22' }}
        >
            <StatusBar barStyle="light-content" backgroundColor="#031A15" />

            {isConnected && isVideoCall && remoteUid ? (
                <CallVideo
                    key={`remote-canvas-${remoteUid}`}
                    uid={remoteUid}
                    style={[StyleSheet.absoluteFill, { width, height }]}
                />
            ) : (
                <Center style={styles.callerStage}>
                    <Box style={styles.avatarHalo}>
                        <Center style={styles.avatar}>
                            <Text style={styles.avatarInitials}>{initials}</Text>
                        </Center>
                    </Box>
                    <Text numberOfLines={1} style={styles.peerName}>{peerName}</Text>
                    <Text style={styles.callStatus}>{callStatus}</Text>
                    {isConnected && <CallDuration startedAt={connectedAtMs} />}
                    {isVideoCall && isConnected && !remoteUid && (
                        <Text style={styles.videoWaiting}>Waiting for video…</Text>
                    )}
                </Center>
            )}

            {isConnected && isVideoCall && remoteUid && (
                <Box style={[styles.videoPeerLabel, { top: insets.top + scale(12) }]}>
                    <Text numberOfLines={1} style={styles.videoPeerName}>{peerName}</Text>
                    <CallDuration startedAt={connectedAtMs} video />
                </Box>
            )}

            {hasAccepted && isVideoCall && !isVideoDisabled && (
                <Box style={[styles.pipFrame, { top: insets.top + scale(70) }]}>
                    <CallVideo
                        key="local-preview"
                        uid={0}
                        local
                        style={styles.pipSurface}
                    />
                </Box>
            )}

            <HStack style={[styles.controlTray, { paddingBottom: insets.bottom + verticalScale(18) }]}>
                {!hasAccepted ? (
                    <HStack style={styles.incomingControls}>
                        <CallControl label="Decline" color="#DC3545" onPress={() => void endCall('rejected')}>
                            <PhoneOff color="white" size={moderateScale(24)} />
                        </CallControl>
                        <CallControl
                            label={requireDoubleTap ? 'Double-tap to answer' : 'Answer'}
                            color="#10B981"
                            doubleTap={requireDoubleTap}
                            onPress={() => void handleAnswerAction()}
                        >
                            <Phone color="white" size={moderateScale(24)} />
                        </CallControl>
                    </HStack>
                ) : (
                    <Box style={styles.activeControls}>
                        {Platform.OS === 'android' && (
                            <HStack style={styles.audioRouteSelector}>
                                <AudioRouteButton label="Speaker" active={isSpeakerOn} onPress={() => void selectAudioRoute('speaker')}>
                                    <Volume2 color="white" size={moderateScale(18)} />
                                </AudioRouteButton>
                                <AudioRouteButton label="Earpiece" active={!isSpeakerOn && !isBluetoothOn} onPress={() => void selectAudioRoute('earpiece')}>
                                    <Phone color="white" size={moderateScale(18)} />
                                </AudioRouteButton>
                                <AudioRouteButton label="Bluetooth" active={isBluetoothOn} onPress={() => void selectAudioRoute('bluetooth')}>
                                    <Bluetooth color="white" size={moderateScale(18)} />
                                </AudioRouteButton>
                            </HStack>
                        )}
                        <HStack style={styles.callActionControls}>
                            <CallControl label={isMuted ? 'Unmute' : 'Mute'} onPress={toggleMic}>
                                {isMuted ? <MicOff color="white" size={moderateScale(20)} /> : <Mic color="white" size={moderateScale(20)} />}
                            </CallControl>
                            {Platform.OS !== 'android' && (
                                <CallControl label={isSpeakerOn ? 'Speaker' : 'Earpiece'} active={isSpeakerOn} onPress={toggleSpeaker}>
                                    {isSpeakerOn ? <Volume2 color="white" size={moderateScale(20)} /> : <VolumeX color="white" size={moderateScale(20)} />}
                                </CallControl>
                            )}
                            {isVideoCall && (
                                <CallControl label={isVideoDisabled ? 'Camera on' : 'Camera off'} active={!isVideoDisabled} onPress={toggleCamera}>
                                    {isVideoDisabled ? <VideoOff color="white" size={moderateScale(20)} /> : <Video color="white" size={moderateScale(20)} />}
                                </CallControl>
                            )}
                            <CallControl label="End call" color="#DC3545" onPress={() => void endCall('ended')}>
                                <PhoneOff color="white" size={moderateScale(20)} />
                            </CallControl>
                        </HStack>
                    </Box>
                )}
            </HStack>
        </GradientView>
    );
}

function AudioRouteButton({
    children,
    label,
    active,
    onPress,
}: {
    children: React.ReactNode;
    label: string;
    active: boolean;
    onPress: () => void;
}) {
    return (
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${label}${active ? ', selected' : ''}`} onPress={onPress} style={[styles.audioRouteButton, active && styles.audioRouteButtonActive]}>
            {children}
            <Text style={styles.audioRouteLabel}>{label}</Text>
        </TouchableOpacity>
    );
}

function CallControl({
    children,
    label,
    onPress,
    color = 'rgba(255,255,255,0.13)',
    active = false,
    doubleTap = false,
}: {
    children: React.ReactNode;
    label: string;
    onPress: () => void;
    color?: string;
    active?: boolean;
    doubleTap?: boolean;
}) {
    const lastTapAt = useRef(0);

    return (
        <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityHint={doubleTap ? 'Double-tap quickly to answer the call.' : undefined}
            onPress={() => {
                if (!doubleTap) {
                    onPress();
                    return;
                }

                const now = Date.now();
                if (now - lastTapAt.current <= 400) {
                    lastTapAt.current = 0;
                    onPress();
                } else {
                    lastTapAt.current = now;
                }
            }}
            style={styles.controlItem}
        >
            <Center style={[styles.controlButton, { backgroundColor: color }, active && styles.controlActive]}>
                {children}
            </Center>
            <Text numberOfLines={1} style={styles.controlLabel}>{label}</Text>
        </TouchableOpacity>
    );
}

const styles = StyleSheet.create({
    callerStage: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: scale(28),
        paddingBottom: verticalScale(90),
    },
    avatarHalo: {
        width: scale(142),
        height: scale(142),
        borderRadius: scale(71),
        borderWidth: 1,
        borderColor: 'rgba(167,243,208,0.25)',
        backgroundColor: 'rgba(16,185,129,0.12)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    avatar: {
        width: scale(112),
        height: scale(112),
        borderRadius: scale(56),
        backgroundColor: '#0B6B52',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.15)',
    },
    avatarInitials: {
        fontSize: moderateScale(34),
        color: '#ECFDF5',
        fontWeight: '700',
        letterSpacing: 1,
    },
    peerName: {
        maxWidth: '90%',
        color: 'white',
        fontSize: moderateScale(23),
        fontWeight: '700',
        marginTop: verticalScale(24),
    },
    callStatus: {
        color: '#A7F3D0',
        fontSize: moderateScale(14),
        marginTop: verticalScale(8),
    },
    duration: {
        color: 'white',
        fontSize: moderateScale(18),
        fontWeight: '600',
        fontVariant: ['tabular-nums'],
        marginTop: verticalScale(10),
    },
    videoWaiting: {
        color: '#CBD5E1',
        fontSize: moderateScale(13),
        marginTop: verticalScale(12),
    },
    videoPeerLabel: {
        position: 'absolute',
        left: scale(18),
        maxWidth: '60%',
        minWidth: scale(90),
        alignItems: 'flex-start',
        zIndex: 5,
        paddingHorizontal: scale(14),
        paddingVertical: verticalScale(10),
        borderRadius: scale(18),
        backgroundColor: 'rgba(0,0,0,0.45)',
    },
    videoPeerName: { color: 'white', fontSize: moderateScale(14), fontWeight: '600', flexShrink: 0 },
    videoDuration: {
        color: '#D1FAE5',
        fontSize: moderateScale(13),
        fontVariant: ['tabular-nums'],
        minWidth: scale(44),
        flexShrink: 0,
        marginTop: verticalScale(3),
    },
    pipFrame: {
        position: 'absolute',
        right: scale(18),
        width: scale(104),
        height: scale(150),
        borderRadius: scale(16),
        overflow: 'hidden',
        backgroundColor: '#0F172A',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.2)',
        elevation: 8,
        zIndex: 6,
    },
    pipSurface: { width: '100%', height: '100%' },
    controlTray: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        paddingTop: verticalScale(24),
        paddingHorizontal: scale(22),
        backgroundColor: 'rgba(3,26,21,0.82)',
        borderTopLeftRadius: scale(28),
        borderTopRightRadius: scale(28),
        justifyContent: 'center',
    },
    activeControls: {
        width: '100%',
        alignItems: 'center',
        gap: verticalScale(16),
    },
    audioRouteSelector: {
        width: '100%',
        justifyContent: 'center',
        gap: scale(10),
    },
    audioRouteButton: {
        minWidth: scale(96),
        height: verticalScale(42),
        borderRadius: scale(22),
        paddingHorizontal: scale(12),
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: scale(6),
        backgroundColor: 'rgba(255,255,255,0.12)',
    },
    audioRouteButtonActive: {
        backgroundColor: '#047857',
        borderWidth: 1,
        borderColor: '#6EE7B7',
    },
    audioRouteLabel: { color: '#F8FAFC', fontSize: moderateScale(11), fontWeight: '600' },
    callActionControls: {
        width: '100%',
        justifyContent: 'space-evenly',
        alignItems: 'center',
    },
    incomingControls: {
        width: '100%',
        justifyContent: 'space-evenly',
        alignItems: 'center',
    },
    controlItem: { alignItems: 'center', minWidth: scale(58), gap: verticalScale(7) },
    controlButton: {
        width: scale(54),
        height: scale(54),
        borderRadius: scale(27),
        justifyContent: 'center',
        alignItems: 'center',
    },
    controlActive: { borderWidth: 1, borderColor: 'rgba(167,243,208,0.55)' },
    controlLabel: { color: '#E2E8F0', fontSize: moderateScale(10), fontWeight: '500' },
});
