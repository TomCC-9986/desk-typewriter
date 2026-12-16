// The two printed legends on the number and punctuation keys.
const lower = "1234567890-;.";
const upper = "!@#$%^&*()_:?";

export function keyForCharacter(ch: string): string {
  if (ch === " ") return "space";
  const i = upper.indexOf(ch);
  return i < 0 ? ch.toUpperCase() : lower[i];
}

/** Shift applies to the next click. Lock changes alphabetic clicks until released. */
export class KeycapInput {
  private shift = false;
  private lock = false;

  press(name: string, column: number, heldShift = false): string {
    if (name === "shiftL" || name === "shiftR") { this.shift = !this.shift; return ""; }
    if (name === "lock") { this.lock = !this.lock; return ""; }
    const shifted = heldShift || this.shift;
    this.shift = false;
    if (name === "tab") return " ".repeat(4 - column % 4);
    if (name === "space") return " ";
    if (name.length !== 1) return "";
    const i = lower.indexOf(name);
    if (i >= 0) return shifted ? upper[i] : name;
    return shifted !== this.lock ? name.toUpperCase() : name.toLowerCase();
  }
}
