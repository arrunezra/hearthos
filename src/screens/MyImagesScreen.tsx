import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Modal, Platform, ScrollView, TextInput, TouchableOpacity, View } from 'react-native';
import axios from 'axios';
import FastImage from '@d11/react-native-fast-image';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { launchImageLibrary } from 'react-native-image-picker';
import { getAuth } from '@react-native-firebase/auth';
import { Eye, EyeOff, ImagePlus, LockKeyhole, Trash2, X } from 'lucide-react-native';
import { useFocusEffect } from '@react-navigation/native';
import { CaptureProtection } from 'react-native-capture-protection';
import { Box, HStack, Text, VStack } from '@/src/components/HOSGluestackUI';
import ScreenContainer from '@/src/components/ScreenContainer';
import { moderateScale, scale, verticalScale } from '@/src/utils/scaling';
import { API_BASE_URL_DEV } from '@/src/utils/environment';
import { getMyImageCachePath, getMyImagesCacheDirectory, pruneMyImageCache, readCachedMyImage, writeCachedMyImage } from '../services/MyImagesCache';

type PrivateImage = {
  id: number;
  name: string;
  mimeType: string;
  byteSize: number;
  createdAt: string;
  localUri?: string;
};

const API = `${API_BASE_URL_DEV}/my_images`;

async function authHeaders() {
  const user = getAuth().currentUser;
  if (!user) throw new Error('Sign in to use My Images.');
  return { Authorization: `Bearer ${await user.getIdToken()}` };
}

