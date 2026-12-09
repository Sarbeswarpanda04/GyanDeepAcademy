import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  RefreshControl,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Feather, Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { supabase } from "../../lib/supabase";
import {
  ChatRole,
  createGroupChatRoom,
  fetchInstituteDirectory,
  getOrCreateDirectRoom,
  InstituteMemberOption,
} from "../../lib/chatService";

export type RoomSummary = {
  id: string;
  type: "direct" | "group";
  title: string;
  subtitle: string;
  lastMessageText: string;
  lastMessageAt: string;
  unread: boolean;
};

type ChatListScreenProps = {
  instituteId: string;
  role: ChatRole;
  allowGroupCreate?: boolean;
  onOpenRoom: (roomId: string, roomTitle: string) => void;
};

const HEADER_GRADIENT = ["#D93877", "#8B1EC4", "#4C1D95"] as const;
const ACCENT_GRADIENT = ["#DB2777", "#6D1ED4"] as const;
const NAVY = "#2E1065";
const PURPLE = "#6D1ED4";
const PURPLE_SOFT = "#F3E8FF";
const PINK = "#DB2777";
const BG = "#FAF7FF";
const WHITE = "#FFFFFF";
const MUTED = "#6B6480";
const BORDER = "#ECE3FA";

const formatShortTime = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();

  if (sameDay) {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
};

