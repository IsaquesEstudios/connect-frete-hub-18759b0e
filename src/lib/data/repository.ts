import type { BroadcastMessage, Message, MessageReplyInfo, Tag, User, UserProfilePatch, UserType } from "./types";

export type BroadcastAudience =
  | { kind: "all" }
  | { kind: "empresas" }
  | { kind: "motoristas" }
  | { kind: "colaboradores" }
  | { kind: "tag"; tagId: string };

export type NewUserInput =
  | { type: "empresa"; name: string; password: string; cnpj: string }
  | { type: "motorista"; name: string; password: string; placa: string }
  | { type: "admin"; name: string; password: string };

export interface Repository {
  // users
  listUsers(): User[];
  getUser(id: string): User | undefined;
  createUser(u: NewUserInput): User;
  updateUser(id: string, patch: UserProfilePatch): User | undefined;
  /** Como updateUser, mas espera o banco confirmar e lança erro se falhar. */
  saveUser(id: string, patch: UserProfilePatch): Promise<User | undefined>;
  applyLocalUserPatch(id: string, patch: UserProfilePatch): User | undefined;
  refreshUsers(): Promise<void>;
  // messages
  listMessages(conversationId: string, options?: { staffInbox?: boolean }): Message[];
  refreshMessages(): Promise<void>;
  // carregamento sob demanda
  hasMoreConversations?(): boolean;
  isLoadingConversations?(): boolean;
  loadMoreConversations?(reset?: boolean): Promise<void>;
  getHistoryState?(otherUserId: string): { loading: boolean; hasMore: boolean; loaded: boolean };
  loadConversationHistory?(otherUserId: string, meId: string, older?: boolean): Promise<void>;
  sendMessage(input: { fromUserId: string; toUserId: string; body: string; replyTo?: MessageReplyInfo }): Message;
  deleteMessage(id: string): void;
  deleteConversation(conversationId: string): void;
  markConversationRead(conversationId: string, viewer: "admin" | "user", options?: { staffInbox?: boolean }): void;
  unreadCount(conversationId: string, viewer: "admin" | "user"): number;
  /** Não lidas endereçadas a um usuário específico (nunca as próprias). */
  unreadForViewer(conversationId: string, viewerId: string): number;

  // conversations
  listConversations(options?: { staffId?: string }): {
    user: User;
    lastMessage?: Message;
    unreadForAdmin: number;
    tagIds: string[];
  }[];
  // tags
  listTags(): Tag[];
  createTag(input: { label: string; color: string }): Tag;
  updateTag(id: string, patch: { label?: string; color?: string }): Tag | undefined;
  deleteTag(id: string): void;
  getConversationTagIds(conversationId: string): string[];
  setConversationTags(conversationId: string, tagIds: string[]): void;
  // broadcasts
  resolveBroadcastRecipients(audience: BroadcastAudience): User[];
  sendBroadcast(input: {
    body: string;
    audience: BroadcastAudience;
    fromUserId: string;
    onProgress?: (sent: number, total: number) => void;
    onDone?: (failed: number, total: number) => void;
  }): BroadcastMessage;
  listBroadcasts(): BroadcastMessage[];
  // presence / typing (ephemeral)
  setPresence(userId: string, online: boolean): void;
  isOnline(userId: string): boolean;
  getLastSeen(userId: string): number | null;
  sendTyping(conversationId: string, fromUserId: string): void;
  // subs
  subscribe(cb: () => void): () => void;
  subscribeEphemeral(cb: (e: { type: string; payload: unknown }) => void): () => void;
  // loading
  isBootstrapped(): boolean;
  getSyncState(): { phase: "idle" | "syncing"; done: number; total: number };
  subscribeSync(cb: (s: { phase: "idle" | "syncing"; done: number; total: number }) => void): () => void;
  // utils
  nextNumberFor(type: UserType): string;
}