export default function MyImagesScreen({ navigation }: any) {
  const [checkingPassword, setCheckingPassword] = useState(true);
  const [passwordSet, setPasswordSet] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [unlockToken, setUnlockToken] = useState<string | null>(null);
  const [images, setImages] = useState<PrivateImage[]>([]);
  const [loadingImages, setLoadingImages] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [activeImage, setActiveImage] = useState<PrivateImage | null>(null);
  const localFiles = useRef<string[]>([]);
  const unlockTokenRef = useRef<string | null>(null);

  // A previously visited protected gallery can leave Android FLAG_SECURE on
  // the Activity. Clear it whenever this screen becomes active.
  useFocusEffect(useCallback(() => {
    void CaptureProtection.allow();
  }, []));

  const clearLocalFiles = useCallback(async () => {
    const paths = localFiles.current;
    localFiles.current = [];
    await Promise.all(paths.map(path => ReactNativeBlobUtil.fs.unlink(path).catch(() => undefined)));
  }, []);

  const loadImages = useCallback(async (sessionToken: string) => {
    setLoadingImages(true);
    await clearLocalFiles();
    try {
      const headers = await authHeaders();
      const response = await axios.post(`${API}/list.php`, { unlockToken: sessionToken }, { headers });
      const rows: PrivateImage[] = response.data?.data || [];
      const uid = getAuth().currentUser?.uid;
      if (!uid) throw new Error('Sign in to use My Images.');
      const cacheDirectory = await getMyImagesCacheDirectory();
      await pruneMyImageCache(cacheDirectory, uid, new Set(rows.map(row => row.id)));
      const loaded: PrivateImage[] = [];
      for (const row of rows) {
        const extension = row.mimeType === 'image/png' ? 'png' : row.mimeType === 'image/webp' ? 'webp' : row.mimeType === 'image/gif' ? 'gif' : 'jpg';
        const path = `${ReactNativeBlobUtil.fs.dirs.CacheDir}/my_image_${row.id}_${Date.now()}.${extension}`;
        const metadata = { id: row.id, mimeType: row.mimeType, byteSize: row.byteSize, createdAt: row.createdAt };
        const secureCachePath = getMyImageCachePath(cacheDirectory, uid, row.id);
        let imageBase64: string = (await readCachedMyImage(secureCachePath, uid, metadata)) || '';
        if (!imageBase64) {
          let downloaded = false;
          let lastDownloadError: unknown;
          for (let attempt = 0; attempt < 2 && !downloaded; attempt += 1) {
            try {
              // Buffer the server response, then persist only an authenticated
              // encrypted copy. The temporary plaintext copy is deleted on lock.
              const result = await ReactNativeBlobUtil.config({ timeout: 120000 }).fetch(
                'POST', `${API}/image.php`, {
                  ...headers,
                  'Content-Type': 'application/json',
                  'Accept-Encoding': 'identity',
                  'Cache-Control': 'no-cache',
                },
                JSON.stringify({ id: row.id, unlockToken: sessionToken }),
              );
              const status = result.info().status;
              if (status < 200 || status >= 300) throw new Error(`Image server returned HTTP ${status}: ${(await result.text()).slice(0, 180)}`);
              const responseBase64 = await result.base64();
              if (!responseBase64) throw new Error('Image server returned an empty image.');
              imageBase64 = responseBase64;
              await ReactNativeBlobUtil.fs.writeFile(path, imageBase64, 'base64');
              const file = await ReactNativeBlobUtil.fs.stat(path);
              if (Number(file.size) !== Number(row.byteSize)) throw new Error(`Image size mismatch (${file.size}/${row.byteSize} bytes).`);
              await writeCachedMyImage(secureCachePath, uid, metadata, imageBase64);
              downloaded = true;
            } catch (error) {
              lastDownloadError = error;
              imageBase64 = '';
              await ReactNativeBlobUtil.fs.unlink(path).catch(() => undefined);
              if (attempt === 0) await new Promise<void>(resolve => setTimeout(() => resolve(), 500));
            }
          }
          if (!downloaded) {
            throw new Error(lastDownloadError instanceof Error ? lastDownloadError.message : 'Image download was interrupted. Check your connection and unlock again.');
          }
        } else {
          await ReactNativeBlobUtil.fs.writeFile(path, imageBase64, 'base64');
          const file = await ReactNativeBlobUtil.fs.stat(path);
          if (Number(file.size) !== Number(row.byteSize)) {
            await ReactNativeBlobUtil.fs.unlink(path).catch(() => undefined);
            await ReactNativeBlobUtil.fs.unlink(secureCachePath).catch(() => undefined);
            throw new Error(`Cached image size mismatch (${file.size}/${row.byteSize} bytes). Unlock again while online to refresh the cache.`);
          }
        }
        localFiles.current.push(path);
        loaded.push({ ...row, localUri: `file://${path}` });
      }
      setImages(loaded);
    } catch (error: any) {
      Alert.alert('My Images', error?.response?.data?.message || error?.message || 'Could not load your images.');
      setImages([]);
    } finally {
      setLoadingImages(false);
    }
  }, [clearLocalFiles]);

  useEffect(() => {
    let active = true;
    void ReactNativeBlobUtil.fs.ls(ReactNativeBlobUtil.fs.dirs.CacheDir)
      .then(entries => Promise.all(entries.filter(name => name.startsWith('my_image_')).map(name => ReactNativeBlobUtil.fs.unlink(`${ReactNativeBlobUtil.fs.dirs.CacheDir}/${name}`).catch(() => undefined))))
      .catch(() => undefined);
    (async () => {
      try {
        const headers = await authHeaders();
        const response = await axios.get(`${API}/password_status.php`, { headers });
        if (active) setPasswordSet(response.data?.passwordSet === true);
      } catch (error: any) {
        Alert.alert('My Images unavailable', error?.response?.data?.message || error?.message || 'Could not connect to the secure image service.');
      } finally {
        if (active) setCheckingPassword(false);
      }
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    unlockTokenRef.current = unlockToken;
  }, [unlockToken]);

  useEffect(() => () => {
    void clearLocalFiles();
    const user = getAuth().currentUser;
    const token = unlockTokenRef.current;
    if (token && user) {
      void user.getIdToken().then(idToken => axios.post(`${API}/lock.php`, { unlockToken: token }, { headers: { Authorization: `Bearer ${idToken}` } })).catch(() => undefined);
    }
  }, [clearLocalFiles]);

  const createPassword = async () => {
    if (password.length < 8) { Alert.alert('Password too short', 'Use at least 8 characters.'); return; }
    if (password !== confirmPassword) { Alert.alert('Passwords do not match', 'Enter the same password twice.'); return; }
    try {
      const headers = await authHeaders();
      await axios.post(`${API}/set_password.php`, { password }, { headers });
      setPasswordSet(true);
      setPassword('');
      setConfirmPassword('');
      Alert.alert('Password created', 'Your My Images password is ready. Enter it to unlock the screen.');
    } catch (error: any) {
      Alert.alert('Could not create password', error?.response?.data?.message || error?.message || 'Please try again.');
    }
  };

  const unlock = async () => {
    if (!password) return;
    try {
      const headers = await authHeaders();
      const response = await axios.post(`${API}/verify_password.php`, { password }, { headers });
      const sessionToken = response.data?.unlockToken;
      if (!sessionToken) throw new Error('The secure image service did not return an unlock session.');
      setPassword('');
      setUnlockToken(sessionToken);
      await loadImages(sessionToken);
    } catch (error: any) {
      Alert.alert('Could not unlock My Images', error?.response?.data?.message || error?.message || 'Check your password and try again.');
    }
  };

  const lockScreen = async () => {
    const token = unlockToken;
    setUnlockToken(null);
    setImages([]);
    setActiveImage(null);
    await clearLocalFiles();
    const user = getAuth().currentUser;
    if (token && user) {
      try {
        await axios.post(`${API}/lock.php`, { unlockToken: token }, { headers: await authHeaders() });
      } catch { /* The server session expires automatically after 15 minutes. */ }
    }
  };

  const addImages = async () => {
    if (!unlockToken || uploading) return;
    const selection = await launchImageLibrary({ mediaType: 'photo', selectionLimit: 0, quality: 1 });
    if (selection.didCancel || !selection.assets?.length) return;
    setUploading(true);
    try {
      const headers = await authHeaders();
      for (const asset of selection.assets) {
        if (!asset.uri) continue;
        const body = new FormData();
        body.append('unlockToken', unlockToken);
        body.append('file', {
          uri: asset.uri,
          type: asset.type || 'image/jpeg',
          name: asset.fileName || `image_${Date.now()}.jpg`,
        } as any);
        await axios.post(`${API}/upload.php`, body, {
          headers: { ...headers, 'Content-Type': 'multipart/form-data' },
          timeout: 120000,
        });
      }
      await loadImages(unlockToken);
      Alert.alert('Images saved', `${selection.assets.length} image(s) encrypted and saved.`);
    } catch (error: any) {
      Alert.alert('Upload failed', error?.response?.data?.message || error?.message || 'Could not upload the selected images.');
    } finally {
      setUploading(false);
    }
  };

  const deleteImage = (image: PrivateImage) => Alert.alert('Delete image?', `Delete “${image.name}” from My Images?`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: async () => {
      try {
        await axios.post(`${API}/delete.php`, { id: image.id, unlockToken }, { headers: await authHeaders() });
        const uid = getAuth().currentUser?.uid;
        if (uid) {
          const cacheDirectory = await getMyImagesCacheDirectory();
          await ReactNativeBlobUtil.fs.unlink(getMyImageCachePath(cacheDirectory, uid, image.id)).catch(() => undefined);
        }
        await loadImages(unlockToken!);
      } catch (error: any) {
        Alert.alert('Delete failed', error?.response?.data?.message || error?.message || 'Could not delete this image.');
      }
    } },
  ]);

  return <ScreenContainer showHeader headerTitle="My Images" headerTheme="green" role="user" scrollable={false} backgroundColor="#022C22" onBackPress={() => navigation.goBack()}>
    {checkingPassword ? <ActivityIndicator style={{ marginTop: verticalScale(28) }} color="#34D399" /> : !unlockToken ? (
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingHorizontal: scale(14), paddingVertical: verticalScale(12) }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
      >
      <VStack style={{ gap: verticalScale(12) }}>
        <Box style={{ alignSelf: 'center', width: scale(60), height: scale(60), borderRadius: scale(20), marginBottom: verticalScale(8) }} className="bg-emerald-800 items-center justify-center"><LockKeyhole color="#A7F3D0" size={scale(28)} /></Box>
        <Text style={{ textAlign: 'center', fontSize: moderateScale(22) }} className="font-bold text-white">{passwordSet ? 'Unlock My Images' : 'Create a My Images password'}</Text>
        <Text style={{ textAlign: 'center', fontSize: moderateScale(13) }} className="text-emerald-100">
          {passwordSet ? 'Enter your private password to decrypt and view your images.' : 'Create a separate password with at least 8 characters. Keep it safe; it protects access to this private gallery.'}
        </Text>
        <HStack style={{ marginTop: verticalScale(8), borderRadius: scale(14), backgroundColor: '#F8FAFC', minHeight: verticalScale(52), alignItems: 'center', paddingRight: scale(12) }}>
          <TextInput
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={passwordSet ? 'My Images password' : 'Create password (8+ characters)'}
            placeholderTextColor="#94A3B8"
            returnKeyType={passwordSet ? 'done' : 'next'}
            blurOnSubmit={passwordSet}
            style={{ flex: 1, color: '#0F172A', paddingHorizontal: scale(16), minHeight: verticalScale(52), fontSize: moderateScale(15) }}
            accessibilityLabel={passwordSet ? 'My Images password' : 'Create My Images password'}
          />
          <TouchableOpacity onPress={() => setShowPassword(value => !value)} hitSlop={10} accessibilityRole="button" accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}>
            {showPassword ? <EyeOff color="#475569" size={scale(20)} /> : <Eye color="#475569" size={scale(20)} />}
          </TouchableOpacity>
        </HStack>
        {!passwordSet && <HStack style={{ borderRadius: scale(14), backgroundColor: '#F8FAFC', minHeight: verticalScale(52), alignItems: 'center', paddingRight: scale(12) }}>
          <TextInput
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            secureTextEntry={!showConfirmPassword}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="Confirm password"
            placeholderTextColor="#94A3B8"
            returnKeyType="done"
            onSubmitEditing={() => void createPassword()}
            style={{ flex: 1, color: '#0F172A', paddingHorizontal: scale(16), minHeight: verticalScale(52), fontSize: moderateScale(15) }}
            accessibilityLabel="Confirm My Images password"
          />
          <TouchableOpacity onPress={() => setShowConfirmPassword(value => !value)} hitSlop={10} accessibilityRole="button" accessibilityLabel={showConfirmPassword ? 'Hide confirmation password' : 'Show confirmation password'}>
            {showConfirmPassword ? <EyeOff color="#475569" size={scale(20)} /> : <Eye color="#475569" size={scale(20)} />}
          </TouchableOpacity>
        </HStack>}
        <TouchableOpacity onPress={() => void (passwordSet ? unlock() : createPassword())} style={{ marginTop: verticalScale(4), minHeight: verticalScale(50), borderRadius: scale(14), backgroundColor: '#047857', alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: moderateScale(15) }} className="font-bold text-white">{passwordSet ? 'Unlock' : 'Create password'}</Text>
        </TouchableOpacity>
      </VStack>
      </ScrollView>
      </KeyboardAvoidingView>
    ) : (
      <VStack style={{ flex: 1, gap: verticalScale(10) }}>
        <HStack style={{ gap: scale(8) }}>
          <TouchableOpacity onPress={() => void addImages()} disabled={uploading} style={{ flex: 1, minHeight: verticalScale(46), borderRadius: scale(13), backgroundColor: '#047857', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: scale(8), opacity: uploading ? 0.65 : 1 }}>
            {uploading ? <ActivityIndicator color="white" /> : <ImagePlus color="white" size={scale(18)} />}
            <Text style={{ fontSize: moderateScale(14) }} className="font-bold text-white">{uploading ? 'Encrypting and uploading…' : 'Add images'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => void lockScreen()} style={{ width: scale(48), borderRadius: scale(13), backgroundColor: '#334155', alignItems: 'center', justifyContent: 'center' }} accessibilityLabel="Lock My Images">
            <LockKeyhole color="white" size={scale(19)} />
          </TouchableOpacity>
        </HStack>
        <Text style={{ fontSize: moderateScale(12) }} className="text-emerald-100">{images.length} encrypted image(s)</Text>
        {loadingImages ? <ActivityIndicator color="#34D399" style={{ marginTop: verticalScale(20) }} /> : <FlatList
          data={images}
          keyExtractor={item => String(item.id)}
          numColumns={3}
          contentContainerStyle={{ paddingBottom: verticalScale(18), flexGrow: 1 }}
          ListEmptyComponent={<Text style={{ paddingVertical: verticalScale(32), textAlign: 'center' }} className="text-slate-300">No images yet. Tap Add images to choose from your gallery.</Text>}
          renderItem={({ item }) => <View style={{ width: '33.333%', aspectRatio: 1, padding: scale(3) }}>
            <TouchableOpacity onPress={() => setActiveImage(item)} onLongPress={() => deleteImage(item)} delayLongPress={550} style={{ flex: 1, borderRadius: scale(10), overflow: 'hidden', backgroundColor: '#033F30' }}>
              {item.localUri && <FastImage source={{ uri: item.localUri }} style={{ width: '100%', height: '100%' }} resizeMode={FastImage.resizeMode.cover} />}
            </TouchableOpacity>
            <TouchableOpacity onPress={() => deleteImage(item)} style={{ position: 'absolute', top: scale(7), right: scale(7), width: scale(28), height: scale(28), borderRadius: scale(14), backgroundColor: 'rgba(15,23,42,0.75)', alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={`Delete ${item.name}`}>
              <Trash2 color="white" size={scale(14)} />
            </TouchableOpacity>
          </View>}
        />}
      </VStack>
    )}
    <Modal visible={!!activeImage} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setActiveImage(null)}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.96)', justifyContent: 'center' }}>
        <TouchableOpacity onPress={() => setActiveImage(null)} style={{ position: 'absolute', zIndex: 2, top: verticalScale(40), right: scale(18), width: scale(42), height: scale(42), borderRadius: scale(21), backgroundColor: '#334155', alignItems: 'center', justifyContent: 'center' }}><X color="white" size={scale(21)} /></TouchableOpacity>
        {activeImage?.localUri && <FastImage source={{ uri: activeImage.localUri }} style={{ width: '100%', height: '80%' }} resizeMode={FastImage.resizeMode.contain} />}
      </View>
    </Modal>
  </ScreenContainer>;
}