export default function ChatListScreen({
  instituteId,
  role,
  allowGroupCreate = true,
  onOpenRoom,
}: ChatListScreenProps) {
  const insets = useSafeAreaInsets();
  const [userId, setUserId] = useState("");
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [filterTab, setFilterTab] = useState<"all" | "direct" | "group">("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // New chat / group modal state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [modalMode, setModalMode] = useState<"direct" | "group">("direct");
  const [directory, setDirectory] = useState<InstituteMemberOption[]>([]);
  const [loadingDir, setLoadingDir] = useState(false);
  const [dirSearch, setDirSearch] = useState("");
  const [groupTitle, setGroupTitle] = useState("");
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [creatingRoom, setCreatingRoom] = useState(false);

  const loadInbox = useCallback(async () => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      setUserId(user.id);

      const { data: myPartRows, error: partErr } = await supabase
        .from("chat_participants")
        .select(
          `
          room_id,
          last_read_at,
          chat_rooms!inner (
            id,
            institute_id,
            type,
            title,
            last_message_text,
            last_message_at
          )
        `,
        )
        .eq("user_id", user.id)
        .eq("chat_rooms.institute_id", instituteId);

      if (partErr) throw partErr;

      const rawRows = myPartRows ?? [];
      const directRoomIds = rawRows
        .filter((r: any) => r.chat_rooms?.type === "direct")
        .map((r: any) => r.room_id);

      // Resolve other participant names for direct chats
      const directNameMap = new Map<string, { name: string; role: string }>();
      if (directRoomIds.length > 0) {
        const { data: otherParts } = await supabase
          .from("chat_participants")
          .select("room_id, user_id")
          .in("room_id", directRoomIds)
          .neq("user_id", user.id);

        const otherUserIds = Array.from(
          new Set((otherParts ?? []).map((p: any) => p.user_id)),
        );

        const memberInfoMap = new Map<string, { name: string; role: string }>();
        if (otherUserIds.length > 0) {
          const [{ data: teamProfiles }, { data: ownerProfiles }] =
            await Promise.all([
              supabase
                .from("institute_team_members")
                .select("user_id, full_name, role")
                .eq("institute_id", instituteId)
                .in("user_id", otherUserIds),
              supabase
                .from("institute_members")
                .select("user_id, role")
                .eq("institute_id", instituteId)
                .in("user_id", otherUserIds),
            ]);

          for (const tp of teamProfiles ?? []) {
            memberInfoMap.set(tp.user_id, {
              name: tp.full_name?.trim() || "Teacher",
              role: tp.role || "teacher",
            });
          }

          for (const op of ownerProfiles ?? []) {
            if (!memberInfoMap.has(op.user_id)) {
              memberInfoMap.set(op.user_id, {
                name: op.role === "owner" ? "Institute Owner" : "Admin",
                role: op.role || "admin",
              });
            }
          }
        }

        for (const p of otherParts ?? []) {
          const info = memberInfoMap.get(p.user_id);
          directNameMap.set(p.room_id, {
            name:
              info?.name || `Member ${String(p.user_id).slice(0, 6)}`,
            role: info?.role || "member",
          });
        }
      }

      const mapped: RoomSummary[] = rawRows
        .map((row: any) => {
          const room = row.chat_rooms;
          const isGroup = room.type === "group";
          const peer = directNameMap.get(room.id);
          const lastAt = room.last_message_at || new Date().toISOString();
          const lastRead = row.last_read_at
            ? new Date(row.last_read_at).getTime()
            : 0;
          const isUnread =
            Boolean(room.last_message_text) &&
            new Date(lastAt).getTime() > lastRead;

          return {
            id: room.id,
            type: room.type,
            title: isGroup
              ? room.title || "Batch Group"
              : peer?.name || "Direct Chat",
            subtitle: isGroup ? "Batch / Group" : (peer?.role || "").toUpperCase(),
            lastMessageText: room.last_message_text || "Tap to start messaging",
            lastMessageAt: lastAt,
            unread: isUnread,
          };
        })
        .sort(
          (a, b) =>
            new Date(b.lastMessageAt).getTime() -
            new Date(a.lastMessageAt).getTime(),
        );

      setRooms(mapped);
    } catch (err: any) {
      console.warn("[ChatListScreen] loadInbox failed:", err?.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [instituteId]);

  useEffect(() => {
    void loadInbox();

    const channel = supabase
      .channel(`inbox:${instituteId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "chat_rooms",
          filter: `institute_id=eq.${instituteId}`,
        },
        () => {
          void loadInbox();
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [instituteId, loadInbox]);

  const filteredRooms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rooms.filter((r) => {
      if (filterTab !== "all" && r.type !== filterTab) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.lastMessageText.toLowerCase().includes(q)
      );
    });
  }, [rooms, filterTab, search]);

  const openNewChatModal = async (mode: "direct" | "group") => {
    setModalMode(mode);
    setDirSearch("");
    setGroupTitle("");
    setSelectedUserIds([]);
    setPickerOpen(true);

    setLoadingDir(true);
    try {
      let activeUserId = userId;
      if (!activeUserId) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        activeUserId = user?.id ?? "";
        if (activeUserId) setUserId(activeUserId);
      }

      if (!activeUserId) {
        setDirectory([]);
        return;
      }

      const list = await fetchInstituteDirectory(instituteId, activeUserId);
      setDirectory(list);
    } catch (err: any) {
      Alert.alert(
        "Directory error",
        err?.message || "Could not load institute members.",
      );
    } finally {
      setLoadingDir(false);
    }
  };

  const handleSelectDirectMember = async (member: InstituteMemberOption) => {
    if (!userId || creatingRoom) return;
    setCreatingRoom(true);
    try {
      const roomId = await getOrCreateDirectRoom(
        instituteId,
        userId,
        member.user_id,
      );
      setPickerOpen(false);
      await loadInbox();
      onOpenRoom(roomId, member.full_name);
    } catch (err: any) {
      Alert.alert("Chat failed", err?.message || "Could not open chat.");
    } finally {
      setCreatingRoom(false);
    }
  };

  const toggleGroupMember = (uid: string) => {
    setSelectedUserIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
  };

  const handleCreateGroup = async () => {
    if (!userId || !groupTitle.trim() || selectedUserIds.length === 0) return;
    setCreatingRoom(true);
    try {
      const title = groupTitle.trim();
      const roomId = await createGroupChatRoom(
        instituteId,
        userId,
        title,
        selectedUserIds,
      );
      setPickerOpen(false);
      await loadInbox();
      onOpenRoom(roomId, title);
    } catch (err: any) {
      Alert.alert(
        "Group creation failed",
        err?.message || "Could not create group chat.",
      );
    } finally {
      setCreatingRoom(false);
    }
  };

  const filteredDirectory = useMemo(() => {
    const q = dirSearch.trim().toLowerCase();
    if (!q) return directory;
    return directory.filter(
      (m) =>
        m.full_name.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q),
    );
  }, [directory, dirSearch]);

  const renderRoom = ({ item }: { item: RoomSummary }) => (
    <TouchableOpacity
      activeOpacity={0.85}
      style={styles.roomCard}
      onPress={() => onOpenRoom(item.id, item.title)}
    >
      <View
        style={[
          styles.avatar,
          item.type === "group" ? styles.groupAvatar : styles.directAvatar,
        ]}
      >
        {item.type === "group" ? (
          <Ionicons name="people" size={20} color={WHITE} />
        ) : (
          <Text style={styles.avatarLetter}>
            {item.title.charAt(0).toUpperCase()}
          </Text>
        )}
      </View>

      <View style={styles.roomBody}>
        <View style={styles.roomTopRow}>
          <Text style={styles.roomTitle} numberOfLines={1}>
            {item.title}
          </Text>
          <Text
            style={[styles.roomTime, item.unread && { color: PINK, fontWeight: "800" }]}
          >
            {formatShortTime(item.lastMessageAt)}
          </Text>
        </View>

        <View style={styles.roomBottomRow}>
          <Text
            style={[
              styles.roomPreview,
              item.unread && { color: NAVY, fontWeight: "700" },
            ]}
            numberOfLines={1}
          >
            {item.lastMessageText}
          </Text>

          {item.unread ? (
            <View style={styles.unreadDot} />
          ) : (
            !!item.subtitle && (
              <Text style={styles.rolePill}>{item.subtitle}</Text>
            )
          )}
        </View>
      </View>
    </TouchableOpacity>
  );

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" backgroundColor="#D93877" />

      <LinearGradient
        colors={HEADER_GRADIENT}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: Math.max(insets.top + 8, 28) }]}
      >
        <View style={styles.headerTopRow}>
          <View>
            <Text style={styles.headerEyebrow}>
              {role === "admin" ? "ADMIN MESSAGES" : "TEACHER MESSAGES"}
            </Text>
            <Text style={styles.headerTitle}>Chats & Batches</Text>
          </View>

          <View style={styles.headerActions}>
            {allowGroupCreate && (
              <TouchableOpacity
                style={styles.headerIconBtn}
                onPress={() => void openNewChatModal("group")}
              >
                <Ionicons name="people-outline" size={19} color={WHITE} />
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={styles.headerIconBtn}
              onPress={() => void openNewChatModal("direct")}
            >
              <Ionicons name="create-outline" size={19} color={WHITE} />
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.searchBar}>
          <Feather name="search" size={15} color="#FBCFE8" />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search messages or batch groups..."
            placeholderTextColor="rgba(255,255,255,0.72)"
            style={styles.searchInput}
          />
          {!!search && (
            <TouchableOpacity onPress={() => setSearch("")}>
              <Feather name="x" size={15} color={WHITE} />
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.tabsRow}>
          {(["all", "direct", "group"] as const).map((tab) => {
            const active = filterTab === tab;
            return (
              <TouchableOpacity
                key={tab}
                onPress={() => setFilterTab(tab)}
                style={[styles.tabChip, active && styles.tabChipActive]}
              >
                <Text
                  style={[
                    styles.tabChipText,
                    active && styles.tabChipTextActive,
                  ]}
                >
                  {tab === "all"
                    ? "All"
                    : tab === "direct"
                      ? "Direct"
                      : "Batch Groups"}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </LinearGradient>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={PINK} />
        </View>
      ) : (
        <FlatList
          data={filteredRooms}
          keyExtractor={(item) => item.id}
          renderItem={renderRoom}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void loadInbox();
              }}
              tintColor={PINK}
              colors={[PURPLE, PINK]}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyCard}>
              <Ionicons name="chatbubbles-outline" size={34} color={PINK} />
              <Text style={styles.emptyTitle}>No conversations yet</Text>
              <Text style={styles.emptySub}>
                Start a direct message or create a batch group to connect with
                teachers and students.
              </Text>
            </View>
          }
        />
      )}

      {/* New Chat / New Batch Group Modal */}
      <Modal
        visible={pickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => !creatingRoom && setPickerOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => !creatingRoom && setPickerOpen(false)}
          />
          <View style={styles.sheetCard}>
            <View style={styles.sheetHandle} />

            <View style={styles.sheetHeaderRow}>
              <Text style={styles.sheetTitle}>
                {modalMode === "group" ? "New Batch / Group Chat" : "New Direct Chat"}
              </Text>

              {allowGroupCreate && (
                <TouchableOpacity
                  onPress={() =>
                    setModalMode((prev) =>
                      prev === "direct" ? "group" : "direct",
                    )
                  }
                >
                  <Text style={styles.switchModeText}>
                    {modalMode === "direct" ? "+ Group" : "Direct"}
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            {modalMode === "group" && (
              <TextInput
                value={groupTitle}
                onChangeText={setGroupTitle}
                placeholder="Batch / Group name (e.g., Class 10 Science)"
                placeholderTextColor={MUTED}
                style={styles.modalInput}
              />
            )}

            <TextInput
              value={dirSearch}
              onChangeText={setDirSearch}
              placeholder="Search teacher or member by name or role..."
              placeholderTextColor={MUTED}
              style={styles.modalInput}
            />

            {loadingDir ? (
              <ActivityIndicator color={PINK} style={{ marginVertical: 24 }} />
            ) : (
              <FlatList
                data={filteredDirectory}
                keyExtractor={(item) => item.user_id}
                style={{ maxHeight: 300 }}
                ListEmptyComponent={
                  <Text style={styles.dirEmptyText}>
                    No teachers or members found for this institute.
                  </Text>
                }
                renderItem={({ item }) => {
                  const isSelected = selectedUserIds.includes(item.user_id);
                  return (
                    <TouchableOpacity
                      style={[
                        styles.memberRow,
                        isSelected && styles.memberRowSelected,
                      ]}
                      onPress={() =>
                        modalMode === "group"
                          ? toggleGroupMember(item.user_id)
                          : void handleSelectDirectMember(item)
                      }
                      disabled={creatingRoom}
                    >
                      <View style={styles.memberAvatar}>
                        <Text style={styles.memberAvatarText}>
                          {item.full_name.charAt(0).toUpperCase()}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.memberName}>{item.full_name}</Text>
                        <Text style={styles.memberRole}>
                          {item.role.toUpperCase()}
                        </Text>
                      </View>
                      {modalMode === "group" ? (
                        <Ionicons
                          name={
                            isSelected ? "checkmark-circle" : "ellipse-outline"
                          }
                          size={22}
                          color={isSelected ? PINK : MUTED}
                        />
                      ) : (
                        <Feather name="chevron-right" size={18} color={MUTED} />
                      )}
                    </TouchableOpacity>
                  );
                }}
              />
            )}

            {modalMode === "group" && (
              <TouchableOpacity
                disabled={
                  creatingRoom ||
                  !groupTitle.trim() ||
                  selectedUserIds.length === 0
                }
                onPress={() => void handleCreateGroup()}
                style={
                  (!groupTitle.trim() || selectedUserIds.length === 0) && {
                    opacity: 0.5,
                  }
                }
              >
                <LinearGradient
                  colors={ACCENT_GRADIENT}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.createGroupBtn}
                >
                  {creatingRoom ? (
                    <ActivityIndicator color={WHITE} />
                  ) : (
                    <Text style={styles.createGroupBtnText}>
                      Create Group ({selectedUserIds.length} selected)
                    </Text>
                  )}
                </LinearGradient>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BG },
  header: {
    paddingHorizontal: 16,
    paddingBottom: 14,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    gap: 10,
  },
  headerTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerEyebrow: {
    color: "#FBCFE8",
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 0.7,
  },
  headerTitle: { color: WHITE, fontSize: 21, fontWeight: "900", marginTop: 1 },
  headerActions: { flexDirection: "row", gap: 8 },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderRadius: 13,
    paddingHorizontal: 12,
    height: 40,
  },
  searchInput: { flex: 1, color: WHITE, fontSize: 13 },
  tabsRow: { flexDirection: "row", gap: 8 },
  tabChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.15)",
  },
  tabChipActive: { backgroundColor: WHITE },
  tabChipText: { color: WHITE, fontSize: 11.5, fontWeight: "700" },
  tabChipTextActive: { color: PURPLE, fontWeight: "800" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  listContent: { padding: 14, paddingBottom: 32, gap: 10 },
  roomCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: WHITE,
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: BORDER,
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
  },
  directAvatar: { backgroundColor: PURPLE },
  groupAvatar: { backgroundColor: PINK },
  avatarLetter: { color: WHITE, fontSize: 18, fontWeight: "900" },
  roomBody: { flex: 1, gap: 4 },
  roomTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  roomTitle: { color: NAVY, fontSize: 15, fontWeight: "800", flex: 1 },
  roomTime: { color: MUTED, fontSize: 11 },
  roomBottomRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  roomPreview: { color: MUTED, fontSize: 12.5, flex: 1 },
  unreadDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: PINK,
  },
  rolePill: {
    fontSize: 9.5,
    fontWeight: "800",
    color: PURPLE,
    backgroundColor: PURPLE_SOFT,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  emptyCard: {
    alignItems: "center",
    backgroundColor: WHITE,
    borderRadius: 18,
    padding: 28,
    marginTop: 24,
    borderWidth: 1,
    borderColor: BORDER,
  },
  emptyTitle: { color: NAVY, fontSize: 15, fontWeight: "800", marginTop: 10 },
  emptySub: {
    color: MUTED,
    fontSize: 12,
    textAlign: "center",
    marginTop: 6,
    lineHeight: 18,
  },
  dirEmptyText: {
    color: MUTED,
    fontSize: 12.5,
    textAlign: "center",
    paddingVertical: 20,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(22, 10, 48, 0.52)",
    justifyContent: "flex-end",
  },
  sheetCard: {
    backgroundColor: BG,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: Platform.OS === "ios" ? 30 : 20,
    gap: 10,
  },
  sheetHandle: {
    alignSelf: "center",
    width: 40,
    height: 5,
    borderRadius: 5,
    backgroundColor: "#D8CCF0",
  },
  sheetHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sheetTitle: { color: NAVY, fontSize: 16.5, fontWeight: "800" },
  switchModeText: { color: PINK, fontSize: 13, fontWeight: "800" },
  modalInput: {
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: "#E4D8F8",
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 42,
    color: NAVY,
    fontSize: 13.5,
  },
  memberRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: WHITE,
    padding: 10,
    borderRadius: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: BORDER,
  },
  memberRowSelected: { borderColor: PINK, backgroundColor: "#FFF5FA" },
  memberAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: PURPLE_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },
  memberAvatarText: { color: PURPLE, fontWeight: "800", fontSize: 14 },
  memberName: { color: NAVY, fontSize: 14, fontWeight: "700" },
  memberRole: { color: MUTED, fontSize: 10.5, fontWeight: "700" },
  createGroupBtn: {
    height: 46,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  createGroupBtnText: { color: WHITE, fontWeight: "800", fontSize: 13.5 },
});