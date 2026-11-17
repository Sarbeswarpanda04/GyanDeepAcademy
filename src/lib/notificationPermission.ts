import * as Notifications from "expo-notifications";
import { Platform, Linking } from "react-native";

export async function requestMandatoryNotificationPermission() {
  try {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", {
        name: "General Notifications",
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        sound: "default",
      });
    }

    let permission = await Notifications.getPermissionsAsync();

    if (!permission.granted) {
      permission = await Notifications.requestPermissionsAsync();
    }

    if (permission.granted) {
      return {
        granted: true,
        needsSettings: false,
      };
    }

    return {
      granted: false,
      needsSettings: !permission.canAskAgain,
    };
  } catch (error) {
    console.error("[push] Permission error:", error);

    return {
      granted: false,
      needsSettings: false,
    };
  }
}

export async function openNotificationSettings() {
  await Linking.openSettings();
}