import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  ImageBackground,
  StyleSheet,
  Text,
  View,
  StatusBar,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "../lib/supabase";

const FALLBACK_SPLASH_URL =
  "https://bilbhcqxbakcxbajsrci.supabase.co/storage/v1/object/public/splashscreen/splash.png";
const CACHE_KEY = "active_splash_url_cache";

type AppLoadingScreenProps = {
  message?: string;
  instituteId?: string;
};

export default function AppLoadingScreen({
  message = "Loading...",
  instituteId,
}: AppLoadingScreenProps) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [splashUrl, setSplashUrl] = useState<string>(FALLBACK_SPLASH_URL);

  useEffect(() => {
    let active = true;

    const loadActiveSplash = async () => {
      try {
        const cached = await AsyncStorage.getItem(CACHE_KEY);
        if (active && cached) setSplashUrl(cached);

        let query = supabase
          .from("institute_splash_screens")
          .select("id, image_url")
          .eq("is_active", true)
          .limit(1);

        if (instituteId) {
          query = query.eq("institute_id", instituteId);
        }

        const { data, error } = await query.maybeSingle();
        if (error || !data?.image_url) return;

        const versionedUrl = `${data.image_url}${
          data.image_url.includes("?") ? "&" : "?"
        }activeId=${encodeURIComponent(String(data.id))}`;

        if (active) setSplashUrl(versionedUrl);
        await AsyncStorage.setItem(CACHE_KEY, versionedUrl);
      } catch {
        // Keep cached or fallback image if offline
      }
    };

    void loadActiveSplash();
    return () => {
      active = false;
    };
  }, [instituteId]);

  return (
    <View style={styles.root}>
      <StatusBar hidden />

      <ImageBackground
        source={{ uri: splashUrl }}
        style={StyleSheet.absoluteFill}
        resizeMode="cover"
        accessibilityLabel="GyanDeep Academy splash screen"
      >
        <View
          style={[
            styles.loading,
            {
              top: height * 0.72,
              width,
              paddingBottom: insets.bottom,
            },
          ]}
        >
          <ActivityIndicator size="large" color="#2585F5" />
          <Text style={styles.loadingText}>{message}</Text>
        </View>
      </ImageBackground>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#F4F9FF" },
  loading: {
    position: "absolute",
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  loadingText: {
    fontSize: 16,
    color: "#526782",
    fontWeight: "500",
    letterSpacing: 0.3,
  },
});