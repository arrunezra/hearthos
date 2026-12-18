import React, { useState } from 'react';
import { Alert, Linking, TextInput, TouchableOpacity } from 'react-native';
import { Phone } from 'lucide-react-native';
import { HStack, Text, VStack } from '@/src/components/HOSGluestackUI';
import ScreenContainer from '@/src/components/ScreenContainer';
import { moderateScale, scale, verticalScale } from '@/src/utils/scaling';

export default function PhoneDialerScreen() {
  const [number, setNumber] = useState('');
  const startCall = async () => {
    const cleanNumber = number.trim();
    if (!cleanNumber) {
      Alert.alert('Enter a phone number', 'Type a number to open it in your phone dialer.');
      return;
    }
    try {
      await Linking.openURL(`tel:${encodeURIComponent(cleanNumber)}`);
    } catch (error) {
      Alert.alert('Could not open phone dialer', 'Check that this device has a phone app available.');
    }
  };

  return <ScreenContainer showHeader headerTitle="Phone Call" headerTheme="green" scrollable={false}>
    <VStack style={{ flex: 1, justifyContent: 'center', gap: verticalScale(18), paddingHorizontal: scale(12) }}>
      <Text style={{ textAlign: 'center', fontSize: moderateScale(15) }} className="text-slate-300">
        Enter a number. Your phone dialer will open so you can confirm the call.
      </Text>
      <TextInput
        value={number}
        onChangeText={setNumber}
        keyboardType="phone-pad"
        placeholder="Phone number"
        placeholderTextColor="#94A3B8"
        accessibilityLabel="Phone number"
        style={{ minHeight: verticalScale(58), borderRadius: scale(16), paddingHorizontal: scale(18), backgroundColor: '#F8FAFC', color: '#0F172A', fontSize: moderateScale(22), textAlign: 'center' }}
      />
      <TouchableOpacity onPress={() => void startCall()} accessibilityRole="button" style={{ borderRadius: scale(16), padding: scale(16), backgroundColor: '#047857' }}>
        <HStack style={{ gap: scale(10) }} className="items-center justify-center">
          <Phone color="white" size={scale(20)} />
          <Text style={{ fontSize: moderateScale(16) }} className="font-bold text-white">Open phone dialer</Text>
        </HStack>
      </TouchableOpacity>
    </VStack>
  </ScreenContainer>;
}
