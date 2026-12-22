/**
 * MengTo `project-scan-ui` inspired single-clock optical scanline controller.
 * One clock drives the vermilion light edge, reveal scalar (0 -> 1), and beam settle
 * so beam intensity reaches exact 0 on the final frame with zero floating remnants.
 */

export interface ScanPose {
  /** Normalized vertical sweep progress [0..1] */
  reveal: number;
  /** Emitter beam intensity [0..1], strictly 0 when reveal === 1 or idle */
  beamAlpha: number;
  /** Active sweep flag */
  active: boolean;
}

export function evaluateScanPose(
  elapsedMs: number,
  durationMs: number,
  reducedMotion: boolean,
): ScanPose {
  if (reducedMotion) {
    return { reveal: 1, beamAlpha: 0, active: false };
  }
  if (elapsedMs <= 0) {
    return { reveal: 0, beamAlpha: 0, active: true };
  }
  const rawT = Math.min(1, elapsedMs / Math.max(1, durationMs));
  // Smooth ease-out-cubic for optical travel
  const reveal = 1 - Math.pow(1 - rawT, 3);

  if (rawT >= 1) {
    return { reveal: 1, beamAlpha: 0, active: false };
  }

  // Soft ramp-in during first 10%, crisp hold, smooth fade to exact 0 at final frame
  const rampIn = Math.min(1, rawT / 0.1);
  const rampOut = rawT > 0.84 ? Math.max(0, (1 - rawT) / 0.16) : 1;
  const beamAlpha = Number((rampIn * rampOut).toFixed(4));

  return { reveal, beamAlpha, active: true };
}
