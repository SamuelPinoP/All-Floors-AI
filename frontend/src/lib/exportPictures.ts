/** How many pixels the pictures on exported surfaces are across. One tile covers about two metres of wall. */
export const PICTURE_SIDES = [512, 1024, 2048, 4096] as const;
export type PictureSide = (typeof PICTURE_SIDES)[number];
export const PICTURE_SIDE: PictureSide = 1024;

export const PICTURE_WORDS: Record<PictureSide, string> = {
  512: "512 pixels, for phones and the web", 1024: "1024 pixels, for most games", 2048: "2048 pixels, for close views", 4096: "4096 pixels, for film and very close views",
};
