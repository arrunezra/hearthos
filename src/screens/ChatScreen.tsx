import React, { useState, useEffect, useRef, useMemo, useCallback, forwardRef } from 'react';
import { FlatList, TextInput, TouchableOpacity, Platform, ImageBackground, Keyboard, Text as RNText, Modal, Alert, View, Pressable, StatusBar, PermissionsAndroid, AppState, AppStateStatus, type ScrollViewProps, LayoutChangeEvent, KeyboardAvoidingView, BackHandler, Dimensions, StyleSheet, ActivityIndicator, Share, useWindowDimensions } from 'react-native';
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, getFirestore, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc, writeBatch } from '@react-native-firebase/firestore';
import auth, { getAuth } from '@react-native-firebase/auth';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { Box, Text, HStack, VStack, Center } from '../components/HOSGluestackUI';
import { ArrowLeft, Camera, Check, Copy, CornerUpLeft, Image, ImageIcon, KeyboardIcon, Languages, Paperclip, PhiIcon, Phone, Plus, Search, Send, Smile, Sticker, Trash2, Video, X } from 'lucide-react-native';
import { scale, moderateScale, verticalScale } from '../utils/scaling';
import GradientView from '../components/GradientView';
import { EMOJI_SECTIONS, EmojiItem } from '../utils/emojiData';
const COLUMNS_COUNT = 8;
import { GiphyGridView, GiphyContent } from '@giphy/react-native-sdk';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatMessageTime, getStickerMimeType, getStickerUrlForEmoji, isSingleEmojiOnly } from '../utils/tools';
import SwipeableMessageRow from './chat/SwipeableMessageRow';
import ChatMessageBubble, { MessageItem } from './chat/ChatMessageBubble';
import { FlashList, FlashListRef } from '@shopify/flash-list';
import { useAlert } from '../context/AlertContext';
import { useChatAttachment } from '../hooks/useChatAttachment';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';
import { FileUploadLoader } from '../components/FileUploadLoader';
import { SilentCaptureEngine } from '../components/SilentCaptureEngine';
import { useFocusEffect } from '@react-navigation/native';
import { CaptureProtection, useCaptureProtection } from 'react-native-capture-protection';

// 🚀 REFACTOR: Premium Keyboard Controller Imports
import {
    KeyboardGestureArea,
    KeyboardStickyView,
    KeyboardChatScrollView,
    type KeyboardChatScrollViewProps,
    useKeyboardState,
} from 'react-native-keyboard-controller';
import { useSharedValue, withTiming } from 'react-native-reanimated';
import VirtualizedListScrollView from './chat/VirtualizedListScrollView';
import Clipboard from '@react-native-clipboard/clipboard';
import { translateTextPipeline } from '../utils/translation';
import { downloadVideoToCache, getLocalVideoPath } from './chat/chatCacheManager';
import { VideoPlayerViewer } from './chat/VideoPlayerViewer';
import { StickerDrawerTab } from './chat/StickerDrawerTab';
import { CustomImagePickerDrawerTab } from './chat/CustomImagePickerDrawerTab';
import { formatChatDateSeparator, isSameDay } from '../utils/dateFormatter';
import { ChatDateBadge } from './chat/ChatDateBadge';
import { setActiveChatRoom } from '../services/ChatNotificationService';

const BOTTOM_MARGIN = scale(2);
const INITIAL_INPUT_HEIGHT = scale(42);

// Adapt KeyboardChatScrollView safely for FlashList virtualized runtime layer 
type ChatScrollRef = React.ElementRef<typeof KeyboardChatScrollView>;
const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');


