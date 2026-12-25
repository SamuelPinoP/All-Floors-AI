/** How one person looks. Colours are ordinary web colours. */
export interface Look {
  body: "man" | "woman";
  /** 1 is an average build. */
  build: number;
  hairstyle: "tousled" | "short" | "bun" | "long" | "ponytail" | "curly" | "bald";
  beard: "none" | "moustache" | "full";
  hat: "none" | "cap" | "straw" | "beanie";
  top: "jacket" | "coat" | "shirt" | "tee" | "dress";
  shoes: "boots" | "shoes";
  /** A backpack, or a scarf in the trim colour. */
  carries: "nothing" | "pack" | "scarf";
  skin: string; lips: string; hair: string; eyes: string;
  /** What `top` is made in, its bands and buttons, and what shows under it. */
  jacket: string; trim: string; shirt: string;
  trousers: string; boots: string; pack: string; hatColor: string;
}

export const EXPLORER: Look = {
  body: "man", build: 1, hairstyle: "tousled", beard: "none", hat: "none", top: "jacket", shoes: "boots", carries: "pack",
  skin: "#c98d68", lips: "#a65f4d", hair: "#3a2418", eyes: "#4d7a8c", jacket: "#2f6f78", trim: "#d98e3f", shirt: "#e7dcc6",
  trousers: "#4a4338", boots: "#5a3a24", pack: "#8a6236", hatColor: "#8a6236",
};
export const GUIDE: Look = {
  body: "woman", build: 0.93, hairstyle: "bun", beard: "none", hat: "none", top: "jacket", shoes: "boots", carries: "scarf",
  skin: "#8d5a3c", lips: "#7a3f37", hair: "#1d1512", eyes: "#5a3b22", jacket: "#b5482f", trim: "#efd9a7", shirt: "#f2e8d5",
  trousers: "#2f3a4d", boots: "#33261e", pack: "#6b4a2c", hatColor: "#6b4a2c",
};

/** Two people with the same shape differ only in colour, so their body is modelled once. */
export function shapeOf(look: Look): string {
  return [look.body, look.build, look.hairstyle, look.beard, look.hat, look.top, look.shoes, look.carries].join();
}
