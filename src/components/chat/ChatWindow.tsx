import { useEffect, useMemo, useRef, useState } from "react";
import { ADMIN_ID, repo, type Message, type User } from "@/lib/data";
import { useQuickReplies } from "@/lib/chat/useQuickReplies";
import { useEphemeralVersion, useRepoVersion } from "@/lib/hooks/useRepo";
import { Button } from "@/components/ui/button";
import { LoadingSpinner } from "@/components/ui/loading";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Camera, CheckCheck, Clock, Copy, Download, ExternalLink, FileText, ImagePlus, Mic, Paperclip, Pencil, Reply, Send, Square, Trash2, X } from "lucide-react";
import { AdminEditUserDialog } from "@/components/admin/AdminEditUserDialog";
import { AudioMessage } from "./AudioMessage";
import { isAudioBody, isFileBody, isImageBody, mediaSrc, messagePreview, parseFileBody } from "@/lib/chat/messagePreview";
import { getExternalUserEmailsForIds } from "@/lib/data/emails.functions";
import { reportEmailsUnavailable, EMAIL_UNAVAILABLE_LABEL } from "@/lib/data/emails-client";
import { formatPhone } from "@/lib/format-phone";
import { toast } from "sonner";
import { userDetailFields, userDetailsText } from "@/lib/user-details";
import { optimizeImage } from "@/lib/media/optimize";
import { supabase } from "@/integrations/supabase/loose-client";
import { getMyContato } from "@/lib/data/entregas.functions";
import { uploadMedia } from "@/lib/media/upload";
import { Badge } from "@/components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

function perfilLabel(user: User) {
  const perfilEmpresa = (user as { perfilEmpresa?: string }).perfilEmpresa;
  if (user.type === "admin") return "Administrador";
  if (user.type === "colaborador") return "Equipe de apoio";
  if (perfilEmpresa) {
    const map: Record<string, string> = {
      transportador: "Transportadora",
      embarcador: "Empresa",
      agenciador: "Agência de carga",
    };
    return map[perfilEmpresa] || perfilEmpresa;
  }
  if (user.type === "empresa") return "Empresa";
  if (user.type === "motorista") return "Motorista";
  return "";
}

function MessageTicks({ message, recipientIsStaff }: { message: Message; recipientIsStaff: boolean }) {
  if (message.id.startsWith("tmp_")) return <Clock className="h-3 w-3 opacity-80" aria-label="Enviando" />;
  // O flag do destinatário é quem define "lida".
  const read = recipientIsStaff ? message.readByAdmin : message.readByUser;
  if (read) return <CheckCheck className="h-3.5 w-3.5 text-sky-300" aria-label="Lida" />;
  return <CheckCheck className="h-3.5 w-3.5 opacity-80" aria-label="Entregue" />;
}


