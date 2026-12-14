import { describe, expect, it } from "vitest";
import { shouldHideUnloadedConversation } from "../lib/chat/conversationVisibility";

describe("visibilidade das conversas ainda não carregadas", () => {
  it("mantém um contato com etiqueta visível mesmo fora do primeiro lote", () => {
    expect(
      shouldHideUnloadedConversation({
        query: "",
        filterActive: true,
        hasMoreConversations: true,
        hasLastMessage: false,
      }),
    ).toBe(false);
  });

  it("mantém um contato encontrado pela busca visível", () => {
    expect(
      shouldHideUnloadedConversation({
        query: "JC AGÊNCIA",
        filterActive: false,
        hasMoreConversations: true,
        hasLastMessage: false,
      }),
    ).toBe(false);
  });

  it("resume a lista geral aos contatos do primeiro lote", () => {
    expect(
      shouldHideUnloadedConversation({
        query: "",
        filterActive: false,
        hasMoreConversations: true,
        hasLastMessage: false,
      }),
    ).toBe(true);
  });

  it("não esconde uma conversa cuja última mensagem já foi carregada", () => {
    expect(
      shouldHideUnloadedConversation({
        query: "",
        filterActive: false,
        hasMoreConversations: true,
        hasLastMessage: true,
      }),
    ).toBe(false);
  });
});
