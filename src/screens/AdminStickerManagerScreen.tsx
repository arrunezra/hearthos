import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, TouchableOpacity } from 'react-native';
import axios from 'axios';
import FastImage from '@d11/react-native-fast-image';
import LottieView from 'lottie-react-native';
import { doc, getDoc, getFirestore } from '@react-native-firebase/firestore';
import { getAuth } from '@react-native-firebase/auth';
import { Check, CircleSlash2, RotateCcw } from 'lucide-react-native';

import { Box, Center, HStack, Text, VStack } from '@/src/components/HOSGluestackUI';
import ScreenContainer from '@/src/components/ScreenContainer';
import { API_BASE_URL_DEV } from '@/src/utils/environment';
import { moderateScale, scale, verticalScale } from '@/src/utils/scaling';

type StickerStatus = 'active' | 'inactive';
interface ManagedSticker {
  id: string;
  name?: string;
  type?: string;
  url: string;
  rating?: string;
  is_active?: number | string;
}

const LIST_API = `${API_BASE_URL_DEV}/stickers/get_stickers.php`;
const STATUS_API = `${API_BASE_URL_DEV}/stickers/set_sticker_status.php`;
const PAGE_SIZE = 50;

export default function AdminStickerManagerScreen() {
  const [status, setStatus] = useState<StickerStatus>('inactive');
  const [stickers, setStickers] = useState<ManagedSticker[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const requestLock = useRef(false);

  const loadStickers = useCallback(async (requestedPage = 1) => {
    if (requestLock.current) return;
    requestLock.current = true;
    if (requestedPage === 1) setLoading(true);
    else setLoadingMore(true);

    try {
      const uid = getAuth().currentUser?.uid;
      if (!uid) throw new Error('Sign in as an administrator first.');
      const profile = await getDoc(doc(getFirestore(), 'users', uid));
      if (profile.data()?.role !== 'admin') throw new Error('Admin access is required.');

      const response = await axios.get(LIST_API, {
        params: {
          page: requestedPage,
          limit: PAGE_SIZE,
          role: 'admin',
          rating: 'all',
          is_sticker: 1,
          status,
        },
      });
      if (response.data?.status !== 'success') {
        throw new Error(response.data?.message || 'Could not load stickers.');
      }

      const rows: ManagedSticker[] = response.data.data || [];
      setStickers(previous => requestedPage === 1 ? rows : [...previous, ...rows]);
      setPage(requestedPage);
      setHasMore(response.data.hasMore === true);
    } catch (error: any) {
      Alert.alert('Sticker manager', error?.response?.data?.message || error?.message || 'Could not load stickers.');
    } finally {
      requestLock.current = false;
      setLoading(false);
      setLoadingMore(false);
    }
  }, [status]);

  useEffect(() => {
    setStickers([]);
    setPage(1);
    setHasMore(false);
    void loadStickers(1);
  }, [loadStickers]);

  const confirmStatusChange = (sticker: ManagedSticker) => {
    const nextActive = status === 'inactive';
    const action = nextActive ? 'enable' : 'disable';
    Alert.alert(
      `${nextActive ? 'Enable' : 'Disable'} sticker?`,
      `“${sticker.name || 'This sticker'}” will be ${nextActive ? 'available' : 'hidden'} in the sticker picker.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: nextActive ? 'Enable' : 'Disable',
          style: nextActive ? 'default' : 'destructive',
          onPress: async () => {
            setUpdatingId(sticker.id);
            try {
              const response = await axios.post(STATUS_API, {
                sticker_id: sticker.id,
                is_active: nextActive ? 1 : 0,
              });
              if (response.data?.status !== 'success') {
                throw new Error(response.data?.message || `Could not ${action} sticker.`);
              }
              setStickers(previous => previous.filter(item => item.id !== sticker.id));
            } catch (error: any) {
              Alert.alert('Update failed', error?.response?.data?.message || error?.message || `Could not ${action} sticker.`);
            } finally {
              setUpdatingId(null);
            }
          },
        },
      ],
    );
  };

  const changeStatus = (nextStatus: StickerStatus) => {
    if (nextStatus === status) return;
    setStickers([]);
    setPage(1);
    setHasMore(false);
    setStatus(nextStatus);
  };

  return (
    <ScreenContainer showHeader headerTitle="Manage Stickers" headerTheme="green" role="admin" scrollable={false}>
      <VStack style={{ flex: 1, gap: verticalScale(12) }}>
        <Text style={{ fontSize: moderateScale(13) }} className="text-slate-300">
          Enable or disable stickers shown in chat.
        </Text>

        <HStack style={{ gap: scale(8), padding: scale(4), borderRadius: scale(14), backgroundColor: 'rgba(0,0,0,0.2)' }}>
          {(['inactive', 'active'] as const).map(tab => {
            const selected = status === tab;
            return (
              <TouchableOpacity
                key={tab}
                onPress={() => changeStatus(tab)}
                disabled={loading || loadingMore}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                style={{ flex: 1, paddingVertical: verticalScale(10), borderRadius: scale(11), backgroundColor: selected ? '#0F766E' : 'transparent' }}
              >
                <Text style={{ textAlign: 'center', fontSize: moderateScale(13) }} className={selected ? 'font-bold text-white' : 'font-semibold text-slate-400'}>
                  {tab === 'inactive' ? 'Disabled' : 'Enabled'}
                </Text>
              </TouchableOpacity>
            );
          })}
        </HStack>

        {loading ? (
          <Center style={{ flex: 1 }}><ActivityIndicator size="large" color="#34D399" /></Center>
        ) : (
          <FlatList
            style={{ flex: 1 }}
            data={stickers}
            keyExtractor={item => item.id}
            onRefresh={() => void loadStickers(1)}
            refreshing={loading}
            onEndReached={() => {
              if (hasMore && !loadingMore && !requestLock.current) void loadStickers(page + 1);
            }}
            onEndReachedThreshold={0.35}
            contentContainerStyle={{ gap: verticalScale(10), paddingBottom: verticalScale(18), flexGrow: 1 }}
            ListEmptyComponent={
              <Center style={{ flex: 1, paddingVertical: verticalScale(48), gap: verticalScale(10) }}>
                <CircleSlash2 size={scale(34)} color="#64748B" />
                <Text style={{ fontSize: moderateScale(14) }} className="text-slate-400">
                  {status === 'inactive' ? 'No disabled stickers.' : 'No enabled stickers.'}
                </Text>
              </Center>
            }
            ListFooterComponent={loadingMore ? <ActivityIndicator color="#34D399" style={{ marginVertical: verticalScale(12) }} /> : null}
            renderItem={({ item }) => (
              <HStack style={{ alignItems: 'center', gap: scale(12), padding: scale(10), borderRadius: scale(16), borderWidth: 1, borderColor: 'rgba(167,243,208,0.12)', backgroundColor: 'rgba(255,255,255,0.06)' }}>
                <Center style={{ width: scale(60), height: scale(60), padding: scale(4), borderRadius: scale(13), backgroundColor: 'rgba(0,0,0,0.18)' }}>
                  {item.type === 'lottie' ? (
                    <LottieView source={{ uri: item.url }} style={{ width: '100%', height: '100%' }} autoPlay loop />
                  ) : (
                    <FastImage source={{ uri: item.url }} style={{ width: '100%', height: '100%', borderRadius: scale(10) }} resizeMode={FastImage.resizeMode.contain} />
                  )}
                </Center>

                <VStack style={{ flex: 1, gap: verticalScale(3) }}>
                  <Text numberOfLines={1} style={{ fontSize: moderateScale(14) }} className="font-bold text-white">{item.name || 'Sticker'}</Text>
                  <Text numberOfLines={1} style={{ fontSize: moderateScale(11) }} className="text-slate-400">
                    {(item.type || 'image').toUpperCase()} · {(item.rating || 'NORMAL').toUpperCase()}
                  </Text>
                </VStack>

                <TouchableOpacity
                  disabled={updatingId === item.id}
                  onPress={() => confirmStatusChange(item)}
                  accessibilityRole="button"
                  accessibilityLabel={status === 'inactive' ? `Enable ${item.name || 'sticker'}` : `Disable ${item.name || 'sticker'}`}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: scale(5), paddingHorizontal: scale(11), paddingVertical: verticalScale(9), borderRadius: scale(11), backgroundColor: status === 'inactive' ? '#047857' : '#7F1D1D', opacity: updatingId === item.id ? 0.6 : 1 }}
                >
                  {updatingId === item.id ? <ActivityIndicator size="small" color="white" /> : status === 'inactive' ? <RotateCcw size={scale(15)} color="white" /> : <Check size={scale(15)} color="white" />}
                  <Text style={{ fontSize: moderateScale(11) }} className="font-bold text-white">{status === 'inactive' ? 'Enable' : 'Disable'}</Text>
                </TouchableOpacity>
              </HStack>
            )}
          />
        )}
      </VStack>
    </ScreenContainer>
  );
}
