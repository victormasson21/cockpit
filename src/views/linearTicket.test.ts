import { describe, expect, it } from "vitest";
import { linearTicketUrl } from "./linearTicket";

describe("linearTicketUrl", () => {
  it("builds the issue url from a ticket id", () => {
    expect(linearTicketUrl("ENG-1234")).toBe("https://linear.app/elder/issue/ENG-1234");
  });
  it("trims pasted whitespace", () => {
    expect(linearTicketUrl("  ENG-1234\n")).toBe("https://linear.app/elder/issue/ENG-1234");
  });
  it("returns null for blank input", () => {
    expect(linearTicketUrl("   ")).toBeNull();
  });
});
