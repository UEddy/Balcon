/**
 * Real Telegram screenshots from the phone, in video/public/rec/. Each scene
 * shows its screenshot in the phone frame; while one is null the scene shows
 * an empty frame that says which screenshot is missing. No drawn chats.
 */
export const TELEGRAM: Record<"ownerReminder" | "heirLeftToYou" | "ownerClaimsOpen", string | null> = {
  /** The owner's chat with the bot: "You're connected", then the deadline reminder. */
  ownerReminder: null,
  /** The heir's chat: "Something was left to you", with Accept and Decline. */
  heirLeftToYou: null,
  /** The owner's chat: "Claims are open because a check-in was missed". */
  ownerClaimsOpen: null,
};
