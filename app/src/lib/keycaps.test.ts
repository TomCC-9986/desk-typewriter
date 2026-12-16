import { describe, expect, it } from "vitest";
import { keyForCharacter, KeycapInput } from "./keycaps";

describe("clickable keycaps", () => {
  it("maps every shifted legend back to the same mechanical key", () => {
    const keys = new KeycapInput();
    for (const name of "1234567890-;.ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
      keys.press("shiftL", 0);
      const shifted = keys.press(name, 0);
      expect(keyForCharacter(shifted)).toBe(name);
      expect(keys.press(name, 0)).toBe(name.toLowerCase());
    }
  });

  it("toggles lock and allows a one-off case change", () => {
    const keys = new KeycapInput();
    expect(keys.press("lock", 0)).toBe("");
    expect(keys.press("Z", 0)).toBe("Z");
    keys.press("shiftR", 1);
    expect(keys.press("A", 1)).toBe("a");
    expect(keys.press("B", 2)).toBe("B");
    expect(keys.press("1", 3)).toBe("1");
    keys.press("lock", 4);
    expect(keys.press("C", 4)).toBe("c");
    expect(keys.press(".", 5, true)).toBe("?");
  });

  it("advances to the next four-column tab stop", () => {
    const keys = new KeycapInput();
    expect(keys.press("tab", 0)).toBe("    ");
    expect(keys.press("tab", 19)).toBe(" ");
    expect(keys.press("space", 2)).toBe(" ");
  });
});
