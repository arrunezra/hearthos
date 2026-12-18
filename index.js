/**
 * @format
 */

import { AppRegistry } from 'react-native';
import 'react-native-get-random-values';
import App from './App';
import { name as appName } from './app.json';
import CustomShareHandler from './src/share/CustomShareHandler';
import { registerCallForegroundService } from './src/services/CallForegroundService';

registerCallForegroundService();

AppRegistry.registerComponent(appName, () => App);
AppRegistry.registerComponent('ShareMenuReceiver', () => CustomShareHandler);
