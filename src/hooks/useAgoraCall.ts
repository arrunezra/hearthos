import { AGORA_APP_ID_key } from '@/configfile';
import { useEffect, useRef, useState } from 'react';
import { Alert, Platform, PermissionsAndroid } from 'react-native';
import createAgoraRtcEngine, {
    ChannelProfileType,
    ClientRoleType,
    RtcConnection,
    VideoSourceType
} from 'react-native-agora';

const AGORA_APP_ID = AGORA_APP_ID_key;
const agoraEngine = createAgoraRtcEngine();
let engineInitialized = false;

export const useAgoraCall = (
    roomId: string,
    localUid: number,
    isVideoCall: boolean,
    shouldConnect: boolean,
    onRemoteLeave: () => void
) => {
    const [isJoined, setIsJoined] = useState(false);
    const [remoteUid, setRemoteUid] = useState<number | null>(null);
    const [isMuted, setIsMuted] = useState(false);
    const [isVideoDisabled, setIsVideoDisabled] = useState(false);
    // 🔊 Speaker state: Default to true for video calls, false for voice calls
    const [isSpeakerOn, setIsSpeakerOn] = useState(isVideoCall);
    const [isBluetoothOn, setIsBluetoothOn] = useState(false);
    const isInitializing = useRef(false);
    const joinGeneration = useRef(0);
    const selectedRoute = useRef<'speaker' | 'earpiece' | 'bluetooth'>(isVideoCall ? 'speaker' : 'earpiece');

    const applyAudioRoute = (route: 'speaker' | 'earpiece' | 'bluetooth') => {
        if (Platform.OS === 'android') {
            const agoraRoute = route === 'speaker' ? 3 : route === 'earpiece' ? 1 : 5;
            agoraEngine.setRouteInCommunicationMode(agoraRoute);
        } else if (route !== 'bluetooth') {
            agoraEngine.setEnableSpeakerphone(route === 'speaker');
        }
    };

    const requestPermissions = async () => {
        if (Platform.OS === 'android') {
            const permissions = [
                PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
                ...(isVideoCall ? [PermissionsAndroid.PERMISSIONS.CAMERA] : []),
            ];
            const results = await PermissionsAndroid.requestMultiple(permissions);
            const denied = permissions.filter(permission => results[permission] !== PermissionsAndroid.RESULTS.GRANTED);
            if (denied.length > 0) throw new Error(`Call permission denied: ${denied.join(', ')}`);
        }
    };

    const fetchAgoraToken = async (channelName: string, uid: number): Promise<string> => {
        try {
            const stringUid = String(uid);
            const url = `https://hearthos.jeasuns.com/api/config/rtcToken.php?channel=${encodeURIComponent(channelName)}&uid=${encodeURIComponent(stringUid)}`;

            const response = await fetch(url);
            if (!response.ok) throw new Error(`HTTP Error Status: ${response.status}`);

            const data = await response.json();
            return data.token || '';
        } catch (error) {
            console.error('[Token API Error]: Failed to fetch rtcToken:', error);
            return '';
        }
    };

    const initEngineAndJoin = async () => {
        if (isInitializing.current || isJoined) return;
        isInitializing.current = true;
        const generation = ++joinGeneration.current;

        try {
            await requestPermissions();
            if (generation !== joinGeneration.current) return;
            const token = await fetchAgoraToken(roomId, localUid);
            if (generation !== joinGeneration.current) return;

            if (!token) {
                console.error('[Agora Engine] Operational token validation aborted: Token empty.');
                isInitializing.current = false;
                return;
            }

            if (!engineInitialized) {
                agoraEngine.initialize({
                    appId: AGORA_APP_ID,
                    channelProfile: ChannelProfileType.ChannelProfileCommunication
                });
                engineInitialized = true;
            }

            // 🚀 2. Set up media modes
            if (isVideoCall) {
                agoraEngine.enableVideo();
                agoraEngine.startPreview();
            } else {
                agoraEngine.disableVideo();
            }
            agoraEngine.enableAudio();

            // Apply the selected route after joining as well, since route changes
            // made while the engine is connecting may otherwise be overwritten.
            applyAudioRoute(selectedRoute.current);

            // 🚀 3. Bind events
            agoraEngine.registerEventHandler({
                onJoinChannelSuccess: (connection: RtcConnection) => {
                    if (generation !== joinGeneration.current) return;
                    applyAudioRoute(selectedRoute.current);
                    setIsJoined(true);
                    isInitializing.current = false;
                },
                onUserJoined: (connection: RtcConnection, uid: number) => {
                    if (generation !== joinGeneration.current) return;
                    setRemoteUid(uid);
                },
                onUserOffline: (connection: RtcConnection, uid: number) => {
                    if (generation !== joinGeneration.current) return;
                    setRemoteUid(null);
                    onRemoteLeave();
                },
                onError: (err: number, msg: string) => {
                    console.error('[Agora Native Error]: Code', err, 'Msg:', msg);
                }
            });

            const targetUid = parseInt(String(localUid), 10);

            // 🚀 4. Join channel
            agoraEngine.joinChannel(token, roomId, targetUid, {
                channelProfile: ChannelProfileType.ChannelProfileCommunication,
                clientRoleType: ClientRoleType.ClientRoleBroadcaster,
                publishCameraTrack: isVideoCall,
                publishMicrophoneTrack: true,
                autoSubscribeAudio: true,
                autoSubscribeVideo: isVideoCall,
            });

        } catch (error) {
            console.error('[Agora Hook Error]:', error);
            isInitializing.current = false;
        }
    };

    const toggleMic = () => {
        agoraEngine.muteLocalAudioStream(!isMuted);
        setIsMuted(!isMuted);
    };

    const toggleCamera = () => {
        agoraEngine.muteLocalVideoStream(!isVideoDisabled);
        setIsVideoDisabled(!isVideoDisabled);
    };

    // 🔊 Speakerphone Toggle Action Handler
    const toggleSpeaker = () => {
        try {
            const nextSpeakerState = !isSpeakerOn;
            if (Platform.OS === 'android') {
                // Agora documents this route selector as the Android call routing API.
                // Avoid mixing it with setEnableSpeakerphone while a call is active.
                agoraEngine.setRouteInCommunicationMode(nextSpeakerState ? 3 : 1);
            } else {
                agoraEngine.setEnableSpeakerphone(nextSpeakerState);
            }
            selectedRoute.current = nextSpeakerState ? 'speaker' : 'earpiece';
            setIsSpeakerOn(nextSpeakerState);
            setIsBluetoothOn(false);
        } catch (error) {
            console.error('[Agora Hook Error] Failed to toggle speaker:', error);
        }
    };

    const selectAudioRoute = async (route: 'speaker' | 'earpiece' | 'bluetooth') => {
        try {
            if (route === 'bluetooth' && Platform.OS === 'android' && Number(Platform.Version) >= 31) {
                const permission = PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT;
                const permissionResult = await PermissionsAndroid.request(permission);
                if (permissionResult !== PermissionsAndroid.RESULTS.GRANTED) {
                    Alert.alert('Bluetooth permission needed', 'Allow Nearby devices permission to use a Bluetooth headset for calls.');
                    return false;
                }
            }

            if (Platform.OS !== 'android' && route === 'bluetooth') {
                // iOS automatically selects connected Bluetooth audio devices.
                return false;
            }

            selectedRoute.current = route;
            setIsSpeakerOn(route === 'speaker');
            setIsBluetoothOn(route === 'bluetooth');
            if (isJoined) applyAudioRoute(route);
            return true;
        } catch (error) {
            console.error('[Agora Hook Error] Failed to select audio route:', error);
            return false;
        }
    };

    const leaveChannel = () => {
        joinGeneration.current += 1;
        try {
            agoraEngine.stopPreview();
            agoraEngine.leaveChannel();
            agoraEngine.unregisterEventHandler({});
        } catch (e) {
            // Teardown fallback
        }
        setIsJoined(false);
        setRemoteUid(null);
        isInitializing.current = false;
    };

    useEffect(() => {
        if (shouldConnect) {
            initEngineAndJoin();
        } else {
            leaveChannel();
        }
        return () => leaveChannel();
    }, [roomId, localUid, isVideoCall, shouldConnect]);

    return {
        isJoined,
        remoteUid,
        isMuted,
        isVideoDisabled,
        isSpeakerOn,       // 👈 Export speaker state
        isBluetoothOn,
        toggleSpeaker,     // 👈 Export speaker toggle function
        selectAudioRoute,
        toggleMic,
        toggleCamera,
        leaveChannel
    };
};