function fmtTime(ts: number) {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function fmtDay(ts: number) {
  const d = new Date(ts);
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Hoje";
  if (d.toDateString() === y.toDateString()) return "Ontem";
  return d.toLocaleDateString();
}

function isOwnMessage(message: Message, currentUserId: string, otherUserId: string) {
  // Em uma conversa aberta, a posição da bolha deve seguir o par exibido:
  // mensagens vindas do contato ficam à esquerda; mensagens enviadas ao
  // contato ficam à direita. Isso evita inverter tudo quando existem registros
  // antigos ou IDs de conversa normalizados.
  if (message.fromUserId === otherUserId) return false;
  if (message.toUserId === otherUserId) return true;
  if (message.toUserId === currentUserId) return false;
  return message.fromUserId === currentUserId;
}

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5MB


interface Props {
  me: User;
  other: User;
  viewer: "admin" | "user";
  /** Caixa unificada da equipe (somente admin). Colaborador vê apenas a própria conversa. */
  sharedInbox?: boolean;
}

export function ChatWindow({ me, other, viewer, sharedInbox }: Props) {
  const v = useRepoVersion();
  const ev = useEphemeralVersion();
  const [text, setText] = useState("");
  // Mensagem pré-preenchida vinda de "Falar pelo sistema" na página da entrega.
  useEffect(() => {
    const key = `chat-draft:${other.id}`;
    const draft = sessionStorage.getItem(key);
    if (draft) {
      sessionStorage.removeItem(key);
      setText(draft);
    }
  }, [other.id]);
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashDismissed, setSlashDismissed] = useState(false);
  const { items: quickReplies } = useQuickReplies();
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [editOpen, setEditOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [otherEmail, setOtherEmail] = useState(other.email ?? "");
  const [otherEmailLoading, setOtherEmailLoading] = useState(false);
  // Cliente só vê o WhatsApp da equipe se o admin liberou essa forma de contato.
  const [showWhatsapp, setShowWhatsapp] = useState(viewer === "admin");
  useEffect(() => {
    if (viewer === "admin") return;
    let cancelled = false;
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const op = await getMyContato({ data: { accessToken: data.session?.access_token } });
        if (!cancelled) setShowWhatsapp(op.whatsapp);
      } catch {
        // sem resposta: o número continua escondido
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [viewer, me.id]);

  // Cada par (eu ↔ outro) tem sua própria conversa, identificada pelos
  // IDs (UUIDs) dos usuários. O admin vê a caixa unificada com todas as
  // mensagens trocadas entre a equipe e o usuário.
  const conversationId = [me.id, other.id].sort().join("__");
  // Conversa é sempre estritamente entre duas pessoas.
  void sharedInbox;
  const useStaffInbox = false;


  // Feedback visual ao trocar de conversa
  useEffect(() => {
    setSwitching(true);
    setReplyTo(null);
    const t = window.setTimeout(() => setSwitching(false), 250);
    return () => clearTimeout(t);
  }, [conversationId]);

  const messages = useMemo(
    () => repo.listMessages(conversationId, { staffInbox: useStaffInbox }),
    [conversationId, useStaffInbox, v],
  );
  const history = repo.getHistoryState?.(other.id) ?? { loading: false, hasMore: false, loaded: true };
  const prependHeightRef = useRef<number | null>(null);

  // Ao abrir a conversa, busca só as últimas mensagens.
  useEffect(() => {
    void repo.loadConversationHistory?.(other.id, me.id, false);
  }, [other.id, me.id]);

  const loadOlder = () => {
    const el = scrollRef.current;
    prependHeightRef.current = el ? el.scrollHeight - el.scrollTop : null;
    void repo.loadConversationHistory?.(other.id, me.id, true);
  };

  const otherOnline = useMemo(() => repo.isOnline(other.id), [other.id, ev, v]);

  useEffect(() => {
    let cancelled = false;
    setOtherEmail("");
    if (other.id === me.id) {
      setOtherEmail(me.email ?? "");
      setOtherEmailLoading(false);
      return;
    }
    setOtherEmailLoading(true);
    getExternalUserEmailsForIds({ data: { userIds: [other.id] } })
      .then((map) => {
        if (cancelled) return;
        setOtherEmail(map[other.id] || "");
        setOtherEmailLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        reportEmailsUnavailable(err);
        setOtherEmail(EMAIL_UNAVAILABLE_LABEL);
        setOtherEmailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [other.id, other.email, me.id, me.email]);

  // Só marca como lida quando a conversa está realmente visível e em foco.
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (document.visibilityState !== "visible" || !document.hasFocus()) return;
    const t = window.setTimeout(() => {
      repo.markConversationRead(conversationId, viewer, { staffInbox: useStaffInbox });
    }, 700);
    return () => window.clearTimeout(t);
  }, [conversationId, viewer, useStaffInbox, v, messages.length]);

  useEffect(() => {
    let busy = false;
    const refresh = () => {
      if (busy) return;
      busy = true;
      void repo.refreshMessages().finally(() => {
        busy = false;
      });
    };
    refresh();
    const interval = window.setInterval(refresh, 1200);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [conversationId]);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible" && document.hasFocus()) {
        repo.markConversationRead(conversationId, viewer, { staffInbox: useStaffInbox });
      }
    };
    const onFocus = () => repo.markConversationRead(conversationId, viewer, { staffInbox: useStaffInbox });
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onFocus);
    };
  }, [conversationId, viewer, useStaffInbox]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (prependHeightRef.current !== null) {
      // Carregou mensagens antigas: mantém a posição de leitura.
      el.scrollTop = el.scrollHeight - prependHeightRef.current;
      prependHeightRef.current = null;
      return;
    }
    el.scrollTop = el.scrollHeight;
  }, [messages.length, conversationId]);

  useEffect(() => {
    if (!recording) return;
    const id = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [recording]);

  function sendBody(body: string, quote?: Message | null) {
    const trimmed = body.trim();
    if (!trimmed) return;
    // Snapshot da mensagem citada: sobrevive à exclusão da original.
    const replyTo = quote
      ? {
          id: quote.id,
          body: quote.body,
          fromName: isOwnMessage(quote, me.id, other.id) ? me.name : other.name,
        }
      : undefined;
    repo.sendMessage({ fromUserId: me.id, toUserId: other.id, body: trimmed, replyTo });
  }

  function sendText() {
    const current = text;
    if (!current.trim()) return;
    setText("");
    const quote = replyTo;
    setReplyTo(null);
    sendBody(current, quote);
  }

  // Mensagens rápidas: digitar "/" no início do campo abre a lista de títulos.
  const slashQuery = text.startsWith("/") ? text.slice(1).trim().toLowerCase() : null;
  const slashMatches =
    slashQuery === null
      ? []
      : quickReplies.filter(
          (q) =>
            !slashQuery ||
            q.title.toLowerCase().includes(slashQuery) ||
            q.body.toLowerCase().includes(slashQuery),
        );
  const slashOpen = slashQuery !== null && !slashDismissed && !recording;

  function applyQuickReply(qr: { body: string } | undefined) {
    if (!qr) return;
    setText(qr.body);
    setSlashDismissed(true);
    setSlashIndex(0);
  }

  useEffect(() => {
    if (!text.startsWith("/")) setSlashDismissed(false);
  }, [text]);



  async function handleFile(file: File | undefined | null) {
    if (!file) return;
    if (file.size > MAX_ATTACHMENT_BYTES) {
      alert("Arquivo muito grande. Limite 5MB.");
      return;
    }
    try {
      // Otimiza imagens e envia para o Storage — a mensagem guarda só a URL.
      const blob = file.type.startsWith("image/")
        ? await optimizeImage(file, { maxDimension: 1600, targetBytes: 400_000 })
        : file;
      const up = await uploadMedia(blob, file.name || "imagem.jpg");
      sendBody("img:" + up.url);
    } catch (e) {
      console.error(e);
      alert("Falha ao enviar o arquivo.");
    }
  }

  async function handleDocument(file: File | undefined | null) {
    if (!file) return;
    if (file.size > MAX_ATTACHMENT_BYTES) {
      alert("Arquivo muito grande. Limite 5MB.");
      return;
    }
    try {
      const up = await uploadMedia(file, file.name);
      const payload = JSON.stringify({ name: up.name, url: up.url, mime: up.mime });
      sendBody("file:" + payload);
    } catch (e) {
      console.error(e);
      alert("Falha ao enviar o arquivo.");
    }
  }


  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "";
      // Bitrate baixo (~24kbps) — voz continua nítida e reduz muito o tamanho.
      const rec = new MediaRecorder(stream, {
        ...(mime ? { mimeType: mime } : {}),
        audioBitsPerSecond: 24_000,
      });
      audioChunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: mime || "audio/webm" });
        if (blob.size > MAX_ATTACHMENT_BYTES) {
          alert("Áudio muito longo. Grave um trecho menor.");
        } else {
          try {
            const up = await uploadMedia(blob, "audio.webm");
            sendBody("aud:" + up.url);
          } catch (err) {
            console.error(err);
            alert("Falha ao enviar o áudio.");
          }
        }
        setRecordSeconds(0);
      };
      mediaRecorderRef.current = rec;
      rec.start();
      setRecording(true);
    } catch (e) {
      console.error(e);
      alert("Não foi possível acessar o microfone.");
    }
  }

  function stopRecording() {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== "inactive") rec.stop();
    setRecording(false);
  }

  function cancelRecording() {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== "inactive") {
      rec.ondataavailable = null;
      rec.onstop = null;
      rec.stop();
      rec.stream.getTracks().forEach((t) => t.stop());
    }
    setRecording(false);
    setRecordSeconds(0);
  }

  const groups: { day: string; items: Message[] }[] = [];
  for (const m of messages) {
    const day = fmtDay(m.createdAt);
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.items.push(m);
    else groups.push({ day, items: [m] });
  }

  const otherColor =
    other.type === "empresa"
      ? "bg-[hsl(var(--company))]"
      : other.type === "motorista"
        ? "bg-[hsl(var(--driver))]"
        : "bg-primary";

  const isAdmin = viewer === "admin";

  return (
    <div className="flex h-full flex-col bg-background">
      <Sheet>
        <SheetTrigger asChild>
          <button
            type="button"
            className="flex items-center gap-3 border-b bg-card px-4 py-3 text-left w-full hover:bg-accent transition-colors"
            aria-label={`Ver perfil de ${other.name}`}
          >
            <div className="relative shrink-0">
              {other.fotoUrl ? (
                <img
                  src={other.fotoUrl}
                  alt={other.name}
                  className="h-10 w-10 rounded-full object-cover"
                />
              ) : (
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-full text-sm font-semibold text-white ${otherColor}`}
                >
                  {other.name
                    .split(" ")
                    .slice(0, 2)
                    .map((s) => s[0])
                    .join("")}
                </div>
              )}
              {otherOnline && (
                <span
                  className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-card"
                  aria-label="online"
                />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-medium truncate">{other.name}</div>
              <div className="text-xs text-muted-foreground flex items-center gap-1.5">
                <span>{other.number}</span>
                <span>·</span>
                {otherOnline ? (
                  <span className="inline-flex items-center gap-1 text-emerald-600 font-medium">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    online
                  </span>
                ) : (
                  <span>offline</span>
                )}
              </div>
            </div>

          </button>
        </SheetTrigger>
        <SheetContent className="flex h-[100dvh] flex-col">
          <div className="shrink-0">
          <SheetHeader>
            <SheetTitle>Perfil</SheetTitle>
            <SheetDescription>Dados de {other.name}</SheetDescription>
          </SheetHeader>
          <div className="mt-6 flex items-center gap-3">
            {other.fotoUrl ? (
              <img
                src={other.fotoUrl}
                alt={other.name}
                className="h-14 w-14 rounded-full object-cover"
              />
            ) : (
              <div
                className={`flex h-14 w-14 items-center justify-center rounded-full text-lg font-semibold text-white ${otherColor}`}
              >
                {other.name
                  .split(" ")
                  .slice(0, 2)
                  .map((s) => s[0])
                  .join("")}
              </div>
            )}
            <div className="min-w-0">
              <div className="font-semibold truncate">{other.name}</div>
              <div className="text-xs text-muted-foreground">
                {other.number} · {otherOnline ? "online" : "offline"}
              </div>
            </div>
          </div>
          <Badge variant="default" className="mt-3 w-fit">
            {perfilLabel(other)}
          </Badge>
          </div>
          <div className="mt-4 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1 text-sm">
            {userDetailFields(
              other,
              otherEmailLoading ? "Carregando email..." : otherEmail || undefined,
            )
              .filter((f) => showWhatsapp || f.label !== "WhatsApp")
              .map((f) => (
                <ProfileField key={f.label} label={f.label} value={f.value} />
              ))}
          </div>
          {viewer === "admin" && other.type !== "admin" && (
            <div className="shrink-0 flex flex-wrap gap-2 border-t pt-3">
              <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}>
                <Pencil className="h-4 w-4 mr-1" /> Editar dados
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(
                      userDetailsText(other, otherEmail || undefined),
                    );
                    toast.success("Informações copiadas.");
                  } catch {
                    toast.error("Não foi possível copiar.");
                  }
                }}
              >
                <Copy className="h-4 w-4 mr-1" /> Copiar informações
              </Button>
            </div>
          )}
        </SheetContent>
      </Sheet>
      <AdminEditUserDialog user={other} open={editOpen} onOpenChange={setEditOpen} />



      <div ref={scrollRef} className="relative flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {(switching || (history.loading && !history.loaded && messages.length === 0)) && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/80 backdrop-blur-sm">
            <LoadingSpinner size="md" label="Carregando conversa..." />
          </div>
        )}
        {history.loaded && history.hasMore && messages.length > 0 && (
          <div className="flex justify-center">
            <Button variant="outline" size="sm" onClick={loadOlder} disabled={history.loading}>
              {history.loading ? "Carregando..." : "Carregar mensagens mais antigas"}
            </Button>
          </div>
        )}
        {groups.length === 0 && !history.loading && (
          <div className="text-center text-sm text-muted-foreground pt-10">
            Nenhuma mensagem ainda. Diga olá!
          </div>
        )}
        {groups.map((g) => (
          <div key={g.day} className="space-y-2">
            <div className="flex justify-center">
              <span className="rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground">
                {g.day}
              </span>
            </div>
            {g.items.map((m) => {
              const mine = isOwnMessage(m, me.id, other.id);
              const isImage = isImageBody(m.body);
              const isAudio = isAudioBody(m.body);
              const isFile = isFileBody(m.body);
              const isMedia = isImage || isAudio || isFile;
              return (
                <div
                  key={m.id}
                  id={`msg-${m.id}`}
                  className={`group flex items-center gap-2 ${mine ? "justify-end" : "justify-start"}`}
                >
                  {mine && <ReplyMessageButton onClick={() => setReplyTo(m)} />}
                  {isAdmin && mine && (
                    <DeleteMessageButton onConfirm={() => repo.deleteMessage(m.id)} />
                  )}
                  <div
                    className={`max-w-[75%] rounded-2xl text-sm shadow-sm ${
                      isImage ? "p-1" : "px-3 py-2"
                    } ${
                      mine
                        ? "bg-primary text-primary-foreground rounded-br-sm"
                        : "bg-card border rounded-bl-sm"
                    }`}
                  >
                    <div
                      className={`text-[11px] font-semibold mb-1 ${mine ? "text-primary-foreground/90" : "text-primary"} ${isMedia ? "px-2 pt-1" : ""}`}
                    >
                      {mine ? me.name : other.name}
                    </div>
                    {m.replyTo && (
                      <button
                        type="button"
                        onClick={() => {
                          const el = document.getElementById(`msg-${m.replyTo?.id}`);
                          el?.scrollIntoView({ behavior: "smooth", block: "center" });
                        }}
                        className={`block w-full text-left mb-1 rounded-md border-l-4 px-2 py-1 overflow-hidden ${
                          mine
                            ? "border-primary-foreground/70 bg-primary-foreground/10"
                            : "border-primary/70 bg-muted"
                        } ${isMedia ? "mx-2 mt-0.5" : ""}`}
                      >
                        <div
                          className={`text-[11px] font-semibold truncate ${
                            mine ? "text-primary-foreground/90" : "text-primary"
                          }`}
                        >
                          {m.replyTo.fromName || "Mensagem"}
                        </div>
                        <div
                          className={`text-xs line-clamp-2 ${
                            mine ? "text-primary-foreground/80" : "text-muted-foreground"
                          }`}
                        >
                          {messagePreview(m.replyTo.body)}
                        </div>
                      </button>
                    )}
                    {isImage ? (
                      <ImagePreview src={mediaSrc(m.body)} />
                    ) : isAudio ? (
                      <AudioMessage src={mediaSrc(m.body)} mine={mine} />
                    ) : isFile ? (
                      <FileAttachment body={m.body} mine={mine} />
                    ) : (
                      <div className="whitespace-pre-wrap break-words">{m.body}</div>
                    )}
                    <div
                      className={`mt-1 text-[10px] flex items-center gap-1 justify-end ${mine ? "text-primary-foreground/70" : "text-muted-foreground"} ${isMedia ? "px-2 pb-1" : ""}`}
                    >
                      <span>{fmtTime(m.createdAt)}</span>
                      {mine && (
                        <MessageTicks
                          message={m}
                          recipientIsStaff={other.type === "admin" || other.type === "colaborador"}
                        />
                      )}

                    </div>
                  </div>
                  {!mine && <ReplyMessageButton onClick={() => setReplyTo(m)} />}
                  {isAdmin && !mine && (
                    <DeleteMessageButton onConfirm={() => repo.deleteMessage(m.id)} />
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <form
        className="border-t bg-card p-3 flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          sendText();
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            void handleFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            void handleFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <input
          ref={docInputRef}
          type="file"
          accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden"
          onChange={(e) => {
            void handleDocument(e.target.files?.[0]);
            e.target.value = "";
          }}
        />


        {replyTo && !recording && (
          <div className="flex items-start gap-2 rounded-lg border-l-4 border-primary bg-muted/60 px-2 py-1.5">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-primary truncate">
                {isOwnMessage(replyTo, me.id, other.id) ? me.name : other.name}
              </div>
              <div className="text-xs text-muted-foreground line-clamp-2">
                {messagePreview(replyTo.body)}
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-6 w-6 shrink-0"
              onClick={() => setReplyTo(null)}
              aria-label="Cancelar resposta"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        )}

        <div className="flex gap-2 items-center">
        {recording ? (
          <>
            <div className="flex-1 flex items-center gap-2 text-sm">
              <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
              <span className="tabular-nums">
                Gravando {Math.floor(recordSeconds / 60)}:
                {String(recordSeconds % 60).padStart(2, "0")}
              </span>
            </div>
            <Button type="button" variant="ghost" size="icon" onClick={cancelRecording}>
              <Trash2 className="h-4 w-4" />
            </Button>
            <Button type="button" size="icon" onClick={stopRecording}>
              <Square className="h-4 w-4" />
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => fileInputRef.current?.click()}
              title="Enviar imagem"
            >
              <ImagePlus className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => cameraInputRef.current?.click()}
              title="Tirar foto"
            >
              <Camera className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => docInputRef.current?.click()}
              title="Enviar arquivo (PDF, documento)"
            >
              <Paperclip className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={startRecording}
              title="Gravar áudio"
            >
              <Mic className="h-4 w-4" />
            </Button>
            <div className="relative flex-1">
              {slashOpen && slashMatches.length > 0 && (
                <div className="fixed inset-x-3 bottom-24 z-50 max-h-[50vh] overflow-y-auto rounded-xl border bg-popover p-1.5 shadow-lg sm:absolute sm:inset-x-auto sm:bottom-full sm:left-0 sm:mb-2 sm:w-full sm:max-h-64 sm:rounded-md sm:p-1 sm:shadow-md">
                  <div className="px-2 py-1 text-[11px] uppercase tracking-wide text-muted-foreground">
                    Mensagens rápidas
                  </div>
                  {slashMatches.map((qr, i) => (
                    <button
                      key={qr.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        applyQuickReply(qr);
                      }}
                      onMouseEnter={() => setSlashIndex(i)}
                      className={`block w-full rounded-lg px-3 py-3 text-left sm:rounded-sm sm:px-2 sm:py-1.5 ${
                        i === slashIndex ? "bg-accent" : ""
                      }`}
                    >
                      <div className="truncate text-sm font-medium">{qr.title}</div>
                      <div className="text-xs text-muted-foreground line-clamp-2 sm:truncate">{qr.body}</div>
                    </button>
                  ))}
                </div>
              )}
              <textarea
                value={text}
                rows={1}
                onChange={(e) => {
                  setText(e.target.value);
                  setSlashIndex(0);
                  const el = e.currentTarget;
                  el.style.height = "auto";
                  el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
                }}
                onKeyDown={(e) => {
                  if (slashOpen && slashMatches.length > 0) {
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setSlashIndex((i) => (i + 1) % slashMatches.length);
                      return;
                    }
                    if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setSlashIndex((i) => (i - 1 + slashMatches.length) % slashMatches.length);
                      return;
                    }
                    if (e.key === "Enter" || e.key === "Tab") {
                      e.preventDefault();
                      applyQuickReply(slashMatches[slashIndex] ?? slashMatches[0]);
                      return;
                    }
                    if (e.key === "Escape") {
                      e.preventDefault();
                      setSlashDismissed(true);
                      return;
                    }
                  }
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    sendText();
                    const el = e.currentTarget;
                    el.style.height = "auto";
                  }
                }}
                placeholder={
                  other.id === ADMIN_ID
                    ? "Escreva uma mensagem para o Admin... (digite / para mensagens rápidas)"
                    : `Responder ${other.name}... (digite / para mensagens rápidas)`
                }
                autoComplete="off"
                className="flex min-h-9 w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-base leading-6 shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm"
              />

            </div>
            <Button type="submit" size="icon" disabled={!text.trim()}>
              <Send className="h-4 w-4" />
            </Button>
          </>
        )}
        </div>
      </form>
    </div>
  );
}

function ReplyMessageButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="opacity-60 sm:opacity-0 sm:group-hover:opacity-100 transition text-muted-foreground hover:text-foreground p-1"
      aria-label="Responder mensagem"
    >
      <Reply className="h-3.5 w-3.5" />
    </button>
  );
}

function FileAttachment({ body, mine }: { body: string; mine: boolean }) {
  const f = parseFileBody(body);
  if (!f) return null;
  return (
    <a
      href={f.url}
      download={f.name}
      target="_blank"
      rel="noreferrer"
      className={`flex items-center gap-2 min-w-[180px] max-w-[280px] rounded-lg px-2 py-1 ${
        mine ? "hover:bg-primary-foreground/10" : "hover:bg-accent"
      }`}
    >
      <div
        className={`flex h-9 w-9 items-center justify-center rounded-md shrink-0 ${
          mine ? "bg-primary-foreground/20" : "bg-muted"
        }`}
      >
        <FileText className="h-5 w-5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{f.name}</div>
        <div className={`text-[10px] ${mine ? "text-primary-foreground/70" : "text-muted-foreground"}`}>
          Toque para abrir
        </div>
      </div>
    </a>
  );
}

function DeleteMessageButton({ onConfirm }: { onConfirm: () => void }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <button
          type="button"
          className="opacity-0 group-hover:opacity-100 transition text-muted-foreground hover:text-destructive p-1"
          aria-label="Excluir mensagem"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Excluir mensagem?</AlertDialogTitle>
          <AlertDialogDescription>
            Essa ação não pode ser desfeita. A mensagem será removida permanentemente e não
            poderá ser recuperada.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>Excluir</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ImagePreview({ src }: { src: string }) {
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(false);

  useEffect(() => {
    if (!open) setZoom(false);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="block focus:outline-none"
      >
        <img
          src={src}
          alt="anexo"
          loading="lazy"
          className="max-h-64 max-w-full w-auto h-auto rounded-xl object-contain cursor-zoom-in"
        />
      </button>
      {open && (
        <div
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in overflow-auto"
        >
          <div
            className="absolute top-4 right-4 flex items-center gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            <a
              href={src}
              target="_blank"
              rel="noreferrer"
              aria-label="Abrir em nova aba"
              className="h-10 w-10 rounded-full bg-white/10 text-white hover:bg-white/20 flex items-center justify-center"
            >
              <ExternalLink className="h-5 w-5" />
            </a>
            <a
              href={src}
              download="imagem"
              aria-label="Baixar imagem"
              className="h-10 w-10 rounded-full bg-white/10 text-white hover:bg-white/20 flex items-center justify-center"
            >
              <Download className="h-5 w-5" />
            </a>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Fechar"
              className="h-10 w-10 rounded-full bg-white/10 text-white hover:bg-white/20 flex items-center justify-center"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <img
            src={src}
            alt="anexo ampliado"
            onClick={(e) => {
              e.stopPropagation();
              setZoom((z) => !z);
            }}
            className={
              zoom
                ? "max-w-none rounded-lg object-contain shadow-2xl cursor-zoom-out"
                : "max-h-[92vh] max-w-[92vw] w-auto h-auto rounded-lg object-contain shadow-2xl cursor-zoom-in"
            }
          />
        </div>
      )}
    </>
  );
}

function ProfileField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-medium break-words">{value}</div>
    </div>
  );
}
