import React from "react";
import {
  View,
  Text,
  Pressable,
  StyleSheet,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { usePathname, router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const PURPLE_DARK = "#44109D";
const PINK = "#E94D88";
const PINK_DARK = "#C82D69";
const PINK_SOFT = "#FCE8F1";
const BORDER = "#E8E0F7";
const MUTED = "#8B849E";
const ACTIVE_GRADIENT = ["#D93877", "#8B1EC4", PURPLE_DARK] as const;

const tabs = [
  { label: "Home", icon: "home", route: "/dashboard" },
  { label: "Students", icon: "users", route: "/students" },
  { label: "Teacher", icon: "book-open", route: "/teacher" },
  { label: "Attendance", icon: "calendar", route: "/attendance" },
  { label: "Fees", icon: "credit-card", route: "/fees" },
  { label: "Settings", icon: "settings", route: "/settings" },
] as const;

export default function FloatingTabBar() {
  const pathname = usePathname();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.wrapper,
        {
          bottom: Math.max(insets.bottom, 10) + 8,
        },
      ]}
    >
      <View style={styles.bar}>
        {tabs.map((tab) => {
          const active =
            pathname === tab.route ||
            (tab.route === "/dashboard" && pathname === "/") ||
            pathname.startsWith(`${tab.route}/`);

          return (
            <Pressable
              key={tab.route}
              accessibilityRole="button"
              accessibilityLabel={tab.label}
              accessibilityState={{ selected: active }}
              onPress={() => router.navigate(tab.route as never)}
              style={({ pressed }) => [
                styles.item,
                pressed && styles.pressedItem,
              ]}
            >
              {active ? (
                <LinearGradient
                  colors={ACTIVE_GRADIENT}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.activeIconBox}
                >
                  <Feather
                    name={tab.icon}
                    size={19}
                    color="#FFFFFF"
                  />
                </LinearGradient>
              ) : (
                <View style={styles.iconBox}>
                  <Feather
                    name={tab.icon}
                    size={19}
                    color={MUTED}
                  />
                </View>
              )}

              <Text
                numberOfLines={1}
                style={[
                  styles.label,
                  active && styles.activeLabel,
                ]}
              >
                {tab.label}
              </Text>

              {active && <View style={styles.activeIndicator} />}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: "absolute",
    left: 10,
    right: 10,
    zIndex: 100,
  },

  bar: {
    minHeight: 76,
    backgroundColor: "#FFFFFF",
    borderRadius: 26,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingHorizontal: 5,
    paddingVertical: 9,
    borderWidth: 1.2,
    borderColor: BORDER,

    elevation: 14,
    shadowColor: PURPLE_DARK,
    shadowOffset: {
      width: 0,
      height: 6,
    },
    shadowOpacity: 0.14,
    shadowRadius: 14,
  },

  item: {
    flex: 1,
    minWidth: 0,
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },

  pressedItem: {
    opacity: 0.72,
    transform: [{ scale: 0.97 }],
  },

  iconBox: {
    width: 38,
    height: 35,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "transparent",
  },

  activeIconBox: {
    width: 38,
    height: 35,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    elevation: 5,
    shadowColor: PINK_DARK,
    shadowOffset: {
      width: 0,
      height: 3,
    },
    shadowOpacity: 0.28,
    shadowRadius: 6,
  },

  label: {
    color: MUTED,
    fontSize: 9,
    fontWeight: "700",
    textAlign: "center",
    letterSpacing: 0.1,
  },

  activeLabel: {
    color: PINK_DARK,
    fontWeight: "900",
  },

  activeIndicator: {
    position: "absolute",
    bottom: -4,
    width: 16,
    height: 3,
    borderRadius: 3,
    backgroundColor: PINK,
  },
});