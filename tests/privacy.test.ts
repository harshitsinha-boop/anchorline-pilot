import { afterEach, describe, expect, it, vi } from "vitest";
import { getDb, resetDbHandle } from "@/lib/db";
import { emails } from "@/lib/db/schema";
import { getInbox } from "@/lib/view/data";
import { hideAddresses, hideCodes } from "@/lib/view/privacy";

describe("addresses on public pages", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("shortens all but the recipient and the system's inbox", () => {
    vi.stubEnv("REPORT_TO", "karthik@firm.example"); vi.stubEnv("AGENTMAIL_INBOX_ID", "bot@agentmail.to");
    expect(hideAddresses("Jo <jo.smith+x@gmail.com>, Karthik@firm.example, bot@agentmail.to")).toBe("Jo <j…@gmail.com>, Karthik@firm.example, bot@agentmail.to");
  });
  it("never shows a confirmation code", () => {
    expect(hideCodes("reply with: CONFIRM 3031")).toBe("reply with: CONFIRM ••••"); expect(hideCodes("confirm: 3031 thanks")).not.toContain("3031"); expect(hideCodes("Confirmed. Rule version 4, 2026")).toBe("Confirmed. Rule version 4, 2026");
  });
  it("keeps a sender's name and address out of the inbox page, even as a temporary control address", async () => {
    vi.stubEnv("MOCK_MODE", "true"); vi.stubEnv("PGLITE_DIR", "memory"); vi.stubEnv("DATABASE_URL", ""); vi.stubEnv("CONTROL_SENDER", "jo.smith@gmail.com");
    resetDbHandle();
    await (await getDb()).insert(emails).values({ direction: "in", messageId: "m1", fromAddr: "jo.smith@gmail.com", fromRaw: "Jo Smith <jo.smith@gmail.com>", toAddr: "pilot@mock.invalid", subject: "Re: CONFIRM 4821", text: "CONFIRM 4821\nWrite to jo.smith@gmail.com", receivedAt: new Date() });
    const box = await getInbox();
    expect(box?.received[0]?.control).toBe(true);
    expect(JSON.stringify(box)).not.toMatch(/jo\.smith|Jo Smith|4821/);
  });
});
