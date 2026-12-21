/**
 * @format
 */

import { AppRegistry } from 'react-native';
import 'react-native-get-random-values';
import App from './App';
import { name as appName } from './app.json';
import CustomShareHandler from './src/share/CustomShareHandler';
import { registerCallForegroundService } from './src/services/CallForegroundService';
import notifee from '@notifee/react-native';
import { handleReminderEvent } from './src/services/ReminderService';

registerCallForegroundService();
notifee.onBackgroundEvent(handleReminderEvent);
notifee.onForegroundEvent(handleReminderEvent);

AppRegistry.registerComponent(appName, () => App);
AppRegistry.registerComponent('ShareMenuReceiver', () => CustomShareHandler);
