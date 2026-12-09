import { Linking, Platform } from "react-native";
import * as Device from "expo-device";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";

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

export async function ensureNotificationChannels(): Promise<void> {
  if (Platform.OS !== "android") return;

  await Notifications.setNotificationChannelAsync("default", {
    name: "GyanDeep Academy",
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 250, 250, 250],
    sound: "default",
    enableVibrate: true,
    showBadge: false,
  });

  await Notifications.setNotificationChannelAsync("chat", {
    name: "Chat Messages",
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 200, 150, 200],
    sound: "default",
    enableVibrate: true,
    showBadge: true,
  });
}

export async function requestMandatoryNotificationPermission() {
  try {
    await ensureNotificationChannels();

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

async function getReadyExpoPushToken(): Promise<string | null> {
  const isExpoGo =
    Constants.appOwnership === "expo" ||
    Constants.executionEnvironment === "storeClient";

  if (isExpoGo) {
    throw new Error(
      "Remote push notifications require a development or production build.",
    );
  }

  if (!Device.isDevice) {
    throw new Error("A physical device is required.");
  }

  await ensureNotificationChannels();

  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted) {
    permission = await Notifications.requestPermissionsAsync();
  }

  if (!permission.granted) {
    throw new Error("Notification permission denied.");
  }

  const projectId =
    Constants.easConfig?.projectId ??
    Constants.expoConfig?.extra?.eas?.projectId;

  if (!projectId) {
    throw new Error("EAS project ID is missing.");
  }

  const tokenResponse = await Notifications.getExpoPushTokenAsync({
    projectId,
  });

  return tokenResponse.data || null;
}

export async function registerUserPushToken(instituteId: string): Promise<boolean> {
  try {
    if (!instituteId?.trim()) {
      throw new Error("Institute ID is required.");
    }

    const expoPushToken = await getReadyExpoPushToken();
    if (!expoPushToken) {
      throw new Error("Expo push token generation failed.");
    }

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      throw new Error("Authenticated user is required to save push token.");
    }

    const { error } = await supabase.from("push_tokens").upsert(
      {
        user_id: user.id,
        institute_id: instituteId,
        expo_push_token: expoPushToken,
        device_name: Device.deviceName ?? "Android device",
        platform: Platform.OS,
        is_active: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,expo_push_token" },
    );

    if (error) {
      throw error;
    }

    return true;
  } catch (error) {
    console.warn("[push] User push token registration skipped/failed:", error);
    return false;
  }
}

export async function registerTeacherPushNotifications(
  instituteId: string,
): Promise<boolean> {
  try {
    console.log("[push] Starting teacher push registration.");

    if (!instituteId?.trim()) {
      throw new Error("Institute ID is required.");
    }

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

    if (!Device.isDevice) {
      throw new Error("A physical device is required.");
    }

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

    await ensureNotificationChannels();

    let permission = await Notifications.getPermissionsAsync();
    console.log("[push] Current permission:", permission);

    if (!permission.granted) {
      permission = await Notifications.requestPermissionsAsync();
    }

    if (!permission.granted) {
      throw new Error("Notification permission denied.");
    }

    console.log("[push] Notification permission granted.");

    const projectId =
      Constants.easConfig?.projectId ??
      Constants.expoConfig?.extra?.eas?.projectId;

    if (!projectId) {
      throw new Error("EAS project ID is missing.");
    }

    console.log("[push] Project ID:", projectId);

    const tokenResponse = await Notifications.getExpoPushTokenAsync({
      projectId,
    });

    const expoPushToken = tokenResponse.data;

    if (!expoPushToken) {
      throw new Error("Expo push token generation failed.");
    }

    console.log("[push] Expo push token generated.");
    console.log("[push] Institute ID:", instituteId);

    // Also store in push_tokens table so chat notifications work seamlessly
    void registerUserPushToken(instituteId);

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

export function attachChatNotificationResponseListener(): () => void {
  const subscription = Notifications.addNotificationResponseReceivedListener(
    (response) => {
      const data = response.notification.request.content.data as {
        type?: string;
        roomId?: string;
        roomTitle?: string;
      };

      if (data?.type === "chat_message" && data.roomId) {
        router.push({
          pathname: "/chat",
          params: {
            roomId: data.roomId,
            roomTitle: data.roomTitle || "Chat",
          },
        } as never);
      }
    },
  );

  return () => subscription.remove();
}