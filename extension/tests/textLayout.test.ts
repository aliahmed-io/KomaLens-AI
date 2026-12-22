import { describe, expect, it } from "vitest";
import { evaluateScanPose } from "../src/lib/scanClock";
import {
  fitTextInBubble,
  resolveDirection,
  resolveFontFamily,
  wrapBalancedLines,
} from "../src/lib/textLayout";

describe("textLayout — comic lettering & Arabic RTL engine", () => {
  it("resolves comic, wild, editorial, and Arabic font presets cleanly", () => {
    expect(resolveFontFamily("comic", false)).toContain("Comic Neue");
    expect(resolveFontFamily("wild", false)).toContain("Bangers");
    expect(resolveFontFamily("editorial", false)).toContain("Space Grotesk");
    expect(resolveFontFamily("arabic-cairo", true)).toContain("Cairo");
    expect(resolveFontFamily("arabic-tajawal", true)).toContain("Tajawal");
  });

  it("scales bubble font size up and down with fontScale multiplier", () => {
    const base = fitTextInBubble("Whoa, nice!", 180, 140, "en", 1.0);
    const smaller = fitTextInBubble("Whoa, nice!", 180, 140, "en", 0.75);
    const larger = fitTextInBubble("Whoa, nice!", 180, 140, "en", 1.3);
    expect(smaller.fontSizePx).toBeLessThan(base.fontSizePx);
    expect(larger.fontSizePx).toBeGreaterThan(base.fontSizePx);
  });

  it("detects RTL direction for Arabic target language or Arabic script", () => {
    expect(resolveDirection("ar", "مرحبا")).toBe("rtl");
    expect(resolveDirection("en", "Hello world")).toBe("ltr");
    expect(resolveDirection("en", "القطار الأخير")).toBe("rtl");
  });

  it("avoids orphan single words when balancing multi-line comic text", () => {
    const lines = wrapBalancedLines(
      "The last train has already left the station",
      120,
      14,
      false,
    );
    expect(lines.length).toBeGreaterThanOrEqual(2);
    const lastLine = lines[lines.length - 1] ?? "";
    expect(lastLine.split(" ").length).toBeGreaterThanOrEqual(2);
  });

  it("fits English comic dialogue inside a compact speech bubble", () => {
    const plan = fitTextInBubble(
      "Drop your hesitation! Watch the blade!",
      160,
      140,
      "en",
    );
    expect(plan.direction).toBe("ltr");
    expect(plan.isArabic).toBe(false);
    expect(plan.fontSizePx).toBeGreaterThanOrEqual(10);
    expect(plan.fontSizePx).toBeLessThanOrEqual(120);
    expect(plan.lines.join(" ")).toBe("Drop your hesitation! Watch the blade!");
  });

  it("fits Arabic RTL dialogue with proper line height and direction", () => {
    const plan = fitTextInBubble(
      "القطار الأخير قد غادر بالفعل.",
      170,
      145,
      "ar",
    );
    expect(plan.direction).toBe("rtl");
    expect(plan.isArabic).toBe(true);
    expect(plan.lineHeight).toBeGreaterThan(1.2);
    expect(plan.lines.length).toBeGreaterThanOrEqual(1);
  });
});

describe("scanClock — MengTo project-scan-ui single-clock sweep", () => {
  it("settles beamAlpha to exact 0 on final frame", () => {
    const mid = evaluateScanPose(500, 1000, false);
    expect(mid.active).toBe(true);
    expect(mid.reveal).toBeGreaterThan(0);
    expect(mid.beamAlpha).toBeGreaterThan(0);

    const end = evaluateScanPose(1000, 1000, false);
    expect(end.active).toBe(false);
    expect(end.reveal).toBe(1);
    expect(end.beamAlpha).toBe(0);
  });

  it("opens settled immediately when prefers-reduced-motion is enabled", () => {
    const pose = evaluateScanPose(50, 1000, true);
    expect(pose.active).toBe(false);
    expect(pose.reveal).toBe(1);
    expect(pose.beamAlpha).toBe(0);
  });
});
