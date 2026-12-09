import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Feather, FontAwesome5 } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../lib/supabase";
import AppAlert, { type AppAlertType } from "../components/AppAlert";

const C = {
  navy: "#241344",
  purple: "#611CD0",
  purpleDark: "#44109D",
  pink: "#E94D88",
  pinkDark: "#C82D69",
  pinkSoft: "#FCE8F1",
  lavender: "#EDE7FF",
  bg: "#F6F3FF",
  white: "#FFFFFF",
  muted: "#6B7280",
  border: "#E8E0F7",
  green: "#15966A",
  greenSoft: "#E4F7EF",
  red: "#D9535D",
  redSoft: "#FDECEC",
};

const HEADER_GRADIENT = ["#E03C7C", "#8A1EC4", C.purpleDark] as const;
const CTA_GRADIENT = [C.pink, C.purple] as const;

type PlatformKey =
  | "youtube"
  | "facebook"
  | "x"
  | "whatsapp_channel"
  | "telegram"
  | "instagram"
  | "other";

type PlatformPreset = {
  key: PlatformKey;
  name: string;
  placeholder: string;
  hint: string;
  accent: string;
  softBg: string;
};

const PLATFORM_PRESETS: PlatformPreset[] = [
  {
    key: "youtube",
    name: "YouTube",
    placeholder: "https://youtube.com/@yourchannel",
    hint: "Channel, handle, or latest lecture link",
    accent: "#DC2626",
    softBg: "#FEE2E2",
  },
  {
    key: "instagram",
    name: "Instagram",
    placeholder: "https://instagram.com/yourhandle",
    hint: "Institute profile or reels page",
    accent: "#D946EF",
    softBg: "#FAE8FF",
  },
  {
    key: "whatsapp_channel",
    name: "WhatsApp Channel",
    placeholder: "https://whatsapp.com/channel/...",
    hint: "Official broadcast channel invite URL",
    accent: "#16A34A",
    softBg: "#DCFCE7",
  },
  {
    key: "telegram",
    name: "Telegram",
    placeholder: "https://t.me/yourchannel",
    hint: "Channel or student updates group link",
    accent: "#0284C7",
    softBg: "#E0F2FE",
  },
  {
    key: "facebook",
    name: "Facebook",
    placeholder: "https://facebook.com/yourpage",
    hint: "Official page or community link",
    accent: "#2563EB",
    softBg: "#DBEAFE",
  },
  {
    key: "x",
    name: "X (Twitter)",
    placeholder: "https://x.com/yourhandle",
    hint: "Announcements & updates profile",
    accent: "#1F2937",
    softBg: "#F3F4F6",
  },
  {
    key: "other",
    name: "Other Link",
    placeholder: "https://your-link.com",
    hint: "Website, LinkedIn, Discord, or portal",
    accent: C.pinkDark,
    softBg: C.pinkSoft,
  },
];

type SocialLinkRow = {
  id: string;
  institute_id: string;
  platform: string;
  label: string;
  url: string;
  sort_order: number;
  is_active: boolean;
};

type AlertState = {
  visible: boolean;
  title: string;
  message: string;
  type: AppAlertType;
  onConfirm?: () => void;
  onCancel?: () => void;
  cancelLabel?: string;
};