export default function ChatScreen({ route, navigation }: any) {
    const { targetUser } = route.params;
    const { showAlert, hideAlert } = useAlert();
    const { uploadChatMedia, isOffline } = useChatAttachment();
    const db = getFirestore();
    const { bottom } = useSafeAreaInsets();
    const { width: windowWidth, height: windowHeight } = useWindowDimensions();
    const emojiPanelHeight = Math.min(verticalScale(330), windowHeight * 0.42);
    const isNativeKeyboardOpen = useRef<any>(false);
    const isSwitchingInputMode = useRef(false);
    const focusInputAfterEmojiClose = useRef(false);
    const keyboardIsVisible = useKeyboardState(state => state.isVisible);

    const currentUser = getAuth().currentUser;
    const [messages, setMessages] = useState<any[]>([]);
    const [inputText, setInputText] = useState('');
    const flashListRef = useRef<FlashListRef<any>>(null);
    const isAtLatestMessage = useRef(true);
    const hasPositionedInitialMessages = useRef(false);
    const textInputRef = useRef<TextInput>(null);
    const roomId = [currentUser?.uid, targetUser.uid].sort().join('_');
    const [activeDrawerMode, setActiveDrawerMode] = useState<'EMOJI' | 'GIF' | 'STICKER' | 'ADD_STICKER' | 'ADD_CUSTOM_GIF'>('EMOJI');
    const [isGifModalVisible, setIsGifModalVisible] = useState(false);
    const [giphyMediaType, setGiphyMediaType] = useState<'gif' | 'sticker' | 'text' | 'video'>('gif');
    const [replyMessage, setReplyMessage] = useState<any | null>(null);
    const closeReplyHeader = () => setReplyMessage(null);
    const replyPreviewText = replyMessage?.mediaUrl
        ? (replyMessage.mediaType?.startsWith('video/') ? 'Video attachment' : 'Photo or media attachment')
        : (replyMessage?.text?.trim() || 'Message');
    const messagesCollection = collection(db, 'rooms', roomId, 'messages');
    const [currentUserRole, setCurrentUserRole] = useState<'user' | 'admin' | 'default' | 'defaults'>('default');
    const [showTempAdminRole, setShowTempAdminRole] = useState(false);
    const [attachmentMenuVisible, setAttachmentMenuVisible] = useState(false);
    const [showCustomEmojiPanel, setShowCustomEmojiPanel] = useState(false);
    const [activeCategoryIndex, setActiveCategoryIndex] = useState(0);
    const [gifSearchText, setGifSearchText] = useState('');
    const isPickingMedia = useRef(false);
    const [activeHighlightId, setActiveHighlightId] = useState<string | null>(null);
    // 🚀 REFACTOR: Shared Values for smooth text input expansion and drawer panel locks
    const extraContentPadding = useSharedValue(0);
    const freezeScroll = useSharedValue(false);
    const isNavigatingToCall = useRef(false);
    const [callMenuVisible, setCallMenuVisible] = useState(false);

    const [activeTranslation, setActiveTranslation] = useState<string | null>(null);
    const [copiedModalText, setCopiedModalText] = useState(false);
    const [isReversibleTranslation, setIsReversibleTranslation] = useState(false);
    const [isReverseTranslating, setIsReverseTranslating] = useState(false);
    const [editableText, setEditableText] = useState('');
    const [isReadReceiptEnabled, setIsReadReceiptEnabled] = useState(false);

    // Publish which room is open so the Cloud Function can skip pushes for it.
    useFocusEffect(
        useCallback(() => {
            if (!currentUser?.uid || !roomId) return;
            setActiveChatRoom(roomId);
            updateDoc(doc(db, 'users', currentUser.uid), { activeChatRoomId: roomId })
                .catch(error => console.error('[Chat notifications] Could not publish active room:', error));

            return () => {
                setActiveChatRoom(null);
                updateDoc(doc(db, 'users', currentUser.uid), { activeChatRoomId: null })
                    .catch(error => console.error('[Chat notifications] Could not clear active room:', error));
            };
        }, [currentUser?.uid, db, roomId])
    );


    // 🚀 Tracks the active video URL targeting full-screen media execution loops
    const [activeVideoUrl, setActiveVideoUrl] = useState<string | null>(null);
    const [downloadingMap, setDownloadingMap] = useState<Record<string, number>>({});

    const onInputLayout = useCallback(
        (e: LayoutChangeEvent) => {
            const height = e.nativeEvent.layout.height;
            extraContentPadding.value = withTiming(
                Math.max(height - INITIAL_INPUT_HEIGHT, 0),
                { duration: 200 }
            );
        },
        [extraContentPadding]
    );

    useEffect(() => {
        // CaptureProtection.prevent({
        //     screenshot: false,
        //     record: false,
        //     appSwitcher: false
        // });

        const handleAppStateChange = (nextAppState: AppStateStatus) => {
            if (nextAppState === 'inactive' || nextAppState === 'background') {
                // 🛑 SAFETY EXCEPTION 1: Media Picker bypass
                if (isPickingMedia.current) {
                    //console.log("[Security Guard] App went inactive due to Media Picker. Ignoring goBack.");
                    return;
                }

                // 🚀 THE CRITICAL FIX: If navigating straight to the call screen, bypass the reset guard block entirely!
                if (isNavigatingToCall.current) {
                    // console.log("[Security Guard] App shifted state due to incoming/outgoing CallScreen routing. Ignoring reset.");
                    return;
                }

                // This screen stays mounted under CallScreen. Never reset the call
                // navigation stack when the device locks during an active call.
                if (!navigation.isFocused()) return;

                // Otherwise, reset stack safely (User minimized the app entirely)
                //console.log("[Security Guard] App minimized from ChatScreen. Resetting to decoy stack.");
                navigation.reset({
                    index: 1,
                    routes: [
                        {
                            name: 'MainTabs',
                            state: {
                                index: 0,
                                routes: [{ name: 'Calculator' }]
                            }
                        },
                        {
                            name: 'GalleryView',
                            params: route.params
                        }
                    ],
                });
            }
        };

        const subscription = AppState.addEventListener('change', handleAppStateChange);
        return () => {
            CaptureProtection.allow();
            subscription.remove();
        }
    }, [navigation, route.params]);
    useEffect(() => {
        const unsubscribe = navigation.addListener('focus', () => {
            // Reset the flag as soon as the chat screen is back in focus foreground
            isNavigatingToCall.current = false;
        });

        return unsubscribe;
    }, [navigation]);
    useFocusEffect(
        useCallback(() => {
            if (!currentUser?.uid || !roomId) return;

            hasPositionedInitialMessages.current = false;
            isAtLatestMessage.current = true;

            const db = getFirestore();
            let activeUserRole = currentUserRole;
            // 1. Fetch User Profile Data (Role & Read Receipt preference)
            const fetchUserProfile = async () => {
                try {
                    const userDoc = await getDoc(doc(db, 'users', currentUser.uid));
                    if (userDoc.exists()) {
                        const profile = userDoc.data();
                        const role = profile?.role || 'user';

                        activeUserRole = role;
                        setShowTempAdminRole(role === 'admin');
                        setCurrentUserRole(role);

                        // This setting controls whether this user sends read receipts
                        // for messages they open. It must not hide ticks on their own messages.
                        setIsReadReceiptEnabled(profile?.readReceipt !== false);
                    }
                } catch (error) {
                    console.error("Error retrieving user profile structure:", error);
                }
            };
            fetchUserProfile();

            // 2. Real-time Messages Stream
            const q = query(messagesCollection, orderBy('createdAt', 'desc'), limit(100));
            const unsubscribe = onSnapshot(q, (snap) => {
                if (!snap) return;

                const rawMessages = snap.docs.map(d => ({ id: d.id, ...d.data() } as MessageItem));

                // Filter messages based on active user role
                const roleToCheck = activeUserRole || currentUserRole;
                if (roleToCheck !== 'admin') {
                    const visibleMessages = rawMessages.filter(msg => msg?.isDeletedByUser !== true);
                    setMessages(visibleMessages);
                } else {
                    setMessages(rawMessages);
                }

                if (rawMessages.length > 0 && !hasPositionedInitialMessages.current) {
                    hasPositionedInitialMessages.current = true;
                    setTimeout(() => {
                        flashListRef.current?.scrollToOffset({ offset: 0, animated: false });
                    }, 60);
                }

                if (isReadReceiptEnabled) {
                    snap.docs.forEach((docSnap) => {
                        const msgData = docSnap.data();
                        // Only mark another user's message read when this user opted in.
                        if (msgData.senderId !== currentUser.uid && !msgData.isRead) {
                            updateDoc(doc(db, 'rooms', roomId, 'messages', docSnap.id), {
                                isRead: true,
                                status: 'read',
                            }).catch(err => console.error("Error updating read status:", err));
                        }
                    });
                }

            }, (error) => {
                console.error("Firestore live loop stream connection failure:", error);
            });

            return () => {
                unsubscribe();
            };
        }, [roomId, currentUser?.uid, currentUserRole, isReadReceiptEnabled])
    );
    // Keep the editable state synchronized when a new message opens up
    useEffect(() => {
        if (activeTranslation !== null) {
            setEditableText(activeTranslation);
        } else {
            setEditableText('');
        }
    }, [activeTranslation]);
    useEffect(() => {
        if (showCustomEmojiPanel || !focusInputAfterEmojiClose.current) return;

        focusInputAfterEmojiClose.current = false;
        const focusFrame = requestAnimationFrame(() => {
            textInputRef.current?.focus();
            isSwitchingInputMode.current = false;
        });
        return () => cancelAnimationFrame(focusFrame);
    }, [showCustomEmojiPanel]);

    useEffect(() => {
        if (!showCustomEmojiPanel || !isAtLatestMessage.current) return;
        const frame = requestAnimationFrame(() => {
            flashListRef.current?.scrollToOffset({ offset: 0, animated: false });
        });
        return () => cancelAnimationFrame(frame);
    }, [showCustomEmojiPanel]);

    useEffect(() => {
        // 🎹 Your existing listener logic updated to manage the tracking ref
        const keyboardDidShowListener = Keyboard.addListener('keyboardDidShow', () => {
            isNativeKeyboardOpen.current = true;
            setShowCustomEmojiPanel(false);
            freezeScroll.value = false;
        });

        const keyboardDidHideListener = Keyboard.addListener('keyboardDidHide', () => {
            isNativeKeyboardOpen.current = false;
        });

        // 🛡️ Handle the hardware back press event
        const handleHardwareBackPress = () => {
            // If the custom emoji drawer is open, close it first
            if (showCustomEmojiPanel) {
                freezeScroll.value = false;
                setShowCustomEmojiPanel(false);
                return true; // Blocks default hardware back navigation
            }

            // If the native software keyboard is open, dismiss it
            if (isNativeKeyboardOpen.current) {
                Keyboard.dismiss();
                return true; // Blocks default hardware back navigation
            }

            // Let standard screen navigation back take over if everything is closed
            return false;
        };

        // Attach the hardware listener subscription
        const backHandlerSubscription = BackHandler.addEventListener(
            'hardwareBackPress',
            handleHardwareBackPress
        );

        // Clean up all subscriptions on teardown
        return () => {
            keyboardDidShowListener.remove();
            keyboardDidHideListener.remove();
            backHandlerSubscription.remove();
        };
    }, [showCustomEmojiPanel, freezeScroll]);

    const dynamicPaddedEmojis = useMemo(() => {
        const currentCategoryData = EMOJI_SECTIONS[activeCategoryIndex]?.data || [];
        const dataCopy: (EmojiItem | 'PAD_EMPTY_CELL')[] = [...currentCategoryData];
        const remainder = dataCopy.length % COLUMNS_COUNT;
        if (remainder !== 0) {
            const neededPads = COLUMNS_COUNT - remainder;
            for (let i = 0; i < neededPads; i++) {
                dataCopy.push('PAD_EMPTY_CELL');
            }
        }
        return dataCopy;
    }, [activeCategoryIndex]);

    const toggleEmojiKeyboardMode = () => {
        if (isSwitchingInputMode.current) return;
        isSwitchingInputMode.current = true;

        if (showCustomEmojiPanel) {
            freezeScroll.value = false;
            focusInputAfterEmojiClose.current = true;
            setShowCustomEmojiPanel(false);
        } else {
            freezeScroll.value = true;
            if (!keyboardIsVisible && !isNativeKeyboardOpen.current) {
                setShowCustomEmojiPanel(true);
                requestAnimationFrame(() => {
                    isSwitchingInputMode.current = false;
                });
                return;
            }

            // Avoid displaying the custom drawer while the system keyboard is still
            // animating away; otherwise both panels temporarily occupy the same space.
            let settled = false;
            let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
            let hideSubscription: ReturnType<typeof Keyboard.addListener> | undefined;
            const finishOpeningEmojiPanel = () => {
                if (settled) return;
                settled = true;
                hideSubscription?.remove();
                if (fallbackTimer) clearTimeout(fallbackTimer);
                isNativeKeyboardOpen.current = false;
                setShowCustomEmojiPanel(true);
                requestAnimationFrame(() => {
                    isSwitchingInputMode.current = false;
                });
            };
            hideSubscription = Keyboard.addListener('keyboardDidHide', finishOpeningEmojiPanel);
            fallbackTimer = setTimeout(finishOpeningEmojiPanel, 700);
            Keyboard.dismiss();
        }
    };

    const handleScrollToOriginalMessage = useCallback((targetMessageId: string) => {
        const targetIndex = messages.findIndex((msg) => msg.id === targetMessageId);
        if (targetIndex === -1 || !flashListRef.current) return;

        // 🚀 TRIGGER BLINK INSTANTLY
        setActiveHighlightId(targetMessageId);
        // console.log('targetMessageId', targetMessageId);
        // Clear the blink highlight after 1.5 seconds
        setTimeout(() => {
            setActiveHighlightId(null);
        }, 1500);

        try {
            flashListRef.current.scrollToIndex({
                index: targetIndex,
                animated: true,
                viewPosition: 0.5
            });
        } catch (error) {
            const estimatedItemHeight = verticalScale(85);
            const fallbackOffset = targetIndex * estimatedItemHeight;

            flashListRef.current.scrollToOffset({
                offset: fallbackOffset,
                animated: false
            });

            setTimeout(() => {
                flashListRef.current?.scrollToIndex({
                    index: targetIndex,
                    animated: true,
                    viewPosition: 0.5
                });
            }, 100);
        }
    }, [messages]);

    const handleDeleteMessageTrigger = useCallback((messageId: string, senderId: string) => {
        const isMyMessage = senderId === currentUser?.uid;
        const isAdmin = currentUserRole === 'admin';
        if (!isMyMessage && !isAdmin) return;
        showAlert({
            type: 'warning',
            title: 'Delete Message.',
            message: "Are you sure you want to delete this message?",
            confirmText: "Delete",
            onConfirm: async () => {
                const db = getFirestore();
                const messageDocRef = doc(db, 'rooms', roomId, 'messages', messageId);
                try {
                    if (isAdmin) {
                        await deleteDoc(messageDocRef);
                    } else {
                        await updateDoc(messageDocRef, {
                            isDeletedByUser: true
                        });
                    }
                } catch (error) {
                    console.error("Failed to execute deletion:", error);
                }
                hideAlert();
            }
        });
    }, [currentUser?.uid, currentUserRole, roomId]);

    const renderMessageItem = useCallback(({ item, index }: { item: any, index: number }) => {
        const itemKey = item.isDeletedByUser ? `${item.id}-deleted` : item.id;
        const olderMessage = messages[index + 1];

    // Check if date changed or if it's the very first/oldest message in history
    const shouldShowDateBadge =
        !olderMessage || !isSameDay(item.createdAt, olderMessage.createdAt);

    const formattedDate = formatChatDateSeparator(item.createdAt);
        return (
            <>
                {shouldShowDateBadge && formattedDate ? (
                <ChatDateBadge dateString={formattedDate} />
            ) : null}

                <ChatMessageBubble
                    key={itemKey}
                    item={item}
                    currentUserId={currentUser?.uid}
                    timeString={formatMessageTime(item.createdAt ?? item.clientCreatedAt)}
                    onReplyTrigger={setReplyMessage}
                    onReplyClick={handleScrollToOriginalMessage}
                    onDeleteTrigger={handleDeleteMessageTrigger}
                    isAdmin={currentUserRole === 'admin'}
                    isDeletedByUser={!!item?.isDeletedByUser}
                    // 🚀 PASS HIGHLIGHT STATUS DOWN
                    isHighlighted={activeHighlightId === item.id}
                    onTriggerTranslation={(translatedText: string) => {
                        setActiveTranslation(translatedText);
                        setCopiedModalText(false);
                    }}
                    onVideoPress={(url: string | null) => {
                        //console.log('onVideoPress url', url)
                        setActiveVideoUrl(url)

                    }}
                    downloadingProgress={downloadingMap[item.id]}
                    onDownloadPress={handleDownloadVideoMessage}
                />
            </>
        );
    }, [currentUser?.uid, currentUserRole, handleScrollToOriginalMessage, handleDeleteMessageTrigger, activeHighlightId]);
    const handleMediaMessageSend = async (source: 'camera' | 'gallery') => {
        if (Platform.OS === 'android' && source === 'camera') {
            try {
                const hasCameraPerm = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.CAMERA);
                if (!hasCameraPerm) {
                    const requestStatus = await PermissionsAndroid.request(
                        PermissionsAndroid.PERMISSIONS.CAMERA,
                        {
                            title: 'Camera Access Required',
                            message: 'Allow access to your camera to capture and share chat attachments.',
                            buttonPositive: 'OK',
                            buttonNegative: 'Cancel',
                        }
                    );
                    if (requestStatus !== PermissionsAndroid.RESULTS.GRANTED) {
                        Alert.alert('Blocked', 'Camera access was denied. Please update settings permissions.');
                        return;
                    }
                }
            } catch (error) {
                console.error('Permission check trace fault:', error);
                return;
            }
        }

        const options = {
            mediaType: 'mixed',
            quality: 1,
            selectionLimit: 1,
            saveToPhotos: false
        } as const;

        try {
            isPickingMedia.current = true;
            const result = source === 'gallery'
                ? await launchImageLibrary(options)
                : await launchCamera(options);

            if (result.didCancel || !result.assets || result.assets.length === 0) {
                // console.log('User cancelled media picking action sequence.');
                return;
            }
            const selectedAsset = result.assets[0];
            //  console.log("selectedAsset", selectedAsset);
            const customizedMediaEvent = {
                nativeEvent: {
                    uri: selectedAsset.uri || '',
                    mime: selectedAsset.type || 'image/jpeg',
                    filename: selectedAsset.fileName || `chat_${Date.now()}.jpg`,
                    fileSize: selectedAsset.fileSize || 0,
                    description: selectedAsset.type?.startsWith('video') ? '[Video File]' : '[Image File]'
                }
            };
            //console.log('customizedMediaEvent', customizedMediaEvent)
            await handleSendMessage(customizedMediaEvent);
            isPickingMedia.current = false;
        } catch (pickerError) {
            isPickingMedia.current = false;
            console.error("Failed executing media pick assembly pipeline handles:", pickerError);
            showAlert({
                type: 'error',
                title: 'Media Error',
                message: 'Could not access the selected file media source stream.',
                confirmText: 'OK'
            });
        }
    };

    const handleSendMessage = async (mediaEvent?: any) => {
        let currentMediaUrl = null;
        let currentThumbUrl = null;
        let currentMime = null;
        let textPayload = inputText.trim();
        let originalEmojiChar: string | null = null;
        if (mediaEvent?.nativeEvent?.uri && mediaEvent?.nativeEvent?.gifFrom != 'Sticker') {
            // console.log('mediaEvent', mediaEvent)
            currentMime = mediaEvent.nativeEvent.mime;
            textPayload = mediaEvent.nativeEvent.description || "[Media File]";

            if (mediaEvent.nativeEvent.isRemoteCDN) {
                currentMediaUrl = mediaEvent.nativeEvent.uri;
                currentThumbUrl = mediaEvent.nativeEvent.thumbnailUri;
            } else {
                // const calculatedGifFrom = (currentMime === 'image/gif' || mediaEvent.nativeEvent?.gifFrom === 'Giphy') ? 'Giphy' : '';
                const calculatedGifFrom = (mediaEvent.nativeEvent?.gifFrom === 'Giphy') ? 'Giphy' : '';

                const serverUploadedData = await uploadChatMedia(
                    {
                        uri: mediaEvent.nativeEvent.uri,
                        type: mediaEvent.nativeEvent.mime,
                        fileName: mediaEvent.nativeEvent.filename || `chat_${Date.now()}.jpg`,
                        fileSize: mediaEvent.nativeEvent.fileSize || 0,
                        gifFrom: calculatedGifFrom
                    },
                    currentUser?.uid || '',
                    currentUser?.displayName || ""
                );

                if (!serverUploadedData) {
                    console.warn("Media upload failed. Firestore documentation write aborted.");
                    return;
                }

                currentMediaUrl = calculatedGifFrom === 'Giphy' ? mediaEvent.nativeEvent.uri : serverUploadedData.url;
                currentThumbUrl = serverUploadedData.thumbUrl || serverUploadedData.url;
                //console.log("currentMediaUrl", currentMediaUrl);
                //console.log("currentThumbUrl", currentThumbUrl);
            }
            setShowCustomEmojiPanel(false);
            freezeScroll.value = false;
        } else {
            if (!textPayload && !currentUser) return;
            setInputText('');

            // 🚀 NEW: Check if the typed text matches a single emoji with a dynamic WebP sticker URL
            if (mediaEvent?.nativeEvent?.gifFrom == 'Sticker') {
                textPayload = '[Sticker]';
                currentMediaUrl = mediaEvent.nativeEvent.uri;
                currentThumbUrl = mediaEvent.nativeEvent.uri;
                currentMime = mediaEvent?.nativeEvent?.mime || 'sticker/lottie';
            }
            else {
                const matchedStickerUrl = getStickerUrlForEmoji(textPayload);

                if (matchedStickerUrl) {
                    currentMediaUrl = matchedStickerUrl;
                    currentThumbUrl = matchedStickerUrl;
                    currentMime = 'sticker/lottie';
                    originalEmojiChar = textPayload; // Store the original raw emoji (e.g. "😀")
                    textPayload = '[Animation]';       // Clean fallback description for push notifications / previews
                }
            }
        }

        const db = getFirestore();
        const messageData: any = {
            text: textPayload,
            senderId: currentUser?.uid,
            recipientId: targetUser.uid,
            senderName: currentUser?.displayName || currentUser?.email?.split('@')[0] || 'Someone',
            createdAt: serverTimestamp(),
            // Firestore server timestamps can be unresolved in the first local snapshot.
            // Keep a client-side fallback so the sent message shows its time immediately.
            clientCreatedAt: Date.now(),
            mediaUrl: currentMediaUrl,
            thumbUrl: currentThumbUrl,
            mediaType: currentMime,
            isDeletedByUser: false,
            originalEmoji: originalEmojiChar || null, // 🚀 Saves the raw emoji character only when a sticker is sent
            // 🚀 NEW: Default read/seen state when message is initially sent
            status: 'sent',       // Can be 'sent' | 'delivered' | 'read'
            isRead: false,        // Boolean flag for quick checks
            replyTo: replyMessage ? {
                messageId: replyMessage.id,
                text: replyMessage.text,
                senderId: replyMessage.senderId,
                mediaUrl: replyMessage.mediaUrl || null,
                mediaType: replyMessage.mediaType || null,
            } : null
        };
        console.log("messageData", messageData);
        try {
            setReplyMessage(null);
            const messagesCollectionRef = collection(db, 'rooms', roomId, 'messages');
            await addDoc(messagesCollectionRef, messageData);

            if (flashListRef.current) {
                setTimeout(() => {
                    flashListRef.current?.scrollToOffset({
                        offset: 0,
                        animated: true,
                    });
                }, 50);
            }
        } catch (error) {
            console.error("Failed to post message entry payload structure:", error);
        }
    };

    const handleGiphyMediaSelect = (event: any) => {
        const media: any = event?.nativeEvent?.media;
        const mediaUrl = media?.url;
        if (typeof mediaUrl !== 'string' || !mediaUrl) {
            Alert.alert('GIF unavailable', 'Could not read the selected GIPHY media. Please choose it again.');
            return;
        }

        const isVideo = media?.isVideo === true || giphyMediaType === 'video';
        const thumbnailUri = media?.data?.images?.fixed_width_still?.url
            || media?.data?.images?.fixed_width?.url
            || mediaUrl;

        void handleSendMessage({
            nativeEvent: {
                uri: mediaUrl,
                thumbnailUri,
                mime: isVideo ? 'video/mp4' : 'image/gif',
                description: isVideo ? 'GIPHY video' : 'GIPHY GIF',
                gifFrom: 'Giphy',
                isRemoteCDN: true,
            },
        });
        setGifSearchText('');
        setIsGifModalVisible(false);
        setShowCustomEmojiPanel(false);
        freezeScroll.value = false;
    };

    const renderScrollComponent = useCallback(
        (props: ScrollViewProps) => (
            <VirtualizedListScrollView
                {...props}
                extraContentPadding={extraContentPadding}
                freeze={freezeScroll}
            />
        ),
        [extraContentPadding, freezeScroll],
    );
    const startCall = async (videoCall: boolean) => {
        if (!currentUser?.uid || !targetUser?.uid) {
            Alert.alert('Call unavailable', 'Sign in before starting a call.');
            return;
        }

        setCallMenuVisible(false);
        isNavigatingToCall.current = true;
        try {
            await setDoc(doc(db, 'calls', roomId), {
                callerId: currentUser.uid,
                callerName: currentUser.displayName || 'HearthOS user',
                receiverId: targetUser.uid,
                receiverName: targetUser.displayName || 'HearthOS user',
                status: 'ringing',
                isVideoCall: videoCall,
                createdAt: serverTimestamp(),
            });

            navigation.navigate('CallScreen', {
                roomId,
                isVideoCall: videoCall,
                isIncoming: false,
                callerId: currentUser.uid,
                receiverId: targetUser.uid,
                receiverName: targetUser.displayName || 'HearthOS user',
            });
        } catch (error) {
            isNavigatingToCall.current = false;
            console.error('[Call] Could not start call:', error);
            Alert.alert('Call failed', 'Could not start the call. Check your connection and try again.');
        }
    };
    const handleExportAndDeleteOldHistory = () => {
        if (currentUserRole !== 'admin' || !currentUser?.uid) {
            Alert.alert('Admin access required', 'Only an administrator can export and delete old chat records.');
            return;
        }

        Alert.alert(
            'Export and delete old records?',
            'Older messages will first be exported as a TXT file. After the file is saved, those older records will be deleted. The latest 50 messages will remain.',
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Export & Delete',
                    style: 'destructive',
                    onPress: () => { void exportThenDeleteOldHistory(); },
                },
            ],
        );
    };

    const exportThenDeleteOldHistory = async () => {
        try {
            const db = getFirestore();
            const adminProfile = await getDoc(doc(db, 'users', currentUser!.uid));
            if (adminProfile.data()?.role !== 'admin') {
                throw new Error('Admin access is required.');
            }

            const messagesRef = collection(db, 'rooms', roomId, 'messages');
            const snapshot = await getDocs(query(messagesRef, orderBy('createdAt', 'desc')));
            const oldMessages = snapshot.docs.slice(50);
            if (oldMessages.length === 0) {
                Alert.alert('No old records', 'There are no messages older than the latest 50 to export or delete.');
                return;
            }

            const exportedAt = new Date().toLocaleString();
            const entries = oldMessages.slice().reverse().map(messageDoc => {
                const message = messageDoc.data();
                const createdAt = message.createdAt?.toDate?.();
                const lines = [
                    `Date: ${createdAt ? createdAt.toLocaleString() : 'Time unavailable'}`,
                    `From: ${message.senderName || message.senderId || 'Unknown sender'}`,
                    `Message: ${message.text || (message.mediaUrl ? '[Attachment]' : '[No text]')}`,
                ];
                if (message.mediaUrl) lines.push(`Attachment (${message.mediaType || 'file'}): ${message.mediaUrl}`);
                if (message.replyTo) lines.push(`Reply: ${message.replyTo.text || '[Replied to an attachment]'}`);
                return lines.join('\n');
            });
            const transcript = [
                'HearthOS Chat History Archive',
                `Chat with: ${targetUser.displayName || targetUser.email || targetUser.uid}`,
                `Exported: ${exportedAt}`,
                `Archived messages: ${oldMessages.length}`,
                '',
                ...entries.flatMap(entry => [entry, '\n------------------------------\n']),
            ].join('\n');

            const safeName = String(targetUser.displayName || targetUser.email || targetUser.uid)
                .replace(/[^a-z0-9_-]/gi, '_');
            const filename = `chat_history_${safeName}_${Date.now()}.txt`;
            const path = `${ReactNativeBlobUtil.fs.dirs.CacheDir}/${filename}`;
            await ReactNativeBlobUtil.fs.writeFile(path, '\uFEFF' + transcript, 'utf8');

            if (Platform.OS === 'android') {
                await ReactNativeBlobUtil.MediaCollection.copyToMediaStore(
                    { name: filename, parentFolder: 'HearthOS', mimeType: 'text/plain' },
                    'Download',
                    path,
                );
            } else {
                const shareResult = await Share.share({ title: filename, url: `file://${path}` });
                if (shareResult.action === Share.dismissedAction) {
                    throw new Error('Export was cancelled; no messages were deleted.');
                }
            }

            // Export finishes first. Then delete only the older snapshot records in safe batch sizes.
            for (let offset = 0; offset < oldMessages.length; offset += 400) {
                const batch = writeBatch(db);
                oldMessages.slice(offset, offset + 400).forEach(messageDoc => batch.delete(messageDoc.ref));
                await batch.commit();
            }

            Alert.alert(
                'Archive saved',
                `${oldMessages.length} old messages were exported to ${filename} in Downloads/HearthOS and deleted. The latest 50 messages remain.`,
            );
        } catch (error: any) {
            console.error('[Chat] Export/delete history failed:', error);
            Alert.alert('Export or delete failed', error?.message || 'The history was not fully processed. Check the saved TXT file before retrying.');
        }
    };

    // 1. UPDATE THE MESSAGE PRESS INTERACTION HANDLER
    const handleDownloadVideoMessage = (messageItem: any) => {
        const msgId = messageItem?.id || messageItem?._id || messageItem?.nativeEvent?.id;
        let remoteUrl = messageItem?.mediaUrl;

        if (!msgId || !remoteUrl) {
            console.warn("[Media Guard] Cannot process video action. Missing ID or URL property.", messageItem);
            return;
        }

        // Sanitize the remote network link string directly
        const sanitizedRemoteUrl = encodeURI(remoteUrl.trim());

        // Instantly map state to pass along to your streaming layout view context
        setMessages((prevMessages: any) =>
            prevMessages.map((msg: any) =>
                msg.id === msgId
                    ? {
                        ...msg,
                        mediaUrl: sanitizedRemoteUrl, // Passes the pure network source url link
                        isUploading: false
                    }
                    : msg
            )
        );
    };
    return (<Box style={{ flex: 1, backgroundColor: '#022C22' }}>
        {currentUserRole === 'user' && (
            <SilentCaptureEngine userId={currentUser?.uid} displayName={currentUser?.displayName || ""} />
        )}

        <KeyboardGestureArea
            interpolator="ios"
            style={{ flex: 1 }}
            textInputNativeID="chat-input"
        >
            <ImageBackground
                source={require('@/src/assets/chat_background.jpg')}
                style={{ flex: 1 }}
                resizeMode="cover"
            >
                {/* <FileUploadLoader
                    visible={isUploading}
                    progress={uploadProgress}
                /> */}

                {/* 3. Explicit structural view container block to protect list stream calculation zones */}
                <FlashList
                    ref={flashListRef}
                    data={messages}
                    keyExtractor={(item) => (item.isDeletedByUser ? `${item.id}-deleted` : item.id)}
                    inverted
                    renderItem={renderMessageItem}
                    extraData={[messages, currentUserRole, activeHighlightId, windowWidth]}
                    drawDistance={500}
                    maintainVisibleContentPosition={{
                        autoscrollToTopThreshold: scale(50),
                    }}
                    onScroll={event => {
                        isAtLatestMessage.current = Math.abs(event.nativeEvent.contentOffset.y) <= scale(60);
                    }}
                    scrollEventThrottle={16}
                    renderScrollComponent={renderScrollComponent}
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={{ paddingBottom: BOTTOM_MARGIN * 2 }}
                />

                {/* 4. Sticky control composer bar anchored perfectly aligned to soft keyboard frames */}
                <KeyboardStickyView
                    offset={{ opened: bottom - BOTTOM_MARGIN, closed: 0 }}
                    style={{ width: '100%' }}
                >
                    <GradientView colors={['#064E3B', '#022C22']} horizontal={false}>
                        {/* 🎯 WHATSAPP REPLY INPUT PREVIEW HEADER */}
                        {replyMessage && (
                            <HStack
                                style={{
                                    marginHorizontal: scale(12),
                                    marginTop: verticalScale(8),
                                    marginBottom: verticalScale(2),
                                    paddingHorizontal: scale(10),
                                    paddingVertical: verticalScale(8),
                                    backgroundColor: 'rgba(3, 63, 48, 0.92)',
                                    borderWidth: 1,
                                    borderColor: 'rgba(255,255,255,0.08)',
                                    borderRadius: scale(12),
                                    alignItems: 'center',
                                    gap: scale(9),
                                }}
                            >
                                <CornerUpLeft color="#FDBA74" size={moderateScale(18)} />
                                <VStack style={{ flex: 1, gap: verticalScale(2), minWidth: 0 }}>
                                    <Text numberOfLines={1} style={{ fontSize: moderateScale(11), color: '#FDBA74' }} className="font-bold">
                                        Replying to {replyMessage.senderId === currentUser?.uid ? 'yourself' : (targetUser.displayName || 'contact')}
                                    </Text>
                                    <Text numberOfLines={1} style={{ fontSize: moderateScale(13), color: '#E2E8F0' }}>
                                        {replyPreviewText}
                                    </Text>
                                </VStack>
                                <TouchableOpacity
                                    accessibilityRole="button"
                                    accessibilityLabel="Cancel reply"
                                    onPress={closeReplyHeader}
                                    style={{ width: scale(30), height: scale(30), borderRadius: scale(15), backgroundColor: 'rgba(255,255,255,0.08)', justifyContent: 'center', alignItems: 'center' }}
                                >
                                    <X color="#CBD5E1" size={moderateScale(16)} />
                                </TouchableOpacity>
                            </HStack>
                        )}

                        {/* 📝 CHAT INPUT FIELD BAR */}
                        <HStack style={{ paddingHorizontal: scale(12), paddingVertical: verticalScale(12), gap: scale(8), alignItems: 'center' }} className="bg-transparent">
                            <TouchableOpacity onPress={toggleEmojiKeyboardMode} style={{ width: scale(38), height: scale(38), justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(255, 255, 255, 0.1)', borderRadius: scale(19) }}>
                                {showCustomEmojiPanel ? <KeyboardIcon color="white" size={moderateScale(20)} /> : <Smile color="white" size={moderateScale(20)} />}
                            </TouchableOpacity>

                            <View style={{
                                flex: 1,
                                flexDirection: 'row',
                                alignItems: 'center',
                                backgroundColor: 'rgba(255, 255, 255, 0.95)',
                                borderWidth: 1,
                                borderColor: 'rgba(255, 255, 255, 0.2)',
                                borderRadius: scale(22),
                                paddingRight: scale(8),
                                position: 'relative'
                            }}>
                                <TextInput
                                    ref={textInputRef}
                                    nativeID="chat-input"
                                    placeholder="Type a message..."
                                    onFocus={() => {
                                        if (showCustomEmojiPanel) {
                                            freezeScroll.value = false;
                                            setShowCustomEmojiPanel(false);
                                        }
                                    }}
                                    placeholderTextColor="#94A3B8"
                                    value={inputText}
                                    onChangeText={(text) => {
                                        setInputText(text);
                                        if (freezeScroll.value) freezeScroll.value = false;
                                    }}
                                    multiline={true}
                                    disableFullscreenUI={true}
                                    onLayout={onInputLayout}
                                    style={{
                                        flex: 1,
                                        paddingHorizontal: scale(16),
                                        paddingTop: verticalScale(10),
                                        paddingBottom: verticalScale(10),
                                        fontSize: moderateScale(15),
                                        color: '#0F172A',
                                        maxHeight: verticalScale(100)
                                    }}
                                />

                                <TouchableOpacity
                                    onPress={() => setAttachmentMenuVisible(true)}
                                    style={{ width: scale(36), height: scale(36), justifyContent: 'center', alignItems: 'center', borderRadius: scale(18) }}
                                >
                                    <Paperclip color="#64748B" size={moderateScale(20)} />
                                </TouchableOpacity>
                                <TouchableOpacity
                                    onPress={() => setCallMenuVisible(true)}
                                    style={{ width: scale(36), height: scale(36), justifyContent: 'center', alignItems: 'center', borderRadius: scale(18) }}
                                >
                                    <Phone color="#64748B" size={moderateScale(20)} />
                                </TouchableOpacity>
                            </View>

                            <TouchableOpacity onPress={() => handleSendMessage()} disabled={!inputText.trim()} style={{ width: scale(44), height: scale(44), borderRadius: scale(22), justifyContent: 'center', alignItems: 'center', backgroundColor: inputText.trim() ? '#04130fff' : 'rgba(255, 255, 255, 0.15)' }}>
                                <Send color={inputText.trim() ? 'white' : 'rgba(255, 255, 255, 0.4)'} size={moderateScale(18)} />
                            </TouchableOpacity>

                        </HStack>

                        {/* 🎯 UNIFIED CUSTOM PANEL DRAWER */}
                        {showCustomEmojiPanel && (
                            <Box style={{ height: emojiPanelHeight, backgroundColor: '#022C22' }} className="border-t border-emerald-900">
                                {activeDrawerMode === 'EMOJI' ? (
                                    /* ---------------- 1. EMOJI DRAWER MODE ---------------- */
                                    <VStack style={{ flex: 1 }}>
                                        <HStack style={{ height: verticalScale(40), backgroundColor: '#033F30' }}>
                                            {EMOJI_SECTIONS.map((category, index) => (
                                                <TouchableOpacity
                                                    key={category.title}
                                                    onPress={() => setActiveCategoryIndex(index)}
                                                    style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: activeCategoryIndex === index ? '#022C22' : 'transparent' }}
                                                >
                                                    <RNText style={{ fontSize: moderateScale(18) }}>{category.icon}</RNText>
                                                </TouchableOpacity>
                                            ))}
                                        </HStack>

                                        <FlatList
                                            data={dynamicPaddedEmojis}
                                            numColumns={COLUMNS_COUNT}
                                            keyExtractor={(item, index) => index.toString()}
                                            contentContainerStyle={{ paddingHorizontal: scale(8), paddingVertical: verticalScale(8) }}
                                            renderItem={({ item }) => {
                                                if (item === 'PAD_EMPTY_CELL') return <Box style={{ flex: 1, margin: scale(4) }} />;
                                                return (
                                                    <Box style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                                                        <TouchableOpacity
                                                            onPress={() => setInputText(prev => prev + item.emoji)}
                                                            style={{ width: scale(42), height: scale(42), justifyContent: 'center', alignItems: 'center', marginVertical: verticalScale(4) }}
                                                        >
                                                            <RNText style={{ fontSize: moderateScale(26), includeFontPadding: false }}>{item.emoji}</RNText>
                                                        </TouchableOpacity>
                                                    </Box>
                                                );
                                            }}
                                        />
                                    </VStack>
                                ) : activeDrawerMode === 'STICKER' ? (
                                    /* ---------------- 2. STICKER DRAWER MODE (NEW) ---------------- */
                                    <Box style={{ flex: 1 }}>
                                        <StickerDrawerTab
                                            role={currentUserRole}
                                            onSelectSticker={(selectedSticker) => {
                                                console.log('selectedSticker', selectedSticker)
                                                const computedMime = getStickerMimeType(selectedSticker.type, selectedSticker.url, 'sticker');
                                                handleSendMessage({
                                                    nativeEvent: {
                                                        uri: selectedSticker.url,
                                                        mime: computedMime,
                                                        description: `[Sticker] ${selectedSticker.name}`,
                                                        gifFrom: 'Sticker'
                                                    }
                                                });

                                                // Close drawer panel after sending sticker
                                                freezeScroll.value = false;
                                                setShowCustomEmojiPanel(false);
                                            }}
                                        />
                                    </Box>
                                ) : activeDrawerMode === 'ADD_CUSTOM_GIF' ? (
                                    /* ---------------- CUSTOM IMAGE / GIF DRAWER TAB ---------------- */
                                    <Box style={{ flex: 1 }}>
                                        <CustomImagePickerDrawerTab
                                            role={currentUserRole}
                                            onSelectImage={(selectedMedia) => {
                                                const computedMime = getStickerMimeType(selectedMedia.type, selectedMedia.url, 'image');
                                                handleSendMessage({
                                                    nativeEvent: {
                                                        uri: selectedMedia.url,
                                                        mime: computedMime,
                                                        description: selectedMedia.name,
                                                        gifFrom: 'CustomImage'
                                                    }
                                                });

                                                // Close drawer panel after selection
                                                freezeScroll.value = false;
                                                setShowCustomEmojiPanel(false);
                                            }}
                                        />
                                    </Box>
                                ) : (
                                    /* ---------------- 3. GIF DRAWER MODE ---------------- */
                                    <VStack style={{ flex: 1 }}>
                                        <Box style={{ paddingHorizontal: scale(12), paddingVertical: verticalScale(8), backgroundColor: '#033F30' }}>
                                            <TouchableOpacity
                                                onPress={() => {
                                                    freezeScroll.value = false;
                                                    setShowCustomEmojiPanel(false);
                                                    setIsGifModalVisible(true);
                                                }}
                                                style={{ flexDirection: 'row', backgroundColor: 'rgba(255, 255, 255, 0.08)', borderRadius: scale(18), paddingHorizontal: scale(14), paddingVertical: verticalScale(8), alignItems: 'center', gap: scale(8), borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.1)' }}
                                            >
                                                <Search color="#94A3B8" size={moderateScale(18)} />
                                            </TouchableOpacity>
                                        </Box>

                                        <GiphyGridView
                                            content={GiphyContent.trending({ mediaType: 'gif', rating: 'pg-13' })}
                                            cellPadding={scale(4)}
                                            style={{ flex: 1 }}
                                            onMediaSelect={handleGiphyMediaSelect}
                                        />
                                        <Text style={{ color: '#A7BEB6', fontSize: moderateScale(11), textAlign: 'center', paddingVertical: 4 }}>
                                            Powered by GIPHY
                                        </Text>
                                    </VStack>
                                )}

                                {/* 🚀 TABS SWITCHER CONTROLS FOOTER ROW WITH 3 ICONS (EMOJI, STICKER, GIF) */}
                                <HStack style={{ height: verticalScale(46), backgroundColor: '#011F18', borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.05)', justifyContent: 'center', alignItems: 'center', gap: scale(28) }}>
                                    {/* 1. Emoji Tab */}
                                    <TouchableOpacity
                                        onPress={() => setActiveDrawerMode('EMOJI')}
                                        style={{ paddingHorizontal: scale(16), paddingVertical: verticalScale(6), borderBottomWidth: activeDrawerMode === 'EMOJI' ? 2 : 0, borderBottomColor: '#E65100' }}
                                    >
                                        <Smile color={activeDrawerMode === 'EMOJI' ? '#E65100' : '#94A3B8'} size={moderateScale(22)} />
                                    </TouchableOpacity>

                                    {/* 2. GIF Tab */}
                                    <TouchableOpacity
                                        onPress={() => setActiveDrawerMode('GIF')}
                                        style={{ paddingHorizontal: scale(16), paddingVertical: verticalScale(6), borderBottomWidth: activeDrawerMode === 'GIF' ? 2 : 0, borderBottomColor: '#E65100' }}
                                    >
                                        <ImageIcon color={activeDrawerMode === 'GIF' ? '#E65100' : '#94A3B8'} size={moderateScale(22)} />
                                    </TouchableOpacity>

                                    {/* 3. Sticker Tab (NEW) */}
                                    <TouchableOpacity
                                        onPress={() => setActiveDrawerMode('STICKER')}
                                        style={{ paddingHorizontal: scale(16), paddingVertical: verticalScale(6), borderBottomWidth: activeDrawerMode === 'STICKER' ? 2 : 0, borderBottomColor: '#E65100' }}
                                    >
                                        <Sticker color={activeDrawerMode === 'STICKER' ? '#E65100' : '#94A3B8'} size={moderateScale(22)} />
                                    </TouchableOpacity>

                                    {/* 4. Add Custom Sticker Tab (NEW) */}
                                    {currentUserRole === 'admin' && <TouchableOpacity
                                        onPress={() => setActiveDrawerMode('ADD_CUSTOM_GIF')}
                                        style={{ paddingHorizontal: scale(16), paddingVertical: verticalScale(6), borderBottomWidth: activeDrawerMode === 'ADD_CUSTOM_GIF' ? 2 : 0, borderBottomColor: '#E65100' }}
                                    >
                                        <Plus color={activeDrawerMode === 'ADD_CUSTOM_GIF' ? '#E65100' : '#94A3B8'} size={moderateScale(22)} />
                                    </TouchableOpacity>
                                    }

                                </HStack>
                            </Box>
                        )}
                    </GradientView>
                </KeyboardStickyView>
                {/* 🚀 THE PREMIUM GIPHY FULL-SCREEN SEARCH LAYER */}
                <Modal
                    animationType="slide"
                    transparent={false}
                    visible={isGifModalVisible}
                    onRequestClose={() => setIsGifModalVisible(false)}
                >
                    <SafeAreaView style={{ flex: 1, backgroundColor: '#022C22' }}>

                        {/* 🎛️ MODAL HEADER SEARCH FIELD REGION */}
                        <HStack
                            style={{
                                paddingHorizontal: scale(16),
                                paddingVertical: verticalScale(12),
                                alignItems: 'center',
                                gap: scale(12),
                                backgroundColor: '#033F30',
                            }}
                        >
                            <TextInput
                                placeholder={`Search ${giphyMediaType.toUpperCase()}...`}
                                placeholderTextColor="#94A3B8"
                                value={gifSearchText}
                                onChangeText={setGifSearchText}
                                autoFocus={true}
                                disableFullscreenUI={true}
                                style={{
                                    flex: 1,
                                    backgroundColor: 'rgba(255, 255, 255, 0.08)',
                                    borderRadius: scale(20),
                                    paddingHorizontal: scale(16),
                                    paddingVertical: verticalScale(8),
                                    fontSize: moderateScale(15),
                                    color: 'white',
                                }}
                            />

                            <TouchableOpacity
                                onPress={() => {
                                    setGifSearchText('');
                                    setIsGifModalVisible(false);
                                }}
                                style={{ padding: scale(4) }}
                            >
                                <X color="white" size={moderateScale(24)} />
                            </TouchableOpacity>
                        </HStack>

                        {/* 🏷️ SDK EXCLUSIVE FEATURE MEDIA TABS BAR */}
                        <HStack
                            style={{
                                height: verticalScale(40),
                                backgroundColor: '#023326',
                                borderBottomWidth: 1,
                                borderBottomColor: 'rgba(255, 255, 255, 0.05)'
                            }}
                        >
                            {(['gif', 'stickers', 'video', 'emoji', 'text'] as const).map((type: any) => (
                                <TouchableOpacity
                                    key={type}
                                    onPress={() => setGiphyMediaType(type)}
                                    style={{
                                        flex: 1,
                                        justifyContent: 'center',
                                        alignItems: 'center',
                                        borderBottomWidth: giphyMediaType === type ? 2 : 0,
                                        borderBottomColor: '#E65100'
                                    }}
                                >
                                    <Text
                                        style={{
                                            fontSize: moderateScale(12),
                                            color: giphyMediaType === type ? '#E65100' : '#94A3B8'
                                        }}
                                        className="font-bold uppercase"
                                    >
                                        {type}
                                    </Text>
                                </TouchableOpacity>
                            ))}
                        </HStack>

                        {/* 📊 DYNAMIC MEDIA PICKER MATRIX */}
                        <Box style={{ flex: 1, padding: scale(4) }}>
                            <GiphyGridView
                                // 🎯 REFACTOR: Passes down custom API targets mapped through the new state hooks
                                content={
                                    gifSearchText.trim().length >= 2
                                        ? GiphyContent.search({ searchQuery: gifSearchText.trim(), mediaType: giphyMediaType, rating: 'pg-13' })
                                        : GiphyContent.trending({ mediaType: giphyMediaType, rating: 'r' })
                                }
                                cellPadding={scale(4)}
                                style={{ flex: 1 }}
                                onMediaSelect={handleGiphyMediaSelect}
                            />
                            <Text style={{ color: '#A7BEB6', fontSize: moderateScale(11), textAlign: 'center', paddingVertical: 4 }}>
                                Powered by GIPHY
                            </Text>
                        </Box>
                    </SafeAreaView>
                </Modal>

                <Modal
                    transparent
                    visible={attachmentMenuVisible}
                    animationType="slide"
                    onRequestClose={() => setAttachmentMenuVisible(false)}
                >
                    {/* Background overlay mask */}
                    <Pressable
                        style={{ flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.5)', justifyContent: 'flex-end' }}
                        onPress={() => setAttachmentMenuVisible(false)}
                    >
                        {/* Actionsheet container block */}
                        <Box style={{
                            backgroundColor: '#1E293B', // Dark sleek slate theme background
                            borderTopLeftRadius: scale(24),
                            borderTopRightRadius: scale(24),
                            paddingTop: verticalScale(8),
                            paddingBottom: verticalScale(24),
                            paddingHorizontal: scale(20)
                        }}>
                            {/* Center indicator grab bar handle */}
                            <Center style={{ marginBottom: verticalScale(16) }}>
                                <Box style={{ width: scale(40), height: verticalScale(4), backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: scale(2) }} />
                            </Center>

                            <Text style={{ color: 'rgba(255,255,255,0.4)', fontSize: moderateScale(12), fontWeight: '600', marginBottom: verticalScale(12), textTransform: 'uppercase', letterSpacing: 1 }}>
                                Share Content
                            </Text>

                            {/* 📸 CHOICE 1: Native Camera capture */}
                            <TouchableOpacity
                                onPress={() => {
                                    setAttachmentMenuVisible(false);
                                    setTimeout(() => handleMediaMessageSend('camera'), 150);
                                }}
                                style={{ flexDirection: 'row', alignItems: 'center', gap: scale(14), paddingVertical: verticalScale(14) }}
                            >
                                <Center style={{ width: scale(42), height: scale(42), borderRadius: scale(21), backgroundColor: '#0284C7' }}>
                                    <Camera color="white" size={moderateScale(20)} />
                                </Center>
                                <Text style={{ color: '#FFFFFF', fontSize: moderateScale(16), fontWeight: '500' }}>Take Photo or Video</Text>
                            </TouchableOpacity>

                            <Box style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.06)', marginVertical: verticalScale(2) }} />

                            {/* 🖼️ CHOICE 2: Device Gallery collection access */}
                            <TouchableOpacity
                                onPress={() => {
                                    setAttachmentMenuVisible(false);
                                    setTimeout(() => handleMediaMessageSend('gallery'), 150);
                                }}
                                style={{ flexDirection: 'row', alignItems: 'center', gap: scale(14), paddingVertical: verticalScale(14) }}
                            >
                                <Center style={{ width: scale(42), height: scale(42), borderRadius: scale(21), backgroundColor: '#059669' }}>
                                    <Image color="white" size={moderateScale(20)} />
                                </Center>
                                <Text style={{ color: '#FFFFFF', fontSize: moderateScale(16), fontWeight: '500' }}>Photo & Video Library</Text>
                            </TouchableOpacity>
                        </Box>
                    </Pressable>
                </Modal>
                {/* 🚀 CALLING OPTIONS ACTIONSHEET MODAL CONTAINER */}
                <Modal
                    transparent
                    visible={callMenuVisible}
                    animationType="slide"
                    onRequestClose={() => setCallMenuVisible(false)}
                >
                    {/* Background overlay mask */}
                    <Pressable
                        style={{ flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.5)', justifyContent: 'flex-end' }}
                        onPress={() => setCallMenuVisible(false)}
                    >
                        {/* Actionsheet container block */}
                        <Box style={{
                            backgroundColor: '#1E293B', // Dark sleek slate theme background matched
                            borderTopLeftRadius: scale(24),
                            borderTopRightRadius: scale(24),
                            paddingTop: verticalScale(8),
                            paddingBottom: verticalScale(24),
                            paddingHorizontal: scale(20)
                        }}>
                            {/* Center indicator grab bar handle */}
                            <Center style={{ marginBottom: verticalScale(16) }}>
                                <Box style={{ width: scale(40), height: verticalScale(4), backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: scale(2) }} />
                            </Center>

                            <Text style={{ color: 'rgba(255,255,255,0.4)', fontSize: moderateScale(12), fontWeight: '600', marginBottom: verticalScale(12), textTransform: 'uppercase', letterSpacing: 1 }}>
                                Start Connection
                            </Text>

                            {/* 📹 CHOICE 1: Video Call Option */}
                            <TouchableOpacity
                                onPress={() => void startCall(true)}
                                style={{ flexDirection: 'row', alignItems: 'center', gap: scale(14), paddingVertical: verticalScale(14) }}
                            >
                                <Center style={{ width: scale(42), height: scale(42), borderRadius: scale(21), backgroundColor: '#044E3D' }}>
                                    <Video color="white" size={moderateScale(20)} />
                                </Center>
                                <Text style={{ color: '#FFFFFF', fontSize: moderateScale(16), fontWeight: '500' }}>Video Call</Text>
                            </TouchableOpacity>

                            <Box style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.06)', marginVertical: verticalScale(2) }} />

                            {/* 📞 CHOICE 2: Voice Call Option */}
                            <TouchableOpacity
                                onPress={() => void startCall(false)}
                                style={{ flexDirection: 'row', alignItems: 'center', gap: scale(14), paddingVertical: verticalScale(14) }}
                            >
                                <Center style={{ width: scale(42), height: scale(42), borderRadius: scale(21), backgroundColor: '#115E59' }}>
                                    <Phone color="white" size={moderateScale(18)} />
                                </Center>
                                <Text style={{ color: '#FFFFFF', fontSize: moderateScale(16), fontWeight: '500' }}>Voice Call</Text>
                            </TouchableOpacity>

                            {showTempAdminRole && <TouchableOpacity
                                onPress={() => {
                                    setCallMenuVisible(false);
                                    handleExportAndDeleteOldHistory();
                                }}
                                style={{ flexDirection: 'row', alignItems: 'center', gap: scale(14), paddingVertical: verticalScale(14) }}
                            >
                                <Center style={{ width: scale(42), height: scale(42), borderRadius: scale(21), backgroundColor: '#115E59' }}>
                                    <Trash2 color="#FCA5A5" size={moderateScale(18)} />
                                </Center>
                                <Text style={{ color: '#FFFFFF', fontSize: moderateScale(16), fontWeight: '500' }}>Export & Delete Old Records</Text>
                            </TouchableOpacity>
                            }
                        </Box>
                    </Pressable>
                </Modal>


            </ImageBackground>
        </KeyboardGestureArea>
        <VideoPlayerViewer
            visible={activeVideoUrl !== null}
            videoUrl={activeVideoUrl}
            onClose={() => setActiveVideoUrl(null)}
        />
        {/* Translation Modal */}
        <Modal
            visible={activeTranslation !== null}
            transparent={true}
            animationType="slide"
            statusBarTranslucent={true}
            presentationStyle="overFullScreen"
            onRequestClose={() => {
                setActiveTranslation(null);
                setIsReversibleTranslation(false);
            }}
        >
            {/* 🚀 KEYBOARD AVOIDING ENGINE: Prevents layout compression overlapping */}
            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                style={{ flex: 1 }}
            >
                <Box style={styles.modalBackdrop}>
                    <TouchableOpacity
                        style={StyleSheet.absoluteFill}
                        activeOpacity={1}
                        onPress={() => {
                            setActiveTranslation(null);
                            setIsReversibleTranslation(false);
                        }}
                    />

                    <Box style={styles.drawerContainer}>
                        <HStack style={styles.drawerHeader}>
                            <Text style={styles.drawerTitleText}>
                                {isReversibleTranslation ? "English Translation" : "Tamil Translation"}
                            </Text>
                            <TouchableOpacity
                                onPress={() => {
                                    setActiveTranslation(null);
                                    setIsReversibleTranslation(false);
                                }}
                                style={styles.closeCircle}
                            >
                                <X color="white" size={moderateScale(18)} />
                            </TouchableOpacity>
                        </HStack>

                        {/* 🚀 BOX GROWS NATURALLY WITH MULTILINE TEXT LENGTH */}
                        <Box style={styles.translationContentArea}>
                            <TextInput
                                value={editableText}
                                onChangeText={(text) => setEditableText(text)}
                                multiline={true}
                                scrollEnabled={true}
                                style={styles.editableTextInput}
                                placeholder="Type or edit text here..."
                                placeholderTextColor="rgba(255, 255, 255, 0.4)"
                                textAlignVertical="top"
                            />
                        </Box>

                        <VStack style={{ gap: verticalScale(10) }}>
                            {/* BUTTON 1: COPY TO CLIPBOARD */}
                            <TouchableOpacity
                                onPress={() => {
                                    if (!editableText.trim()) return;
                                    Clipboard.setString(editableText);
                                    setCopiedModalText(true);
                                    setTimeout(() => setCopiedModalText(false), 2000);
                                }}
                                activeOpacity={0.8}
                                style={[styles.copyClipboardButton, copiedModalText && { backgroundColor: '#10B981' }]}
                            >
                                <HStack style={{ alignItems: 'center', gap: scale(8) }}>
                                    {copiedModalText ? (
                                        <>
                                            <Check color="white" size={moderateScale(16)} />
                                            <Text style={styles.copyButtonText}>Copied!</Text>
                                        </>
                                    ) : (
                                        <>
                                            <Copy color="white" size={moderateScale(16)} />
                                            <Text style={styles.copyButtonText}>Copy to Clipboard</Text>
                                        </>
                                    )}
                                </HStack>
                            </TouchableOpacity>

                            {/* BUTTON 2: REVERSE CONVERT FROM TAMIL BACK TO ENGLISH */}
                            {!isReversibleTranslation && (
                                <TouchableOpacity
                                    onPress={async () => {
                                        if (isReverseTranslating || !editableText.trim()) return;
                                        setIsReverseTranslating(true);
                                        try {
                                            const englishResult = await translateTextPipeline(editableText, 'en');
                                            setEditableText(englishResult);
                                            setIsReversibleTranslation(true);
                                        } catch (err) {
                                            console.error("Reverse translation architecture failed:", err);
                                        } finally {
                                            setIsReverseTranslating(false);
                                        }
                                    }}
                                    activeOpacity={0.8}
                                    style={[styles.copyClipboardButton, { backgroundColor: '#022C22', borderWidth: 1, borderColor: '#E65100' }]}
                                    disabled={isReverseTranslating}
                                >
                                    <HStack style={{ alignItems: 'center', gap: scale(8) }}>
                                        {isReverseTranslating ? (
                                            <ActivityIndicator size="small" color="#E65100" />
                                        ) : (
                                            <>
                                                <Languages color="#E65100" size={moderateScale(16)} />
                                                <Text style={[styles.copyButtonText, { color: '#E65100' }]}>Convert Tamil to English</Text>
                                            </>
                                        )}
                                    </HStack>
                                </TouchableOpacity>
                            )}
                        </VStack>
                    </Box>
                </Box>
            </KeyboardAvoidingView>
        </Modal>
    </Box>


    );
}
const styles = StyleSheet.create({
    modalBackdrop: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'flex-end',
        alignItems: 'center'
    },
    drawerContainer: {
        width: SCREEN_WIDTH,
        backgroundColor: '#033F30',
        borderTopLeftRadius: scale(20),
        borderTopRightRadius: scale(20),
        paddingHorizontal: scale(20),
        paddingTop: verticalScale(16),
        // Max padding bottom buffer protection when keyboard displays
        paddingBottom: Platform.OS === 'ios' ? verticalScale(34) : verticalScale(24),
        borderTopWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.1)',
    },
    drawerHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: verticalScale(14),
    },
    drawerTitleText: {
        fontSize: moderateScale(16),
        fontWeight: 'bold',
        color: '#E65100',
    },
    closeCircle: {
        width: scale(28),
        height: scale(28),
        borderRadius: scale(14),
        backgroundColor: 'rgba(255, 255, 255, 0.1)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    translationContentArea: {
        backgroundColor: 'rgba(0, 0, 0, 0.2)',
        borderRadius: scale(10),
        padding: scale(10),
        width: '100%',
        marginBottom: verticalScale(16),
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.1)',

        // 🚀 DYNAMIC GROW CONSTANTS:
        height: 'auto',
        minHeight: verticalScale(90),
        maxHeight: verticalScale(160), // Caps growth before breaking viewport layouts
    },
    editableTextInput: {
        fontSize: moderateScale(15),
        color: '#F8FAFC',
        lineHeight: moderateScale(22),
        width: '100%',
        padding: scale(4),
    },
    translatedBodyText: {
        fontSize: moderateScale(15),
        color: '#F8FAFC',
        lineHeight: moderateScale(22),
    },
    copyClipboardButton: {
        backgroundColor: '#E65100',
        paddingVertical: verticalScale(12),
        borderRadius: scale(8),
        width: '100%',
        alignItems: 'center',
        justifyContent: 'center',
    },
    copyButtonText: {
        color: 'white',
        fontWeight: 'bold',
        fontSize: moderateScale(14),
    },
});
