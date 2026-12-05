import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Feather, Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../../../lib/supabase";

const PURPLE = "#611CD0";
const PURPLE_DARK = "#44109D";
const WHITE = "#FFFFFF";
const TEXT = "#111B21";
const SUBTEXT = "#667781";
const HAIRLINE = "#ECE9F6";
const WA_GREEN = "#25D366";
const WA_TEAL = "#128C7E";
const WA_SOFT = "#E7FCEB";

type GroupType = "common" | "class" | "teachers";
type FilterTab = "all" | "teachers" | "class" | "common";

type GroupRow = {
  id: string;
  group_name: string;
  group_type: GroupType;
  invite_link: string;
  class_id: string | null;
  institute_classes?: { name: string } | null;
};

export default function TeacherWhatsAppGroupsScreen() {
  const insets = useSafeAreaInsets();
  const [groups, setGroups] = useState<GroupRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState<FilterTab>("all");

  const load = useCallback(async () => {
    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!user) {
        router.replace("/teacher/teacher-login" as never);
        return;
      }

      const { data: member, error: memberError } = await supabase
        .from("institute_team_members")
        .select("institute_id")
        .eq("user_id", user.id)
        .eq("role", "teacher")
        .eq("is_active", true)
        .maybeSingle();

      if (memberError) throw memberError;
      if (!member?.institute_id) {
        throw new Error("Your active teacher institute could not be found.");
      }

      const id = member.institute_id as string;

      const { data, error } = await supabase
        .from("institute_whatsapp_groups")
        .select(
          "id,group_name,group_type,invite_link,class_id,institute_classes(name)",
        )
        .eq("institute_id", id)
        .eq("is_active", true)
        .order("group_type")
        .order("group_name");

      if (error) throw error;
      setGroups((data ?? []) as unknown as GroupRow[]);
    } catch (e) {
      Alert.alert(
        "Unable to load WhatsApp groups",
        e instanceof Error ? e.message : "Please try again.",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openGroup = async (link: string) => {
    try {
      const supported = await Linking.canOpenURL(link);
      if (!supported) {
        Alert.alert(
          "Unable to open link",
          "Your device cannot open this WhatsApp invitation link.",
        );
        return;
      }
      await Linking.openURL(link);
    } catch (e) {
      Alert.alert(
        "Unable to open WhatsApp",
        e instanceof Error ? e.message : "Please try again.",
      );
    }
  };

  const labelFor = (group: GroupRow) => {
    if (group.group_type === "common") return "All Students";
    if (group.group_type === "teachers") return "Teachers";
    return group.institute_classes?.name || "Class-wise";
  };

  const avatarThemeFor = (type: GroupType) => {
    if (type === "teachers") {
      return {
        bg: "#EDE7FF",
        iconColor: PURPLE,
        icon: "school" as const,
      };
    }
    if (type === "common") {
      return {
        bg: "#E0F2FE",
        iconColor: "#0284C7",
        icon: "people" as const,
      };
    }
    return {
      bg: WA_SOFT,
      iconColor: WA_TEAL,
      icon: "logo-whatsapp" as const,
    };
  };

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return groups.filter((g) => {
      const matchesTab =
        activeFilter === "all" || g.group_type === activeFilter;
      if (!matchesTab) return false;
      if (!q) return true;
      const classLabel = labelFor(g).toLowerCase();
      return (
        g.group_name.toLowerCase().includes(q) || classLabel.includes(q)
      );
    });
  }, [groups, search, activeFilter]);

  const filterTabs: { key: FilterTab; label: string }[] = [
    { key: "all", label: `All (${groups.length})` },
    {
      key: "teachers",
      label: `Teachers (${groups.filter((g) => g.group_type === "teachers").length})`,
    },
    {
      key: "class",
      label: `Classes (${groups.filter((g) => g.group_type === "class").length})`,
    },
    {
      key: "common",
      label: `Common (${groups.filter((g) => g.group_type === "common").length})`,
    },
  ];

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" backgroundColor={PURPLE_DARK} />

      {/* Header */}
      <LinearGradient
        colors={["#611CD0", "#44109D", "#4C02F7"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: Math.max(insets.top, 12) + 10 }]}
      >
        <View style={styles.headerTopRow}>
          <Pressable
            onPress={() => router.back()}
            style={styles.backButton}
            accessibilityLabel="Go back"
          >
            <Feather name="arrow-left" size={20} color={WHITE} />
          </Pressable>

          <View style={{ flex: 1 }}>
            <Text style={styles.title}>WhatsApp Groups</Text>
            <Text style={styles.subtitle}>
              {groups.length} official institute{" "}
              {groups.length === 1 ? "chat" : "chats"}
            </Text>
          </View>

          <TouchableOpacity
            onPress={() => void load()}
            style={styles.headerAction}
            accessibilityLabel="Refresh groups"
          >
            <Feather name="refresh-cw" size={18} color={WHITE} />
          </TouchableOpacity>
        </View>

        {/* WhatsApp-style Search Input */}
        <View style={styles.searchBar}>
          <Ionicons name="search" size={18} color="#8696A0" />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search groups or classes…"
            placeholderTextColor="#8696A0"
            style={styles.searchInput}
          />
          {search.length > 0 ? (
            <TouchableOpacity onPress={() => setSearch("")}>
              <Ionicons name="close-circle" size={18} color="#8696A0" />
            </TouchableOpacity>
          ) : null}
        </View>
      </LinearGradient>

      {/* WhatsApp-style Filter Chips */}
      <View style={styles.filterBar}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {filterTabs.map((tab) => {
            const active = activeFilter === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                onPress={() => setActiveFilter(tab.key)}
                style={[styles.filterPill, active && styles.filterPillActive]}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.filterPillText,
                    active && styles.filterPillTextActive,
                  ]}
                >
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Chat List */}
      <ScrollView
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 18) + 24,
          flexGrow: 1,
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load();
            }}
            tintColor={PURPLE}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <View style={styles.centerState}>
            <ActivityIndicator size="large" color={PURPLE} />
            <Text style={styles.loadingText}>Loading groups…</Text>
          </View>
        ) : filteredGroups.length === 0 ? (
          <View style={styles.emptyWrap}>
            <View style={styles.emptyAvatar}>
              <Ionicons name="logo-whatsapp" size={34} color={WA_TEAL} />
            </View>
            <Text style={styles.emptyTitle}>
              {groups.length === 0
                ? "No WhatsApp groups yet"
                : "No matching groups"}
            </Text>
            <Text style={styles.emptyText}>
              {groups.length === 0
                ? "Your institute owner hasn't shared any active WhatsApp group links yet."
                : "Try a different group name or clear your search filter."}
            </Text>
          </View>
        ) : (
          <View style={styles.chatList}>
            {filteredGroups.map((group, index) => {
              const avatar = avatarThemeFor(group.group_type);
              const isLast = index === filteredGroups.length - 1;

              return (
                <Pressable
                  key={group.id}
                  onPress={() => void openGroup(group.invite_link)}
                  style={({ pressed }) => [
                    styles.chatRow,
                    pressed && styles.chatRowPressed,
                  ]}
                >
                  {/* Circular Group Avatar */}
                  <View style={styles.avatarWrap}>
                    <View
                      style={[
                        styles.avatarCircle,
                        { backgroundColor: avatar.bg },
                      ]}
                    >
                      <Ionicons
                        name={avatar.icon}
                        size={24}
                        color={avatar.iconColor}
                      />
                    </View>
                    <View style={styles.waMiniBadge}>
                      <Ionicons
                        name="logo-whatsapp"
                        size={11}
                        color={WHITE}
                      />
                    </View>
                  </View>

                  {/* Chat Content + Bottom Hairline */}
                  <View
                    style={[
                      styles.chatBody,
                      !isLast && styles.chatBodyDivider,
                    ]}
                  >
                    <View style={styles.chatTopLine}>
                      <Text style={styles.chatName} numberOfLines={1}>
                        {group.group_name}
                      </Text>

                      <View style={styles.tagBadge}>
                        <Text style={styles.tagBadgeText}>
                          {labelFor(group)}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.chatBottomLine}>
                      <View style={styles.previewRow}>
                        <Ionicons
                          name="checkmark-done"
                          size={15}
                          color="#53BDEB"
                        />
                        <Text style={styles.chatPreview} numberOfLines={1}>
                          Tap to join or open in WhatsApp
                        </Text>
                      </View>

                      <View style={styles.openPill}>
                        <Text style={styles.openPillText}>Open</Text>
                        <Feather
                          name="arrow-up-right"
                          size={12}
                          color={WHITE}
                        />
                      </View>
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}

        {/* Subtle WhatsApp-style encryption/info footer */}
        <View style={styles.footerInfo}>
          <Ionicons name="lock-closed" size={12} color={SUBTEXT} />
          <Text style={styles.footerInfoText}>
            Tapping any group opens its official invite link directly in{" "}
            <Text style={{ color: WA_TEAL, fontWeight: "700" }}>WhatsApp</Text>
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: WHITE,
  },
  header: {
    paddingHorizontal: 16,
    paddingBottom: 14,
  },
  headerTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    color: WHITE,
    fontSize: 20,
    fontWeight: "900",
    letterSpacing: -0.2,
  },
  subtitle: {
    color: "#E5DAFF",
    fontSize: 12,
    marginTop: 1,
  },
  headerAction: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: WHITE,
    borderRadius: 24,
    paddingHorizontal: 14,
    height: 42,
    marginTop: 13,
    gap: 9,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: TEXT,
    paddingVertical: 0,
  },

  filterBar: {
    backgroundColor: WHITE,
    borderBottomWidth: 1,
    borderBottomColor: HAIRLINE,
  },
  filterRow: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  filterPill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 18,
    backgroundColor: "#F3F2F8",
  },
  filterPillActive: {
    backgroundColor: "#D8FDD2",
  },
  filterPillText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: SUBTEXT,
  },
  filterPillTextActive: {
    color: "#0A5C36",
    fontWeight: "800",
  },

  chatList: {
    backgroundColor: WHITE,
  },
  chatRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 16,
    backgroundColor: WHITE,
  },
  chatRowPressed: {
    backgroundColor: "#F5F6F6",
  },
  avatarWrap: {
    position: "relative",
    marginRight: 13,
    paddingVertical: 12,
  },
  avatarCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
  },
  waMiniBadge: {
    position: "absolute",
    right: -1,
    bottom: 11,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: WA_GREEN,
    borderWidth: 2,
    borderColor: WHITE,
    alignItems: "center",
    justifyContent: "center",
  },
  chatBody: {
    flex: 1,
    paddingVertical: 13,
    paddingRight: 16,
    justifyContent: "center",
  },
  chatBodyDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: HAIRLINE,
  },
  chatTopLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  chatName: {
    flex: 1,
    fontSize: 15.5,
    fontWeight: "800",
    color: TEXT,
  },
  tagBadge: {
    backgroundColor: "#F2EEFF",
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 10,
  },
  tagBadgeText: {
    fontSize: 10.5,
    fontWeight: "800",
    color: PURPLE,
  },
  chatBottomLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 5,
    gap: 8,
  },
  previewRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  chatPreview: {
    flex: 1,
    fontSize: 13,
    color: SUBTEXT,
  },
  openPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: WA_TEAL,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  openPillText: {
    color: WHITE,
    fontSize: 11,
    fontWeight: "800",
  },

  centerState: {
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 60,
    gap: 10,
  },
  loadingText: {
    color: SUBTEXT,
    fontSize: 13,
    fontWeight: "600",
  },
  emptyWrap: {
    alignItems: "center",
    paddingHorizontal: 32,
    paddingTop: 56,
  },
  emptyAvatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: WA_SOFT,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "900",
    color: TEXT,
  },
  emptyText: {
    fontSize: 13,
    color: SUBTEXT,
    textAlign: "center",
    lineHeight: 19,
    marginTop: 6,
  },

  footerInfo: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 24,
    paddingTop: 22,
  },
  footerInfoText: {
    fontSize: 11.5,
    color: SUBTEXT,
    textAlign: "center",
  },
});