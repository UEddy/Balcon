/** The part of qrcode 1.5.4's browser build that Balcon uses. */
declare module "qrcode" {
  export function toDataURL(text: string, options?: { errorCorrectionLevel?: "L" | "M" | "Q" | "H"; margin?: number; width?: number }): Promise<string>;
}
