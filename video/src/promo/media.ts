/**
 * The promo's media. Leave a value null to render the placeholder. To use a
 * real clip, put it in video/public/rec/ and set its file name here; for the
 * voiceover, put each ElevenLabs clip in video/public/vo/ and name it here.
 */
export const MEDIA: { recordings: Record<string, string | null>; voiceover: Record<string, string | null> } = {
  recordings: {
    "r1-valuables": null,
    "r2-checkin": null,
    "r3-stopped": null,
    "r4-waiting": null,
    "r5-idapp": null,
    "r6-release": null,
    "r7-plan": null,
    "r8-ccdscan": null,
  },
  /** One clip per line of VOICEOVER (timeline.ts), e.g. "vo01": "vo01.mp3". */
  voiceover: {},
};

/** Set true once the recordings were made with the pointer hidden, to draw Balcon's cursor over them. */
export const DRAW_CURSOR_ON_CLIPS = false;
