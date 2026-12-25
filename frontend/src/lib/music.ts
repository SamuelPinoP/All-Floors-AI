/** The pieces a world can have, in the words of the panel. `backend/app/services/music.py` knows them by the same names. */
export const MUSIC: ReadonlyArray<{ value: string; label: string }> = [
  { value: "none", label: "No music" },
  { value: "morning", label: "Calm morning: flute, harp and strings" },
  { value: "forest", label: "Old forest: clarinet and oboe, slow" },
  { value: "journey", label: "Journey: horns over quick celli" },
  { value: "city", label: "City at night: a piano alone" },
  { value: "snow", label: "Snow: bells and harp" },
];
