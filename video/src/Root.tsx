import { Composition } from "remotion";
import { CheckInLoop } from "./CheckInLoop";
import { ClaimLoop } from "./ClaimLoop";
import { Promo } from "./promo/Promo";
import { FPS, TOTAL } from "./promo/timeline";

/** 720 x 960, 30 fps, 8 s each; one composition per loop and theme. */
export function Root() {
  const common = { width: 720, height: 960, fps: 30, durationInFrames: 240 } as const;
  return (
    <>
      <Composition id="checkin-light" component={CheckInLoop} defaultProps={{ theme: "light" as const }} {...common} />
      <Composition id="checkin-dark" component={CheckInLoop} defaultProps={{ theme: "dark" as const }} {...common} />
      <Composition id="claim-light" component={ClaimLoop} defaultProps={{ theme: "light" as const }} {...common} />
      <Composition id="claim-dark" component={ClaimLoop} defaultProps={{ theme: "dark" as const }} {...common} />
      {/* Screen only, for the site's hero windows. */}
      <Composition id="hero-checkin-light" component={CheckInLoop} defaultProps={{ theme: "light" as const, bare: true }} {...common} />
      <Composition id="hero-checkin-dark" component={CheckInLoop} defaultProps={{ theme: "dark" as const, bare: true }} {...common} />
      <Composition id="hero-claim-light" component={ClaimLoop} defaultProps={{ theme: "light" as const, bare: true }} {...common} />
      <Composition id="hero-claim-dark" component={ClaimLoop} defaultProps={{ theme: "dark" as const, bare: true }} {...common} />
      {/* The promo, timed to its voiceover (about 2 minutes 6 seconds), light only. */}
      <Composition id="promo" component={Promo} width={1920} height={1080} fps={FPS} durationInFrames={Math.round(TOTAL * FPS)} />
    </>
  );
}