function getPreset(platform: string): PlatformPreset {
  const normalized = platform.trim().toLowerCase() as PlatformKey;
  return (
    PLATFORM_PRESETS.find((item) => item.key === normalized) ??
    PLATFORM_PRESETS[PLATFORM_PRESETS.length - 1]
  );
}

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function isValidHttpUrl(raw: string): boolean {
  const candidate = normalizeUrl(raw);
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

async function resolveInstituteIdForUser(userId: string): Promise<string | null> {
  const { data: ownerMembership, error: ownerError } = await supabase
    .from("institute_members")
    .select("institute_id")
    .eq("user_id", userId)
    .limit(1)
    .maybeSingle();

  if (!ownerError && ownerMembership?.institute_id) {
    return ownerMembership.institute_id as string;
  }

  const { data: teamMembership, error: teamError } = await supabase
    .from("institute_team_members")
    .select("institute_id")
    .eq("user_id", userId)
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();

  if (teamError && ownerError) {
    throw ownerError;
  }

  return (teamMembership?.institute_id as string | undefined) ?? null;
}

function PlatformIcon({
  platform,
  size = 18,
  color,
}: {
  platform: string;
  size?: number;
  color: string;
}) {
  switch (platform.trim().toLowerCase()) {
    case "youtube":
      return <FontAwesome5 name="youtube" size={size} color={color} />;
    case "facebook":
      return <FontAwesome5 name="facebook" size={size} color={color} />;
    case "x":
      return <FontAwesome5 name="twitter" size={size} color={color} />;
    case "whatsapp_channel":
      return <FontAwesome5 name="whatsapp" size={size} color={color} />;
    case "telegram":
      return <FontAwesome5 name="telegram" size={size} color={color} />;
    case "instagram":
      return <FontAwesome5 name="instagram" size={size} color={color} />;
    default:
      return <Feather name="globe" size={size} color={color} />;
  }
}

function PinkPurpleLoader({ label }: { label: string }) {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 950,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 950,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const scale = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.95, 1.12],
  });

  return (
    <View style={styles.loaderBox}>
      <Animated.View style={{ transform: [{ scale }] }}>
        <LinearGradient colors={CTA_GRADIENT} style={styles.loaderBadge}>
          <Feather name="share-2" size={24} color={C.white} />
        </LinearGradient>
      </Animated.View>
      <Text style={styles.loaderText}>{label}</Text>
    </View>
  );
}

