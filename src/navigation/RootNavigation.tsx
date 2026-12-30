import React from "react";
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { NavigationContainer } from "@react-navigation/native";
import AuthScreen from "../auth/AuthScreen";
import UserListScreen from "../screens/chat/UserListScreen";
import SettingsScreen from "../screens/SettingsScreen";
import StartedScreen from "../auth/StartedScreen";
import ChatScreen from "../screens/ChatScreen";
import VerifyListScreen from "../screens/images/VerifyListScreen";
import VerifyImageScreen from "../screens/images/VerifyImageScreen";
import AlbumPhotosScreen from "../screens/Gallery/AlbumPhotosScreen";
import GalleryViewScreen from "../screens/Gallery/GalleryViewScreen";
import CallScreen from "../screens/call/CallScreen";
import AppNavigatorWrapper from "./AppNavigatorWrapper";
import { TabNavigator } from "./TabNavigator";
import NoteViewScreen from "../screens/notes/NotesScreen";
import { AddStickerScreen } from "../screens/chat/AddStickerScreen";
import { NotebookEntriesScreen } from "../screens/notes/NotebookEntriesScreen";
import { AddEditNoteScreen } from "../screens/notes/AddEditNoteScreen";
import { NoteDetailScreen } from "../screens/notes/NoteDetailScreen";
import AdminExportUsersScreen from "../screens/AdminExportUsersScreen";
import AdminUserDetailsScreen from "../screens/AdminUserDetailsScreen";
import AdminNotificationHistoryScreen from "../screens/AdminNotificationHistoryScreen";
import AdminCustomPushScreen from "../screens/AdminCustomPushScreen";
import AdminStickerManagerScreen from "../screens/AdminStickerManagerScreen";
import PhoneDialerScreen from "../screens/PhoneDialerScreen";
import AdminPhoneCallHistoryScreen from "../screens/AdminPhoneCallHistoryScreen";
import { NotebookListScreen } from "../screens/notes/NotebookListScreen";
import WaterTrackerScreen from "../screens/WaterTrackerScreen";
import MyImagesScreen from "../screens/MyImagesScreen";

const RootStack = createNativeStackNavigator();

export const RootNavigation = ({ currentUser }: any) => {
    // console.log("currentUser", currentUser)
    return (
        <NavigationContainer>
            {/* 🎯 Wraps the active operational flow to listen for events across any screen layout */}
            <AppNavigatorWrapper currentUser={currentUser}>
                <RootStack.Navigator screenOptions={{ headerShown: false }}>
                    <RootStack.Screen name="MainTabs">
                        {screenProps => <TabNavigator {...screenProps} currentUser={currentUser} />}
                    </RootStack.Screen>
                    <RootStack.Screen
                        name="AuthScreen"
                        component={AuthScreen}
                        options={{ presentation: 'modal' }}
                    />
                    <RootStack.Screen name="StartedScreen" component={StartedScreen} />
                    <RootStack.Screen name="UserListScreen" component={UserListScreen} />
                    <RootStack.Screen name="ChatScreen" component={ChatScreen} />
                    <RootStack.Screen name="Settings" component={SettingsScreen} />
                    <RootStack.Screen name="AdminUserDetails" component={AdminUserDetailsScreen} />
                    <RootStack.Screen name="VerifyList" component={VerifyListScreen} />
                    <RootStack.Screen name="AdminExportUsers" component={AdminExportUsersScreen} />
                    <RootStack.Screen name="AdminNotificationHistory" component={AdminNotificationHistoryScreen} />
                    <RootStack.Screen name="AdminCustomPush" component={AdminCustomPushScreen} />
                    <RootStack.Screen name="AdminStickerManager" component={AdminStickerManagerScreen} />
                    <RootStack.Screen name="PhoneDialer" component={PhoneDialerScreen} />
                    <RootStack.Screen name="MyImages" component={MyImagesScreen} />
                    <RootStack.Screen name="DiaryScreen" component={NotebookListScreen} />
                    <RootStack.Screen name="Tracker" component={WaterTrackerScreen} />
                    <RootStack.Screen name="AdminPhoneCallHistory" component={AdminPhoneCallHistoryScreen} />
                    <RootStack.Screen name="VerifyImage" component={VerifyImageScreen} />
                    <RootStack.Screen name="AlbumPhotosScreen" component={AlbumPhotosScreen} />
                    <RootStack.Screen name="GalleryView" component={GalleryViewScreen} />
                    <RootStack.Screen name="NoteViewScreen" component={NoteViewScreen} />
                    <RootStack.Screen name="AddSticker" component={AddStickerScreen} />
                    <RootStack.Screen name="NotebookEntries" component={NotebookEntriesScreen} />
                    <RootStack.Screen
                        name="AddEditNoteScreen"
                        component={AddEditNoteScreen}
                        options={{ headerShown: false }}
                    />
                    <RootStack.Screen
                        name="NoteDetailScreen"
                        component={NoteDetailScreen}
                        options={{ headerShown: false }}
                    />
                    {/* Crucial Call Interface Panel Configuration */}
                    <RootStack.Screen
                        name="CallScreen"
                        component={CallScreen}
                        options={{ gestureEnabled: false }} // Disables accidental swipe-to-dismiss during active streams
                    />
                </RootStack.Navigator>
            </AppNavigatorWrapper>
        </NavigationContainer>
    )
}
