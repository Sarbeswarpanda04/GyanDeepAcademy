import React, { useCallback, useEffect, useState } from "react";
import {
  Image,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../lib/supabase";

const PURPLE_DARK = "#44109D";
const PINK = "#E94D88";
const PINK_DARK = "#C82D69";
const PINK_SOFT = "#FFE0EC";
const WHITE = "#FFFFFF";
const MUTED = "#F7E6FF";
const HEADER_GRADIENT = ["#D93877", "#8B1EC4", PURPLE_DARK] as const;

type InstituteBrand = {
  name: string;
  logo_url: string | null;
};

type Props = {
  subtitle?: string;
};

export default function InstituteHeader({
  subtitle = "Institute account",
}: Props) {
  const insets = useSafeAreaInsets();
  const [brand, setBrand] = useState<InstituteBrand>({
    name: "GyanDeep Academy",
    logo_url: null,
  });

  // Live clock
  const [currentTime, setCurrentTime] = useState(new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  const formattedTime = currentTime.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  const formattedDate = currentTime.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  // Load institute branding
  const loadBrand = useCallback(async () => {
    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) throw authError;
      if (!user) return;

      const { data: membership, error: membershipError } =
        await supabase
          .from("institute_members")
          .select("institute_id")
          .eq("user_id", user.id)
          .limit(1)
          .maybeSingle();

      if (membershipError) throw membershipError;
      if (!membership) return;

      const { data, error } = await supabase
        .from("institutes")
        .select("name, logo_url")
        .eq("id", membership.institute_id)
        .maybeSingle();

      if (error) throw error;
      if (!data) return;

      let logoUrl: string | null = data.logo_url ?? null;

      // Support public URLs and private Storage object paths.
      if (logoUrl && !/^https?:\/\//i.test(logoUrl)) {
        const { data: signedData, error: signedError } =
          await supabase.storage
            .from("institute-assets")
            .createSignedUrl(logoUrl, 3600);

        logoUrl =
          signedError || !signedData
            ? null
            : signedData.signedUrl;
      }

      setBrand({
        name: data.name?.trim() || "GyanDeep Academy",
        logo_url: logoUrl,
      });
    } catch (error) {
      console.warn("Unable to load institute branding:", error);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadBrand();
    }, [loadBrand])
  );

  return (
    <LinearGradient
      colors={HEADER_GRADIENT}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.wrapper}
    >
      <StatusBar
        barStyle="light-content"
        backgroundColor={PINK_DARK}
        translucent={false}
      />

      <View
        style={[
          styles.container,
          { paddingTop: Math.max(insets.top, 12) + 8 },
        ]}
      >
        {/* Institute logo */}
        <View style={styles.logoOuter}>
          <View style={styles.logoFrame}>
            {brand.logo_url ? (
              <Image
                key={brand.logo_url}
                source={{ uri: brand.logo_url }}
                style={styles.logo}
                resizeMode="contain"
              />
            ) : (
              <LinearGradient
                colors={[WHITE, "#FFF1F7"]}
                style={styles.fallbackLogo}
              >
                <Text style={styles.fallbackText}>GD</Text>
                <View style={styles.logoAccent} />
                <Text style={styles.logoCaption}>ACADEMY</Text>
              </LinearGradient>
            )}
          </View>
        </View>

        {/* Institute details */}
        <View style={styles.textContainer}>
          <Text style={styles.eyebrow} numberOfLines={1}>
            INSTITUTE PORTAL
          </Text>

          <Text
            style={styles.instituteName}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.72}
          >
            {brand.name}
          </Text>

          <View style={styles.subtitleRow}>
            <View style={styles.statusDot} />
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          </View>
        </View>

        {/* Live clock and date */}
        <View style={styles.clockContainer}>
          <Text style={styles.clockTime}>{formattedTime}</Text>
          <Text style={styles.clockDate}>{formattedDate}</Text>
        </View>
      </View>

      <View style={styles.bottomHighlight} />
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    overflow: "hidden",
    shadowColor: PURPLE_DARK,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
    elevation: 6,
  },

  container: {
    width: "100%",
    minHeight: 112,
    paddingHorizontal: 14,
    paddingBottom: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },

  logoOuter: {
    width: 56,
    height: 56,
    borderRadius: 18,
    padding: 2,
    backgroundColor: "rgba(255,255,255,0.52)",
    flexShrink: 0,
  },

  logoFrame: {
    flex: 1,
    borderRadius: 16,
    backgroundColor: WHITE,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },

  logo: {
    width: "100%",
    height: "100%",
  },

  fallbackLogo: {
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },

  fallbackText: {
    color: PINK_DARK,
    fontSize: 22,
    lineHeight: 25,
    fontWeight: "900",
    letterSpacing: -1,
  },

  logoAccent: {
    width: 24,
    height: 3,
    borderRadius: 2,
    backgroundColor: PINK,
    marginTop: 1,
  },

  logoCaption: {
    color: PURPLE_DARK,
    fontSize: 6,
    fontWeight: "900",
    letterSpacing: 1.1,
    marginTop: 3,
  },

  textContainer: {
    flex: 1,
    minWidth: 0,
    justifyContent: "center",
  },

  eyebrow: {
    color: PINK_SOFT,
    fontSize: 8.5,
    fontWeight: "900",
    letterSpacing: 1.5,
    marginBottom: 2,
  },

  instituteName: {
    color: WHITE,
    fontSize: 16.5,
    lineHeight: 21,
    fontWeight: "900",
    letterSpacing: 0.1,
  },

  subtitleRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 4,
    gap: 6,
  },

  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: "#FDE68A",
  },

  subtitle: {
    flex: 1,
    color: MUTED,
    fontSize: 10.5,
    fontWeight: "600",
    letterSpacing: 0.2,
  },

  // Clock styles
  clockContainer: {
    width: 94,
    paddingHorizontal: 5,
    paddingVertical: 9,
    flexShrink: 0,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    alignItems: "center",
    justifyContent: "center",
  },

  clockTime: {
    color: WHITE,
    fontSize: 11,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
    letterSpacing: 0,
    includeFontPadding: false,
  },

  clockDate: {
    color: PINK_SOFT,
    fontSize: 8,
    fontWeight: "700",
    marginTop: 4,
    textAlign: "center",
    includeFontPadding: false,
  },

  bottomHighlight: {
    height: 1,
    backgroundColor: "rgba(255,255,255,0.25)",
  },
});