export default function AdminSocialMediaScreen() {
  const insets = useSafeAreaInsets();

  const [instituteId, setInstituteId] = useState<string | null>(null);
  const [links, setLinks] = useState<SocialLinkRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");

  const [modalVisible, setModalVisible] = useState(false);
  const [editingItem, setEditingItem] = useState<SocialLinkRow | null>(null);
  const [selectedPlatform, setSelectedPlatform] =
    useState<PlatformKey>("youtube");
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  const [isActive, setIsActive] = useState(true);

  const [alert, setAlert] = useState<AlertState>({
    visible: false,
    title: "",
    message: "",
    type: "info",
  });

  const dismissAlert = useCallback(() => {
    setAlert((prev) => ({
      ...prev,
      visible: false,
      onConfirm: undefined,
      onCancel: undefined,
      cancelLabel: undefined,
    }));
  }, []);

  const openAlert = useCallback(
    (
      title: string,
      message: string,
      type: AppAlertType = "info",
      extra?: Partial<AlertState>,
    ) => {
      setAlert({
        visible: true,
        title,
        message,
        type,
        onConfirm: dismissAlert,
        ...extra,
      });
    },
    [dismissAlert],
  );

  const loadSocialLinks = useCallback(async (showLoader = true) => {
    if (showLoader) setLoading(true);
    setLoadError("");
    try {
      const { data: authData, error: authError } =
        await supabase.auth.getUser();
      if (authError) throw authError;

      const user = authData.user;
      if (!user) {
        router.replace("/login" as never);
        return;
      }

      const resolvedInstituteId = await resolveInstituteIdForUser(user.id);

      if (!resolvedInstituteId) {
        throw new Error(
          "No institute profile found for your account.",
        );
      }

      setInstituteId(resolvedInstituteId);

      const { data, error } = await supabase
        .from("institute_social_links")
        .select(
          "id,institute_id,platform,label,url,sort_order,is_active",
        )
        .eq("institute_id", resolvedInstituteId)
        .order("sort_order", { ascending: true });

      if (error) throw error;

      setLinks((data ?? []) as SocialLinkRow[]);
    } catch (err) {
      console.error("[admin-social-media] Load failed:", err);
      setLoadError(
        err instanceof Error
          ? err.message
          : "Unable to load social media links.",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadSocialLinks(true);
    }, [loadSocialLinks]),
  );

  const activeCount = useMemo(
    () => links.filter((item) => item.is_active).length,
    [links],
  );

  const openAddModal = (presetKey?: PlatformKey) => {
    const preset = getPreset(presetKey ?? "youtube");
    setEditingItem(null);
    setSelectedPlatform(preset.key);
    setLabel(preset.key === "other" ? "" : preset.name);
    setUrl("");
    setIsActive(true);
    setModalVisible(true);
  };

  const openEditModal = (item: SocialLinkRow) => {
    const preset = getPreset(item.platform);
    setEditingItem(item);
    setSelectedPlatform(preset.key);
    setLabel(item.label);
    setUrl(item.url);
    setIsActive(item.is_active);
    setModalVisible(true);
  };

  const handleSelectPlatform = (key: PlatformKey) => {
    setSelectedPlatform(key);
    const preset = getPreset(key);
    const knownNames = new Set(PLATFORM_PRESETS.map((p) => p.name));
    if (!editingItem && (!label.trim() || knownNames.has(label.trim()))) {
      setLabel(key === "other" ? "" : preset.name);
    }
  };

  const handleSaveLink = async () => {
    if (!instituteId || saving) return;

    const cleanLabel = label.trim() || getPreset(selectedPlatform).name;
    const cleanUrl = normalizeUrl(url);

    if (!isValidHttpUrl(cleanUrl)) {
      openAlert(
        "Invalid URL",
        "Enter a valid link starting with https:// or http://.",
        "warning",
      );
      return;
    }

    setSaving(true);
    try {
      if (editingItem) {
        const { data, error } = await supabase
          .from("institute_social_links")
          .update({
            platform: selectedPlatform,
            label: cleanLabel,
            url: cleanUrl,
            is_active: isActive,
          })
          .eq("id", editingItem.id)
          .eq("institute_id", instituteId)
          .select(
            "id,institute_id,platform,label,url,sort_order,is_active",
          )
          .single();

        if (error) throw error;

        setLinks((prev) =>
          prev.map((row) =>
            row.id === editingItem.id ? (data as SocialLinkRow) : row,
          ),
        );
        setModalVisible(false);
        openAlert("Updated", `${cleanLabel} link has been saved.`, "success");
      } else {
        const nextOrder =
          links.reduce(
            (max, row) => Math.max(max, row.sort_order ?? 0),
            0,
          ) + 1;

        const { data, error } = await supabase
          .from("institute_social_links")
          .insert({
            institute_id: instituteId,
            platform: selectedPlatform,
            label: cleanLabel,
            url: cleanUrl,
            sort_order: nextOrder,
            is_active: isActive,
          })
          .select(
            "id,institute_id,platform,label,url,sort_order,is_active",
          )
          .single();

        if (error) throw error;

        setLinks((prev) => [...prev, data as SocialLinkRow]);
        setModalVisible(false);
        openAlert("Added", `${cleanLabel} link is now in your list.`, "success");
      }
    } catch (err) {
      console.error("[admin-social-media] Save failed:", err);
      openAlert(
        "Save failed",
        err instanceof Error
          ? err.message
          : "Could not save social media link.",
        "error",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item: SocialLinkRow) => {
    if (!instituteId || busyId) return;
    const nextActive = !item.is_active;
    setBusyId(item.id);
    try {
      const { error } = await supabase
        .from("institute_social_links")
        .update({ is_active: nextActive })
        .eq("id", item.id)
        .eq("institute_id", instituteId);

      if (error) throw error;

      setLinks((prev) =>
        prev.map((row) =>
          row.id === item.id ? { ...row, is_active: nextActive } : row,
        ),
      );
    } catch (err) {
      console.error("[admin-social-media] Toggle failed:", err);
      openAlert(
        "Update failed",
        err instanceof Error ? err.message : "Could not change status.",
        "error",
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: SocialLinkRow) => {
    if (!instituteId || busyId) return;
    setBusyId(item.id);
    try {
      const { error } = await supabase
        .from("institute_social_links")
        .delete()
        .eq("id", item.id)
        .eq("institute_id", instituteId);

      if (error) throw error;

      setLinks((prev) => prev.filter((row) => row.id !== item.id));
    } catch (err) {
      console.error("[admin-social-media] Delete failed:", err);
      openAlert(
        "Delete failed",
        err instanceof Error ? err.message : "Could not delete link.",
        "error",
      );
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = (item: SocialLinkRow) => {
    openAlert(
      "Delete social link?",
      `Remove "${item.label}" (${item.url}) from your institute links?`,
      "warning",
      {
        cancelLabel: "Cancel",
        onCancel: dismissAlert,
        onConfirm: () => {
          dismissAlert();
          void handleDelete(item);
        },
      },
    );
  };

  const handlePreviewUrl = async (rawUrl: string) => {
    const target = normalizeUrl(rawUrl);
    if (!isValidHttpUrl(target)) {
      openAlert("Invalid URL", "Enter a valid link first.", "warning");
      return;
    }
    try {
      await Linking.openURL(target);
    } catch {
      openAlert(
        "Cannot open link",
        "Unable to launch browser for this URL.",
        "error",
      );
    }
  };

  const activePreset = getPreset(selectedPlatform);

  return (
    <View style={[styles.screen, { paddingBottom: insets.bottom }]}>
      <StatusBar
        translucent
        backgroundColor="transparent"
        barStyle="light-content"
      />

      <LinearGradient
        colors={HEADER_GRADIENT}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[
          styles.header,
          { paddingTop: Math.max(insets.top, 14) + 8 },
        ]}
      >
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={styles.headerIconBtn}
          onPress={() => router.back()}
          activeOpacity={0.75}
        >
          <Feather name="arrow-left" size={20} color={C.white} />
        </TouchableOpacity>

        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerEyebrow}>ADMIN PANEL</Text>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Social Media Links
          </Text>
        </View>

        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Add social link"
          style={styles.headerAddBtn}
          onPress={() => openAddModal()}
          activeOpacity={0.8}
        >
          <Feather name="plus" size={20} color={C.pinkDark} />
        </TouchableOpacity>
      </LinearGradient>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 20) + 28 },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadSocialLinks(false);
            }}
            tintColor={C.pink}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.summaryRow}>
          <View style={styles.summaryCard}>
            <View style={[styles.summaryIcon, { backgroundColor: C.pinkSoft }]}>
              <Feather name="link-2" size={17} color={C.pinkDark} />
            </View>
            <Text style={styles.summaryValue}>{links.length}</Text>
            <Text style={styles.summaryLabel}>Total Links</Text>
          </View>

          <View style={styles.summaryCard}>
            <View style={[styles.summaryIcon, { backgroundColor: C.greenSoft }]}>
              <Feather name="check-circle" size={17} color={C.green} />
            </View>
            <Text style={styles.summaryValue}>{activeCount}</Text>
            <Text style={styles.summaryLabel}>Active</Text>
          </View>

          <TouchableOpacity
            accessibilityRole="button"
            style={styles.quickAddCard}
            onPress={() => openAddModal()}
            activeOpacity={0.85}
          >
            <LinearGradient
              colors={CTA_GRADIENT}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.quickAddGradient}
            >
              <Feather name="plus-circle" size={20} color={C.white} />
              <Text style={styles.quickAddText}>Add Link</Text>
            </LinearGradient>
          </TouchableOpacity>
        </View>

        <View style={styles.sectionBlock}>
          <Text style={styles.sectionTitle}>Quick Add Platform</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.presetRow}
          >
            {PLATFORM_PRESETS.map((preset) => (
              <TouchableOpacity
                key={preset.key}
                accessibilityRole="button"
                style={styles.presetChip}
                onPress={() => openAddModal(preset.key)}
                activeOpacity={0.8}
              >
                <View
                  style={[
                    styles.presetIconWrap,
                    { backgroundColor: preset.softBg },
                  ]}
                >
                  <PlatformIcon
                    platform={preset.key}
                    size={15}
                    color={preset.accent}
                  />
                </View>
                <Text style={styles.presetChipText}>{preset.name}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        {loading ? (
          <PinkPurpleLoader label="Loading social links…" />
        ) : loadError ? (
          <View style={styles.emptyCard}>
            <View style={[styles.emptyBadge, { backgroundColor: C.redSoft }]}>
              <Feather name="alert-circle" size={24} color={C.red} />
            </View>
            <Text style={styles.emptyTitle}>Could not load links</Text>
            <Text style={styles.emptySubtitle}>{loadError}</Text>
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={() => void loadSocialLinks(true)}
              activeOpacity={0.85}
            >
              <Feather name="refresh-cw" size={14} color={C.white} />
              <Text style={styles.primaryBtnText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : links.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyBadge}>
              <Feather name="share-2" size={24} color={C.pinkDark} />
            </View>
            <Text style={styles.emptyTitle}>No social links configured</Text>
            <Text style={styles.emptySubtitle}>
              Add YouTube, Instagram, WhatsApp Channel, Telegram, Facebook, X, or
              custom links for your institute.
            </Text>
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={() => openAddModal()}
              activeOpacity={0.85}
            >
              <Feather name="plus" size={15} color={C.white} />
              <Text style={styles.primaryBtnText}>Add First Link</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.listStack}>
            {links.map((item) => {
              const preset = getPreset(item.platform);
              const isBusy = busyId === item.id;

              return (
                <View
                  key={item.id}
                  style={[
                    styles.linkCard,
                    !item.is_active && styles.linkCardInactive,
                  ]}
                >
                  <View style={styles.linkTop}>
                    <View
                      style={[
                        styles.platformBadge,
                        { backgroundColor: preset.softBg },
                      ]}
                    >
                      <PlatformIcon
                        platform={item.platform}
                        size={20}
                        color={preset.accent}
                      />
                    </View>

                    <View style={styles.linkInfo}>
                      <View style={styles.linkTitleRow}>
                        <Text style={styles.linkLabel} numberOfLines={1}>
                          {item.label}
                        </Text>
                        <View
                          style={[
                            styles.platformPill,
                            item.is_active
                              ? styles.pillActive
                              : styles.pillInactive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.platformPillText,
                              item.is_active
                                ? styles.pillActiveText
                                : styles.pillInactiveText,
                            ]}
                          >
                            {item.is_active ? "ACTIVE" : "HIDDEN"}
                          </Text>
                        </View>
                      </View>

                      <TouchableOpacity
                        onPress={() => void handlePreviewUrl(item.url)}
                        activeOpacity={0.7}
                      >
                        <Text style={styles.linkUrl} numberOfLines={1}>
                          {item.url}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>

                  <View style={styles.linkDivider} />

                  <View style={styles.linkActions}>
                    <View style={styles.switchWrap}>
                      <Switch
                        value={item.is_active}
                        onValueChange={() => void handleToggleActive(item)}
                        disabled={isBusy}
                        trackColor={{ false: "#D8D0EA", true: "#F5A6C6" }}
                        thumbColor={item.is_active ? C.pinkDark : "#F9FAFB"}
                      />
                      <Text style={styles.switchLabel}>
                        {item.is_active ? "Visible" : "Off"}
                      </Text>
                    </View>

                    <View style={styles.actionBtns}>
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={`Open ${item.label}`}
                        style={styles.actionBtn}
                        onPress={() => void handlePreviewUrl(item.url)}
                        disabled={isBusy}
                      >
                        <Feather
                          name="external-link"
                          size={15}
                          color={C.purple}
                        />
                      </TouchableOpacity>

                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={`Edit ${item.label}`}
                        style={[styles.actionBtn, styles.editActionBtn]}
                        onPress={() => openEditModal(item)}
                        disabled={isBusy}
                      >
                        <Feather
                          name="edit-2"
                          size={15}
                          color={C.pinkDark}
                        />
                      </TouchableOpacity>

                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={`Delete ${item.label}`}
                        style={[styles.actionBtn, styles.deleteActionBtn]}
                        onPress={() => confirmDelete(item)}
                        disabled={isBusy}
                      >
                        {isBusy ? (
                          <ActivityIndicator size="small" color={C.red} />
                        ) : (
                          <Feather name="trash-2" size={15} color={C.red} />
                        )}
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      <Modal
        visible={modalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => !saving && setModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.modalBackdrop}
        >
          <Pressable
            style={styles.modalDismissArea}
            onPress={() => !saving && setModalVisible(false)}
          />

          <View
            style={[
              styles.modalSheet,
              { paddingBottom: Math.max(insets.bottom, 18) + 8 },
            ]}
          >
            <View style={styles.sheetHandle} />

            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingItem ? "Update Social Link" : "Add Social Link"}
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => !saving && setModalVisible(false)}
                style={styles.closeBtn}
              >
                <Feather name="x" size={18} color={C.navy} />
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <Text style={styles.fieldLabel}>Platform</Text>
              <View style={styles.selectorGrid}>
                {PLATFORM_PRESETS.map((preset) => {
                  const selected = selectedPlatform === preset.key;
                  return (
                    <TouchableOpacity
                      key={preset.key}
                      accessibilityRole="button"
                      onPress={() => handleSelectPlatform(preset.key)}
                      style={[
                        styles.selectorChip,
                        selected && styles.selectorChipActive,
                      ]}
                      activeOpacity={0.8}
                    >
                      <PlatformIcon
                        platform={preset.key}
                        size={15}
                        color={selected ? C.white : preset.accent}
                      />
                      <Text
                        style={[
                          styles.selectorText,
                          selected && styles.selectorTextActive,
                        ]}
                        numberOfLines={1}
                      >
                        {preset.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.fieldLabel}>Display Label</Text>
              <TextInput
                style={styles.input}
                value={label}
                onChangeText={setLabel}
                placeholder={activePreset.name}
                placeholderTextColor="#9CA3AF"
                editable={!saving}
              />

              <Text style={styles.fieldLabel}>URL</Text>
              <TextInput
                style={styles.input}
                value={url}
                onChangeText={setUrl}
                placeholder={activePreset.placeholder}
                placeholderTextColor="#9CA3AF"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                editable={!saving}
              />
              <Text style={styles.fieldHint}>{activePreset.hint}</Text>

              <View style={styles.activeRow}>
                <View>
                  <Text style={styles.activeTitle}>Show in app</Text>
                  <Text style={styles.activeSub}>
                    Display this link to students & teachers
                  </Text>
                </View>
                <Switch
                  value={isActive}
                  onValueChange={setIsActive}
                  disabled={saving}
                  trackColor={{ false: "#D8D0EA", true: "#F5A6C6" }}
                  thumbColor={isActive ? C.pinkDark : "#F9FAFB"}
                />
              </View>

              <TouchableOpacity
                accessibilityRole="button"
                style={[styles.saveBtn, saving && { opacity: 0.7 }]}
                onPress={() => void handleSaveLink()}
                disabled={saving}
                activeOpacity={0.85}
              >
                <LinearGradient
                  colors={CTA_GRADIENT}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.saveBtnGradient}
                >
                  {saving ? (
                    <ActivityIndicator color={C.white} />
                  ) : (
                    <>
                      <Feather name="check" size={18} color={C.white} />
                      <Text style={styles.saveBtnText}>
                        {editingItem ? "Save Changes" : "Add Social Link"}
                      </Text>
                    </>
                  )}
                </LinearGradient>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <AppAlert
        visible={alert.visible}
        title={alert.title}
        message={alert.message}
        type={alert.type}
        confirmLabel={alert.onCancel ? "Delete" : "OK"}
        cancelLabel={alert.cancelLabel}
        onCancel={alert.onCancel}
        onConfirm={alert.onConfirm ?? dismissAlert}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: C.bg,
  },
  header: {
    paddingHorizontal: 18,
    paddingBottom: 16,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  headerIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: "rgba(255,255,255,0.18)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  headerEyebrow: {
    color: "#FFE1EE",
    fontSize: 9.5,
    fontWeight: "800",
    letterSpacing: 1.4,
  },
  headerTitle: {
    color: C.white,
    fontSize: 20,
    fontWeight: "900",
    marginTop: 1,
  },
  headerAddBtn: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: C.white,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: C.pinkDark,
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  content: {
    paddingHorizontal: 18,
    paddingTop: 16,
    gap: 16,
  },
  summaryRow: {
    flexDirection: "row",
    gap: 10,
  },
  summaryCard: {
    flex: 1,
    backgroundColor: C.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.border,
    padding: 12,
    alignItems: "flex-start",
  },
  summaryIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  summaryValue: {
    color: C.navy,
    fontSize: 21,
    fontWeight: "900",
  },
  summaryLabel: {
    color: C.muted,
    fontSize: 11,
    fontWeight: "700",
    marginTop: 1,
  },
  quickAddCard: {
    flex: 1.1,
    borderRadius: 18,
    overflow: "hidden",
    shadowColor: C.pinkDark,
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  quickAddGradient: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    padding: 12,
  },
  quickAddText: {
    color: C.white,
    fontSize: 13,
    fontWeight: "900",
  },
  sectionBlock: {
    gap: 9,
  },
  sectionTitle: {
    color: C.navy,
    fontSize: 14,
    fontWeight: "800",
  },
  presetRow: {
    gap: 8,
    paddingVertical: 2,
  },
  presetChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.border,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 14,
  },
  presetIconWrap: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  presetChipText: {
    color: C.navy,
    fontSize: 12,
    fontWeight: "800",
  },
  listStack: {
    gap: 12,
  },
  linkCard: {
    backgroundColor: C.white,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: C.border,
    padding: 14,
    shadowColor: C.purpleDark,
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  linkCardInactive: {
    opacity: 0.72,
    backgroundColor: "#FAF8FF",
  },
  linkTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  platformBadge: {
    width: 46,
    height: 46,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  linkInfo: {
    flex: 1,
    minWidth: 0,
  },
  linkTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  linkLabel: {
    color: C.navy,
    fontSize: 15,
    fontWeight: "800",
    flexShrink: 1,
  },
  platformPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  pillActive: {
    backgroundColor: C.greenSoft,
  },
  pillInactive: {
    backgroundColor: C.lavender,
  },
  platformPillText: {
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  pillActiveText: {
    color: C.green,
  },
  pillInactiveText: {
    color: C.purple,
  },
  linkUrl: {
    color: C.purple,
    fontSize: 12,
    fontWeight: "600",
    marginTop: 4,
  },
  linkDivider: {
    height: 1,
    backgroundColor: "#F0EBF9",
    marginVertical: 11,
  },
  linkActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  switchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  switchLabel: {
    color: C.muted,
    fontSize: 11.5,
    fontWeight: "700",
  },
  actionBtns: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  actionBtn: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: C.lavender,
    alignItems: "center",
    justifyContent: "center",
  },
  editActionBtn: {
    backgroundColor: C.pinkSoft,
  },
  deleteActionBtn: {
    backgroundColor: C.redSoft,
  },
  loaderBox: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 48,
    gap: 12,
  },
  loaderBadge: {
    width: 58,
    height: 58,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  loaderText: {
    color: C.navy,
    fontSize: 13.5,
    fontWeight: "800",
  },
  emptyCard: {
    backgroundColor: C.white,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: C.border,
    padding: 28,
    alignItems: "center",
  },
  emptyBadge: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: C.pinkSoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  emptyTitle: {
    color: C.navy,
    fontSize: 16,
    fontWeight: "900",
  },
  emptySubtitle: {
    color: C.muted,
    fontSize: 12.5,
    lineHeight: 19,
    textAlign: "center",
    marginTop: 6,
  },
  primaryBtn: {
    marginTop: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: C.pinkDark,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 13,
  },
  primaryBtnText: {
    color: C.white,
    fontSize: 13,
    fontWeight: "800",
  },

  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(36, 19, 68, 0.48)",
    justifyContent: "flex-end",
  },
  modalDismissArea: {
    flex: 1,
  },
  modalSheet: {
    backgroundColor: C.white,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
    maxHeight: "88%",
  },
  sheetHandle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#DDD4F0",
    alignSelf: "center",
    marginBottom: 12,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  modalTitle: {
    color: C.navy,
    fontSize: 18,
    fontWeight: "900",
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: C.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  fieldLabel: {
    color: C.navy,
    fontSize: 12.5,
    fontWeight: "800",
    marginTop: 12,
    marginBottom: 7,
  },
  selectorGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  selectorChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 13,
    backgroundColor: "#FAF8FF",
    borderWidth: 1,
    borderColor: C.border,
  },
  selectorChipActive: {
    backgroundColor: C.purple,
    borderColor: C.purple,
  },
  selectorText: {
    color: C.navy,
    fontSize: 12,
    fontWeight: "800",
  },
  selectorTextActive: {
    color: C.white,
  },
  input: {
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1.4,
    borderColor: C.border,
    backgroundColor: "#FAF8FF",
    paddingHorizontal: 14,
    color: C.navy,
    fontSize: 14,
    fontWeight: "600",
  },
  fieldHint: {
    color: C.muted,
    fontSize: 11,
    marginTop: 5,
  },
  activeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 16,
    padding: 12,
    borderRadius: 15,
    backgroundColor: "#FAF8FF",
    borderWidth: 1,
    borderColor: C.border,
  },
  activeTitle: {
    color: C.navy,
    fontSize: 13.5,
    fontWeight: "800",
  },
  activeSub: {
    color: C.muted,
    fontSize: 11.5,
    marginTop: 2,
  },
  saveBtn: {
    height: 52,
    borderRadius: 16,
    overflow: "hidden",
    marginTop: 18,
    shadowColor: C.pinkDark,
    shadowOpacity: 0.24,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  saveBtnGradient: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  saveBtnText: {
    color: C.white,
    fontSize: 15,
    fontWeight: "900",
  },
});