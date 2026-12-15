import { describe, expect, it, vi } from "vitest";
import { fetchWithRetry } from "@/lib/net/retry-fetch";

describe("fetchWithRetry", () => {
  it("tenta de novo após falha de conexão e não mostra erro se der certo", async () => {
    vi.useFakeTimers();
    const base = vi.fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(new Response("ok"));
    const p = fetchWithRetry("https://x/rest", { method: "POST", body: "{}" }, base);
    await vi.runAllTimersAsync();
    expect(await (await p).text()).toBe("ok");
    expect(base).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("só mostra o erro depois de esgotar as tentativas", async () => {
    vi.useFakeTimers();
    const base = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const p = fetchWithRetry("https://x/rest", {}, base);
    const check = expect(p).rejects.toThrow("Failed to fetch");
    await vi.runAllTimersAsync();
    await check;
    expect(base).toHaveBeenCalledTimes(4);
    vi.useRealTimers();
  });

  it("não repete gravação quando o servidor responde 503", async () => {
    const base = vi.fn().mockResolvedValue(new Response("", { status: 503 }));
    const res = await fetchWithRetry("https://x/rest", { method: "POST" }, base);
    expect(res.status).toBe(503);
    expect(base).toHaveBeenCalledTimes(1);
  });
});
