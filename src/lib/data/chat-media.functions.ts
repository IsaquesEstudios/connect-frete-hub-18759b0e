import { createServerFn } from "@tanstack/react-start";
import { EXT_SUPABASE_URL } from "@/integrations/supabase/external-config";

const BUCKET = "chat-media";

const MAX_BYTES = 6 * 1024 * 1024; // as telas já limitam a 5 MB

// Os arquivos ficam em links públicos: só entram formatos que o chat usa. HTML, SVG e
// executáveis ficam de fora porque poderiam rodar código no navegador de quem abre.
const DOC_MIME: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
  csv: "text/csv",
};

export function resolveMediaType(name: string, mime: string): { ext: string; mime: string } | null {
  const fromName = name.includes(".") ? (name.split(".").pop() ?? "").toLowerCase() : "";
  if (DOC_MIME[fromName]) return { ext: fromName, mime: DOC_MIME[fromName] };
  const media = /^(image|audio|video)\/([a-z0-9.+-]+)/i.exec(mime);
  if (!media || /svg|xml/i.test(media[2])) return null;
  const subtype = media[2].toLowerCase().replace(/^x-/, "");
  const ext = subtype === "jpeg" ? "jpg" : subtype === "mpeg" ? "mp3" : subtype;
  return { ext: ext.replace(/[^a-z0-9]/g, "").slice(0, 6) || "bin", mime };
}

/**
 * Upload de mídia do chat (imagem, áudio, documento) para o Storage.
 * Recebe FormData (multipart) — muito mais confiável que base64 no corpo JSON,
 * que estourava o limite de payload e fazia a mensagem sumir depois.
 */
export const uploadChatMedia = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => {
    if (!(data instanceof FormData)) throw new Error("Envio inválido.");
    return data;
  })
  .handler(async ({ data }) => {
    const { requireActiveCaller, requireServiceKey } = await import("./caller.server");
    const serviceKey = requireServiceKey();
    const token = data.get("accessToken");
    const caller = await requireActiveCaller(serviceKey, typeof token === "string" ? token : undefined);

    const file = data.get("file") as Blob | null;
    if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function") {
      throw new Error("Arquivo não recebido.");
    }
    const name = (data.get("name") as string) || (file as File).name || "arquivo";
    if (file.size > MAX_BYTES) throw new Error("Arquivo muito grande. O limite é 5 MB.");
    const media = resolveMediaType(name, file.type);
    if (!media) throw new Error("Tipo de arquivo não permitido no chat.");
    const mime = media.mime;
    const path = `${caller.id}/${crypto.randomUUID()}.${media.ext}`;

    const uploadRes = await fetch(
      `${EXT_SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`,
      {
        method: "POST",
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          "Content-Type": mime,
          "cache-control": "31536000",
        },
        body: await file.arrayBuffer(),
      },
    );
    if (!uploadRes.ok) {
      const detail = await uploadRes.text().catch(() => "");
      throw new Error(`Não foi possível enviar o arquivo. ${detail}`.trim());
    }

    return {
      url: `${EXT_SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path}`,
      name,
      mime,
    };
  });
