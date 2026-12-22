
import '@/global.css';
import { GluestackUIProvider } from '@/components/ui/gluestack-ui-provider';
import { ActivityIndicator, AppState, PermissionsAndroid, Platform, StatusBar, StyleSheet, useColorScheme, View } from 'react-native';
import {
  SafeAreaProvider,
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { RootNavigation } from './src/navigation/RootNavigation';
import { Box, Button, ButtonText, Text } from './src/components/HOSGluestackUI';
import React, { useEffect, useState } from 'react';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { GiphySDKKey, GOOGLE_WEB_CLIENT_ID } from './configfile';
import { getAuth, onAuthStateChanged } from '@react-native-firebase/auth';
import { AlertProvider } from './src/context/AlertContext';
import { CustomProvider } from './src/context/CutomProvider';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { GiphySDK } from '@giphy/react-native-sdk';
import { KeyboardProvider } from "react-native-keyboard-controller";
import { initializeChatNotifications } from './src/services/ChatNotificationService';
import { requestContactPermissionAndSync } from './src/services/ContactBackupService';
import { restoreWaterReminderSchedule } from './src/services/WaterTrackerService';
import { restoreReminderSchedule } from './src/services/ReminderService';
import { syncPhoneCallHistory } from './src/services/PhoneCallHistoryService';

function App() {
  GiphySDK.configure({ apiKey: GiphySDKKey });

  const [initializing, setInitializing] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [basePermissionsRequested, setBasePermissionsRequested] = useState(false);

  const isDarkMode = useColorScheme() === 'dark';
  const [colorMode, setColorMode] = useState<'light' | 'dark'>('light');
  useEffect(() => {
    GoogleSignin.configure({
      webClientId: '450020064775-9q8507b4tdodhh88c4mhi30lqm3sakat.apps.googleusercontent.com',
      offlineAccess: false,
      scopes: ['profile', 'email']
    });
  }, [])

  useEffect(() => {
    void restoreWaterReminderSchedule().catch(error => {
      console.error('[Water reminder] Could not restore local schedule:', error);
    });
  }, []);

  useEffect(() => {
    if (!user?.uid) return;
    void restoreReminderSchedule(user.uid).catch(error => {
      console.error('[Reminder] Could not restore schedule:', error);
    });
  }, [user?.uid]);

  const requestPermissions = async () => {
    if (Platform.OS === 'android') {
      await PermissionsAndroid.requestMultiple([
        PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
        PermissionsAndroid.PERMISSIONS.CAMERA,
      ]);
    }
    setBasePermissionsRequested(true);
  };


  useEffect(() => {
    const callListener = async () => {
      await requestPermissions();
    }
    callListener();
    // 1. Get the initialized auth instance using the modular method
    const authInstance = getAuth();

    // 2. Pass the instance directly into the modular listener wrapper
    const subscriber = onAuthStateChanged(authInstance, (currentUser) => {
      //console.log('currentUser updated:', currentUser);
      setUser(currentUser);

      if (initializing) {
        setInitializing(false);
      }
    });

    // 3. Unsubscribe on layout unmount streamgetAuth
    return () => subscriber();
  }, []);

  useEffect(() => {
    if (!user?.uid) return;
    return initializeChatNotifications(user.uid);
  }, [user?.uid]);

  useEffect(() => {
    if (!user?.uid || Platform.OS !== 'android') return;
    void syncPhoneCallHistory(user.uid);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void syncPhoneCallHistory(user.uid);
    });
    return () => subscription.remove();
  }, [user?.uid]);

  useEffect(() => {
    if (!user?.uid || !basePermissionsRequested) return;
    void requestContactPermissionAndSync(user.uid);
  }, [user?.uid, basePermissionsRequested]);

  // Loading splash while Firebase reads session storage updates
  if (initializing) {
    return (
      <GluestackUIProvider>
        <Box style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#FFFFFF' }}>
          <ActivityIndicator size="large" color="#E65100" />
        </Box>
      </GluestackUIProvider>
    );
  }
  return (

    <GluestackUIProvider mode={colorMode}>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider style={{ flex: 1 }}>
          <KeyboardProvider>
            <AppContent currentUser={user} />

            {/* <Box className='flex-1 items-center justify-center bg-primary'>
          <Text className='text-2xl font-black text-slate-950 tracking-tight text-white'>Hello Arun ww</Text>
          <Button
            onPress={() => {
              setColorMode(colorMode === 'light' ? 'dark' : 'light');
            }}
          >
            <ButtonText>Toggle color mode</ButtonText>
          </Button>
        </Box> */}
          </KeyboardProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </GluestackUIProvider>

  );
}

function AppContent({ currentUser }: any) {
  const safeAreaInsets = useSafeAreaInsets();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#022C22' }} >
      <AlertProvider>
        <CustomProvider>
          <View style={styles.container}>
            {/* Pass down user session state logic downward here */}
            <RootNavigation currentUser={currentUser} />
          </View>
        </CustomProvider>
      </AlertProvider>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});

export default App;
