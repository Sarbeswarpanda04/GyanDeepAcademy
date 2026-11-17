
import React from "react";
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

const SPLASH_IMAGE = {
  uri: "https://bilbhcqxbakcxbajsrci.supabase.co/storage/v1/object/public/splashscreen/splash.png",
};

type AppLoadingScreenProps = {
  message?: string;
};

export default function AppLoadingScreen({
  message = "Loading...",
}: AppLoadingScreenProps) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  return (
    <View style={styles.root}>
      <StatusBar hidden />

      <ImageBackground
        source={SPLASH_IMAGE}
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
  root: {
    flex: 1,
    backgroundColor: "#F4F9FF",
  },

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
