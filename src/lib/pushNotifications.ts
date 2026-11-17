import { Platform } from "react-native";
import * as Device from "expo-device";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";

import { supabase } from "./supabase";

// Display notifications while the app is in the foreground.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export async function registerTeacherPushNotifications(
  instituteId: string,
): Promise<boolean> {
  try {
    console.log("[push] Starting teacher push registration.");

    // Validate institute ID.
    if (!instituteId?.trim()) {
      throw new Error("Institute ID is required.");
    }

    // Remote push notifications require a development or production build.
    const isExpoGo =
      Constants.appOwnership === "expo" ||
      Constants.executionEnvironment === "storeClient";

    console.log("[push] App ownership:", Constants.appOwnership);
    console.log(
      "[push] Execution environment:",
      Constants.executionEnvironment,
    );
    console.log("[push] Is Expo Go:", isExpoGo);

    if (isExpoGo) {
      throw new Error(
        "Remote push notifications require a development or production build.",
      );
    }

    // Push notifications require a physical device.
    if (!Device.isDevice) {
      throw new Error("A physical device is required.");
    }

    // Register the timetable notification action.
    await Notifications.setNotificationCategoryAsync("teacher_timetable", [
      {
        identifier: "CHECK_TIMETABLE",
        buttonTitle: "Check Timetable",
        options: {
          opensAppToForeground: true,
        },
      },
    ]);

    console.log("[push] Timetable notification category registered.");

    // Configure Android notification channel.
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", {
        name: "GyanDeep Academy",
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        sound: "default",
        enableVibrate: true,
        showBadge: false,
      });
    }

    // Check notification permissions.
    let permission = await Notifications.getPermissionsAsync();

    console.log("[push] Current permission:", permission);

    if (!permission.granted) {
      permission = await Notifications.requestPermissionsAsync();
    }

    if (!permission.granted) {
      throw new Error("Notification permission denied.");
    }

    console.log("[push] Notification permission granted.");

    // Resolve the EAS project ID.
    const projectId =
      Constants.easConfig?.projectId ??
      Constants.expoConfig?.extra?.eas?.projectId;

    if (!projectId) {
      throw new Error("EAS project ID is missing.");
    }

    console.log("[push] Project ID:", projectId);

    // Generate Expo push token.
    const tokenResponse = await Notifications.getExpoPushTokenAsync({
      projectId,
    });

    const expoPushToken = tokenResponse.data;

    if (!expoPushToken) {
      throw new Error("Expo push token generation failed.");
    }

    console.log("[push] Expo push token generated.");
    console.log("[push] Institute ID:", instituteId);

    // Register the token with Supabase.
    const { data, error } = await supabase.functions.invoke(
      "register-teacher-push-token",
      {
        body: {
          expoPushToken,
          deviceName: Device.deviceName ?? "Android device",
          instituteId,
        },
      },
    );

    console.log("[push] Edge Function response:", data);

    if (error) {
      const context = (error as { context?: Response }).context;
      let details = error.message;

      if (context) {
        try {
          const responseText = await context.clone().text();

          if (responseText) {
            details += `: ${responseText}`;
          }
        } catch {
          // Keep the original error.
        }
      }

      throw new Error(details);
    }

    if (!data?.success) {
      throw new Error(data?.error ?? "Teacher push-token registration failed.");
    }

    console.log("[push] Teacher device registered successfully.");

    return true;
  } catch (error) {
    console.error("[push] Registration failed:", error);
    return false;
  }
}
