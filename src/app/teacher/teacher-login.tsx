import React, { useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Image,
  ImageSourcePropType,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../../lib/supabase";
import AppAlert, { type AppAlertType } from "../../components/AppAlert";
import AppLoadingScreen from "../../components/AppLoadingScreen";

const NAVY = "#241344";
const PURPLE = "#611CD0";
const PURPLE_DARK = "#44109D";
const PURPLE_BRIGHT = "#4C02F7";
const WHITE = "#FFFFFF";
const MUTED = "#718096";
const BORDER = "#E8E3F5";

const APP_LOGO: ImageSourcePropType = require("../../../assets/images/icon.png");

type AlertState = {
  visible: boolean;
  title: string;
  message: string;
  type: AppAlertType;
};

export default function TeacherLoginScreen() {
  const insets = useSafeAreaInsets();

  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const pinInputRef = useRef<TextInput>(null);
  const [showPin, setShowPin] = useState(false);
  const [loading, setLoading] = useState(false);

  const [alert, setAlert] = useState<AlertState>({
    visible: false,
    title: "",
    message: "",
    type: "info",
  });

  const showAlert = (
    title: string,
    message: string,
    type: AppAlertType = "error",
  ) => {
    setAlert({
      visible: true,
      title,
      message,
      type,
    });
  };

  const login = async () => {
    if (loading) return;

    const cleanPhone = phone.replace(/\D/g, "").slice(-10);

    if (!/^\d{10}$/.test(cleanPhone)) {
      showAlert(
        "Invalid mobile number",
        "Enter the 10-digit mobile number registered by your institute.",
        "warning",
      );
      return;
    }

    if (!/^\d{4}$/.test(pin)) {
      showAlert(
        "Invalid PIN",
        "Enter your 4-digit login PIN.",
        "warning",
      );
      return;
    }

    setLoading(true);

    try {
      const { data, error } = await supabase.functions.invoke(
        "teacher-pin-login",
        {
          body: {
            phone: cleanPhone,
            pin,
          },
        },
      );

      if (error) {
        let message =
          error.message || "Unable to contact the login service.";

        const context = (error as { context?: Response }).context;

        if (context && typeof context.clone === "function") {
          try {
            const response = context.clone();
            const contentType =
              response.headers.get("content-type") ?? "";

            if (contentType.includes("application/json")) {
              const body = await response.json();

              message =
                body?.message ??
                body?.error ??
                body?.error_description ??
                message;
            } else {
              const responseText = (await response.text()).trim();

              if (responseText) {
                message = responseText;
              }
            }
          } catch {
            // Keep the original error message.
          }
        }

        throw new Error(message);
      }

      if (!data?.success) {
        throw new Error(
          data?.message ?? "Incorrect mobile number or PIN.",
        );
      }

      const accessToken = data?.session?.access_token;
      const refreshToken = data?.session?.refresh_token;

      if (!accessToken || !refreshToken) {
        throw new Error(
          "The login service did not return an authenticated session. Please configure the teacher-pin-login backend.",
        );
      }

      const {
        data: sessionData,
        error: sessionError,
      } = await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });

      if (sessionError) {
        throw sessionError;
      }

      const userId = sessionData.session?.user?.id;

      if (!userId) {
        throw new Error(
          "Unable to retrieve the authenticated teacher ID.",
        );
      }

      router.replace("/teacher/teacher-dashboard" as never);
    } catch (error: unknown) {
      console.error("[teacher-login] Login failed:", error);
      setLoading(false);

      showAlert(
        "Login failed",
        error instanceof Error
          ? error.message
          : "Check your mobile number and PIN, then try again.",
        "error",
      );
    }
  };

  if (loading) {
    return <AppLoadingScreen />;
  }

  return (
    <View style={styles.screen}>
      <StatusBar
        barStyle="light-content"
        backgroundColor={PURPLE_DARK}
      />

      <LinearGradient
        colors={[PURPLE, PURPLE_DARK, PURPLE_BRIGHT]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      <View pointerEvents="none" style={styles.orbTop} />
      <View pointerEvents="none" style={styles.orbBottom} />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={
          Platform.OS === "ios" ? insets.top : 0
        }
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            {
              paddingTop: Math.max(insets.top, 12) + 6,
              paddingBottom: Math.max(insets.bottom, 14) + 12,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          {/* Top Bar */}
          <View style={styles.topBar}>
            <Pressable
              onPress={() => router.back()}
              style={styles.backButton}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              hitSlop={8}
            >
              <Feather
                name="arrow-left"
                size={20}
                color={WHITE}
              />
            </Pressable>

            <View style={styles.topBadge}>
              <Feather name="book-open" size={12} color="#E9DDFF" />
              <Text style={styles.topTitle}>Teacher Portal</Text>
            </View>

            <View style={styles.topBarSpacer} />
          </View>

          <View style={styles.content}>
            {/* Brand & Greeting */}
            <View style={styles.brandBlock}>
              <View style={styles.logoGlow}>
                <LinearGradient
                  colors={["#FFFFFF", "#F2ECFF"]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.logoSurface}
                >
                  <Image
                    source={APP_LOGO}
                    style={styles.logoImage}
                    resizeMode="contain"
                    accessibilityLabel="GyanDeep Academy logo"
                  />
                </LinearGradient>
              </View>

              <Text style={styles.brandName}>
                GyanDeep Academy
              </Text>

              <Text style={styles.brandTagline}>
                LEARN TODAY. LEAD TOMORROW.
              </Text>

              <View style={styles.brandAccent} />

              <Text style={styles.heading}>
                Welcome back
              </Text>

              <Text style={styles.subtitle}>
                Sign in with your registered mobile number and 4-digit PIN.
              </Text>
            </View>

            {/* Login Form Card */}
            <View style={styles.formCard}>
              <View style={styles.fieldHeaderRow}>
                <View style={styles.fieldLabelGroup}>
                  <Feather name="phone" size={13} color={PURPLE} />
                  <Text style={styles.label}>
                    Registered mobile number
                  </Text>
                </View>
                <Text style={styles.fieldTag}>10 DIGITS</Text>
              </View>

              <View
                style={[
                  styles.phoneInputWrap,
                  phone.length === 10 && styles.phoneInputVerified,
                ]}
              >
                <Text style={styles.countryText}>+91</Text>

                <View style={styles.inputDivider} />

                <TextInput
                  style={styles.phoneInput}
                  value={phone}
                  onChangeText={(value) =>
                    setPhone(value.replace(/\D/g, "").slice(0, 10))
                  }
                  placeholder="Enter 10-digit mobile number"
                  placeholderTextColor="#9A93AA"
                  keyboardType="phone-pad"
                  maxLength={10}
                  autoComplete="tel"
                  textContentType="telephoneNumber"
                  editable={!loading}
                  returnKeyType="next"
                  onSubmitEditing={() => pinInputRef.current?.focus()}
                  selectionColor={PURPLE}
                />

                {phone.length === 10 ? (
                  <Feather
                    name="check-circle"
                    size={18}
                    color="#16A34A"
                  />
                ) : (
                  <Feather
                    name="smartphone"
                    size={17}
                    color="#B2A6CA"
                  />
                )}
              </View>

              <View style={styles.pinLabelRow}>
                <View style={styles.fieldLabelGroup}>
                  <Feather name="lock" size={13} color={PURPLE} />
                  <Text style={styles.label}>
                    4-digit login PIN
                  </Text>
                </View>

                <Text style={styles.pinHint}>
                  {pin.length}/4 ENTERED
                </Text>
              </View>

              <View style={styles.pinSection}>
                <Pressable
                  style={styles.pinBoxes}
                  onPress={() => pinInputRef.current?.focus()}
                  accessibilityRole="button"
                  accessibilityLabel="Enter four-digit PIN"
                  disabled={loading}
                >
                  {[0, 1, 2, 3].map((index) => {
                    const digit = pin[index];
                    const active = pin.length === index;

                    return (
                      <View
                        key={index}
                        style={[
                          styles.pinBox,
                          active && styles.pinBoxActive,
                          digit !== undefined &&
                            styles.pinBoxFilled,
                        ]}
                      >
                        <Text style={styles.pinDigit}>
                          {digit === undefined
                            ? ""
                            : showPin
                              ? digit
                              : "•"}
                        </Text>

                        {active && digit === undefined ? (
                          <View style={styles.pinCursor} />
                        ) : null}
                      </View>
                    );
                  })}

                  <TextInput
                    ref={pinInputRef}
                    value={pin}
                    onChangeText={(value) =>
                      setPin(value.replace(/\D/g, "").slice(0, 4))
                    }
                    keyboardType="number-pad"
                    maxLength={4}
                    editable={!loading}
                    returnKeyType="go"
                    onSubmitEditing={login}
                    autoComplete="off"
                    textContentType="oneTimeCode"
                    caretHidden
                    style={styles.pinHiddenInput}
                    selectionColor="transparent"
                    accessibilityLabel="Four-digit login PIN"
                  />
                </Pressable>

                <View style={styles.pinControlsRow}>
                  <Pressable
                    onPress={() =>
                      setShowPin((current) => !current)
                    }
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={
                      showPin ? "Hide PIN" : "Show PIN"
                    }
                    style={styles.showPinButton}
                  >
                    <Feather
                      name={showPin ? "eye-off" : "eye"}
                      size={15}
                      color={PURPLE}
                    />

                    <Text style={styles.showPinText}>
                      {showPin ? "Hide PIN" : "Show PIN"}
                    </Text>
                  </Pressable>

                  {pin.length > 0 ? (
                    <Pressable
                      onPress={() => setPin("")}
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel="Clear PIN"
                      style={styles.clearPinButton}
                    >
                      <Feather
                        name="delete"
                        size={14}
                        color={MUTED}
                      />
                      <Text style={styles.clearPinText}>Clear</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>

              <Pressable
                style={({ pressed }) => [
                  styles.loginButton,
                  pressed && !loading && styles.loginButtonPressed,
                  loading && styles.disabled,
                ]}
                onPress={login}
                disabled={loading}
                accessibilityRole="button"
              >
                <LinearGradient
                  colors={[
                    PURPLE,
                    PURPLE_DARK,
                    PURPLE_BRIGHT,
                  ]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.loginGradient}
                >
                  {loading ? (
                    <ActivityIndicator color={WHITE} />
                  ) : (
                    <>
                      <Feather
                        name="log-in"
                        size={18}
                        color={WHITE}
                      />
                      <Text style={styles.loginText}>
                        Sign in to Portal
                      </Text>
                      <Feather
                        name="arrow-right"
                        size={18}
                        color={WHITE}
                      />
                    </>
                  )}
                </LinearGradient>
              </Pressable>

              <View style={styles.secureNote}>
                <Feather
                  name="shield"
                  size={14}
                  color={PURPLE}
                />

                <Text style={styles.secureText}>
                  Protected institute teacher authentication
                </Text>
              </View>

              <View style={styles.helpBox}>
                <Feather
                  name="help-circle"
                  size={14}
                  color="#8C7BAE"
                  style={styles.helpIcon}
                />
                <Text style={styles.helpText}>
                  Forgot your PIN? Contact your institute owner to reset it.
                </Text>
              </View>
            </View>
          </View>

          <Text style={styles.footerText}>
            YOUR JOURNEY. YOUR POTENTIAL.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>

      <AppAlert
        visible={alert.visible}
        title={alert.title}
        message={alert.message}
        type={alert.type}
        confirmLabel="OK"
        onConfirm={() =>
          setAlert((current) => ({
            ...current,
            visible: false,
          }))
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },

  screen: {
    flex: 1,
    backgroundColor: PURPLE_DARK,
  },

  orbTop: {
    position: "absolute",
    width: 260,
    height: 260,
    borderRadius: 130,
    top: -120,
    right: -95,
    backgroundColor: "rgba(255,255,255,0.08)",
  },

  orbBottom: {
    position: "absolute",
    width: 220,
    height: 220,
    borderRadius: 110,
    bottom: -95,
    left: -95,
    backgroundColor: "rgba(255,255,255,0.07)",
  },

  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 20,
  },

  topBar: {
    width: "100%",
    maxWidth: 460,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },

  backButton: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: "rgba(255,255,255,0.14)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
    alignItems: "center",
    justifyContent: "center",
  },

  topBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(255,255,255,0.14)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },

  topTitle: {
    color: WHITE,
    fontSize: 13,
    fontWeight: "800",
    letterSpacing: 0.3,
  },

  topBarSpacer: {
    width: 40,
  },

  content: {
    width: "100%",
    maxWidth: 460,
    alignSelf: "center",
    paddingBottom: 8,
  },

  brandBlock: {
    alignItems: "center",
    marginBottom: 18,
  },

  logoGlow: {
    width: 102,
    height: 102,
    borderRadius: 30,
    padding: 4,
    marginBottom: 12,
    backgroundColor: "rgba(255,255,255,0.24)",
    shadowColor: "#180044",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.35,
    shadowRadius: 18,
    elevation: 12,
  },

  logoSurface: {
    flex: 1,
    borderRadius: 26,
    padding: 10,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.85)",
  },

  logoImage: {
    width: "100%",
    height: "100%",
  },

  brandName: {
    color: WHITE,
    fontSize: 25,
    fontWeight: "900",
    letterSpacing: -0.6,
    textAlign: "center",
    textShadowColor: "rgba(20,0,60,0.3)",
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 6,
  },

  brandTagline: {
    color: "#E7DAFF",
    fontSize: 8.5,
    fontWeight: "800",
    letterSpacing: 2,
    textAlign: "center",
    marginTop: 5,
  },

  brandAccent: {
    width: 38,
    height: 3,
    borderRadius: 3,
    backgroundColor: "#D9C4FF",
    marginTop: 11,
    marginBottom: 11,
  },

  heading: {
    fontSize: 24,
    fontWeight: "900",
    color: WHITE,
    textAlign: "center",
  },

  subtitle: {
    color: "#E4D8FA",
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 5,
    paddingHorizontal: 10,
    maxWidth: 340,
  },

  formCard: {
    backgroundColor: WHITE,
    borderRadius: 26,
    padding: 20,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.85)",
    shadowColor: "#190047",
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.2,
    shadowRadius: 22,
    elevation: 9,
  },

  fieldHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },

  fieldLabelGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },

  label: {
    color: NAVY,
    fontSize: 12.5,
    fontWeight: "800",
  },

  fieldTag: {
    color: "#9B8AB8",
    fontSize: 9.5,
    fontWeight: "900",
    letterSpacing: 1,
  },

  phoneInputWrap: {
    minHeight: 54,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: BORDER,
    backgroundColor: "#FBFAFF",
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 9,
  },

  phoneInputVerified: {
    borderColor: "#BBF7D0",
    backgroundColor: "#F9FFF9",
  },

  countryText: {
    color: PURPLE,
    fontSize: 14.5,
    fontWeight: "900",
  },

  inputDivider: {
    height: 22,
    width: 1,
    backgroundColor: BORDER,
  },

  phoneInput: {
    flex: 1,
    minWidth: 0,
    color: NAVY,
    fontSize: 15,
    fontWeight: "700",
    paddingVertical: 12,
  },

  pinLabelRow: {
    marginTop: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },

  pinHint: {
    color: PURPLE,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.6,
  },

  pinSection: {
    marginTop: 11,
  },

  pinBoxes: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 10,
    position: "relative",
  },

  pinBox: {
    flex: 1,
    height: 62,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: "#E4DDF1",
    backgroundColor: "#FBFAFF",
    alignItems: "center",
    justifyContent: "center",
  },

  pinBoxActive: {
    borderColor: PURPLE,
    backgroundColor: "#F6F0FF",
    shadowColor: PURPLE,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.14,
    shadowRadius: 7,
    elevation: 2,
  },

  pinBoxFilled: {
    borderColor: "#C3ADF0",
    backgroundColor: "#F5EEFF",
  },

  pinDigit: {
    color: PURPLE_DARK,
    fontSize: 28,
    lineHeight: 34,
    fontWeight: "900",
    textAlign: "center",
  },

  pinCursor: {
    position: "absolute",
    height: 22,
    width: 2,
    borderRadius: 2,
    backgroundColor: PURPLE,
  },

  pinHiddenInput: {
    ...StyleSheet.absoluteFill,
    opacity: 0.02,
    color: "transparent",
    backgroundColor: "transparent",
  },

  pinControlsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
    marginTop: 6,
    marginBottom: 4,
  },

  showPinButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: "#F6F1FF",
  },

  showPinText: {
    color: PURPLE,
    fontSize: 11.5,
    fontWeight: "800",
  },

  clearPinButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingVertical: 7,
    paddingHorizontal: 8,
  },

  clearPinText: {
    color: MUTED,
    fontSize: 11.5,
    fontWeight: "700",
  },

  loginButton: {
    height: 54,
    borderRadius: 16,
    overflow: "hidden",
    marginTop: 8,
    shadowColor: PURPLE_DARK,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.24,
    shadowRadius: 11,
    elevation: 5,
  },

  loginButtonPressed: {
    transform: [{ scale: 0.99 }],
  },

  loginGradient: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },

  disabled: {
    opacity: 0.65,
  },

  loginText: {
    color: WHITE,
    fontSize: 15,
    fontWeight: "900",
    letterSpacing: 0.3,
  },

  secureNote: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 14,
  },

  secureText: {
    color: NAVY,
    fontSize: 11,
    fontWeight: "700",
  },

  helpBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#F1ECFA",
  },

  helpIcon: {
    flexShrink: 0,
  },

  helpText: {
    color: MUTED,
    fontSize: 11,
    lineHeight: 16,
    textAlign: "center",
    flexShrink: 1,
  },

  footerText: {
    color: "#E8DFFF",
    fontSize: 9.5,
    fontWeight: "800",
    letterSpacing: 1.6,
    textAlign: "center",
    marginTop: 14,
  },
});