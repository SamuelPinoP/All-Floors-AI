import type { ChatStreamEvent, LibraryAsset, Maps, Place, Project, ProjectSummary, StreamEvent, SystemInfo, Together } from "./types";
import type { Spell } from "./engine/spells";
import type { LocalAi } from "./lib/localAi";
import type { Maker, MakerJob } from "./lib/maker";
import type { PictureLook } from "./lib/pictures";
import type { Seen } from "./lib/usePicture";

export interface GameOptions {
  title: string;
  author: string;
  about: string;
  /** The id of the thing a player has to find. */
  goal: string | null;
  /** Won when everything is picked up. */
  collect?: boolean;
  /** A program with a window of its own, in place of a page for a browser. */
  windows?: boolean;
  /** The files that its people are made from. */
  people: string[];
  /** The finished models that it shows. */
  models: string[];
}

/** `fetch`, with words a person can use when the local server isn't there. */
async function reach(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(path, init);
  } catch (cause) {
    if (init?.signal?.aborted) throw cause;
    throw new Error("The studio can't reach its own server. Start All Floors AI again, then try once more.", { cause });
  }
}

/** The server understood and said no, so sending the same again would not help. */
export class Refused extends Error {}

async function errorMessage(response: Response): Promise<string> {
  try {
    const body = await response.json();
    if (typeof body.detail === "string") return body.detail;
    if (Array.isArray(body.detail)) return body.detail.map((d: { msg?: string }) => d.msg).join("; ");
  } catch {
    /* ignore */
  }
  return `That didn't work (error ${response.status}). Try again, and restart All Floors AI if it keeps happening.`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await reach(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!response.ok) throw response.status < 500 ? new Refused(await errorMessage(response)) : new Error(await errorMessage(response));
  // Some answers are only "done", with nothing in them.
  return (response.status === 204 ? undefined : await response.json()) as T;
}

/** One file that goes to another program: what it's called, which recording it is, and how loud. */
/** What a surface covers: the walls or the roof of a thing, or the ground of the world. */
export type SurfacePart = "walls" | "roof" | "ground";
export interface SentFile { name: string; heard?: string; loud: number }
/** A folder on this PC with something that went to another program, and what lies in it now. */
export interface Handover {
  id: string; of: string; label: string; program: string; made: string; folder: string;
  /** The object that a model or a surface belongs to, and which part of it a surface covers. */
  thing?: string; part?: SurfacePart;
  files: SentFile[];
  found: Array<{ name: string; state: "same" | "changed" | "new"; bytes: number }>;
  /** Files that can't be heard, such as a project of the other program. */
  others: string[];
}

/** A spell that any world can have. */
export interface KeptSpell { id: string; spell: Omit<Spell, "id"> }

/** Somebody in the world, and what was said before. */
export interface Meeting { greeting: string; turns: Array<{ you: string; they: string }> }

export const api = {
  starters: () => request<{ starters: LibraryAsset[] }>("/api/starters"),
  meet: (id: string, person: string) => request<Meeting>(`/api/projects/${id}/people/${encodeURIComponent(person)}`),
  talk: (id: string, person: string, said: { message: string; here: [number, number]; hour: number }) =>
    request<{ say: string; source: "local AI" | "rules"; project: Project | null }>(`/api/projects/${id}/people/${encodeURIComponent(person)}/talk`, {
      method: "POST", body: JSON.stringify(said),
    }),
  moreDesigns: (id: string, turn: string, wish: { like?: string; answer?: string }) =>
    request<{ project: Project }>(`/api/projects/${id}/designs/${turn}/more`, { method: "POST", body: JSON.stringify(wish) }),
  /** Puts a design in the world. `spot` is where somebody clicked for it to stand, and the way it faces. */
  pickDesign: (id: string, turn: string, design: string, lookingAt?: [number, number], spot?: { at: [number, number]; turn: number }, playFrom?: [number, number, number]) =>
    request<{ project: Project }>(`/api/projects/${id}/designs/${turn}/pick`, { method: "POST", body: JSON.stringify({ design, looking_at: lookingAt, play_from: playFrom, ...spot }) }),
  /** Puts a design into Created, for any world, without placing it. */
  keepDesign: (id: string, turn: string, design: string) =>
    request<unknown>(`/api/projects/${id}/designs/${turn}/keep`, { method: "POST", body: JSON.stringify({ design }) }),
  forget: (id: string, person: string) =>
    request<unknown>(`/api/projects/${id}/people/${encodeURIComponent(person)}/talks`, { method: "DELETE" }),
  assets: (id: string) => request<{ assets: LibraryAsset[] }>(`/api/projects/${id}/assets`),
  importAsset: (id: string, name: string, license: string, text: string) =>
    request<LibraryAsset>(`/api/projects/${id}/assets/import`, {
      method: "POST", body: JSON.stringify({ name, license, text }),
    }),
  /** Keeps a sound file on this PC and says what it is called there. */
  /** Makes a folder on this PC for something that goes to another program. */
  sendFurther: (what: { project: string; of: string; thing?: string; part?: SurfacePart; label: string; program: string; files: Array<{ name: string; heard?: string; loud?: number }> }) =>
    request<Handover>("/api/further", { method: "POST", body: JSON.stringify(what) }),
  putFurther: async (place: string, name: string, file: Blob) => {
    const answer = await reach(`/api/further/${place}/${encodeURIComponent(name)}`, { method: "PUT", body: file });
    if (!answer.ok) throw new Error(await errorMessage(answer));
  },
  /** What went out from a world, and what changed in each folder since. */
  sentFurther: (id: string) => request<{ sent: Handover[] }>(`/api/projects/${id}/further`),
  /** Keeps a picture of a surface on this PC, and says what a world calls it. */
  keepPicture: async (picture: Blob): Promise<string> => {
    const answer = await reach("/api/pictures", { method: "POST", body: picture });
    if (!answer.ok) throw new Error(await errorMessage(answer));
    return ((await answer.json()) as { file: string }).file;
  },
  lookFurther: (place: string) => request<Handover>(`/api/further/${place}`),
  fetchFurther: async (place: string, name: string) => {
    const answer = await reach(`/api/further/${place}/${encodeURIComponent(name)}`);
    if (!answer.ok) throw new Error(await errorMessage(answer));
    return answer.arrayBuffer();
  },
  /** Which of the suggested programs are on this PC. */
  programsHere: () => request<{ installed: string[] }>("/api/programs"),
  startFurther: (place: string, program: string) => request<{ started: boolean }>(`/api/further/${place}/start/${program}`, { method: "POST" }),
  /** Opens the folder in the PC's own file window. */
  showFurther: (place: string) => request<{ shown: boolean }>(`/api/further/${place}/show`, { method: "POST" }),
  endFurther: async (place: string) => {
    const answer = await reach(`/api/further/${place}`, { method: "DELETE" });
    if (!answer.ok) throw new Error(await errorMessage(answer));
  },
  /** What somebody made or brought in, in any world, the newest first. */
  created: () => request<{ created: LibraryAsset[] }>("/api/created"),
  nameCreated: async (id: string, name: string) => { const answer = await reach(`/api/created/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) }); if (!answer.ok) throw new Error(await errorMessage(answer)); },
  dropCreated: async (id: string) => { const gone = await reach(`/api/created/${id}`, { method: "DELETE" }); if (!gone.ok) throw new Error(await errorMessage(gone)); },
  /** Spells that were kept for any world. */
  keptSpells: () => request<{ spells: KeptSpell[] }>("/api/spells"),
  keepSpell: (spell: Spell) => request<KeptSpell>("/api/spells", { method: "POST", body: JSON.stringify(spell) }),
  dropSpell: async (id: string) => { const gone = await reach(`/api/spells/${id}`, { method: "DELETE" }); if (!gone.ok) throw new Error(await errorMessage(gone)); },
  keepSound: (file: Blob) => request<{ file: string }>("/api/sounds", {
    method: "POST", body: file, headers: { "Content-Type": "application/octet-stream" },
  }),
  /** A GLB file with its own pictures. */
  importModel: (id: string, name: string, license: string, file: Blob) =>
    request<LibraryAsset>(`/api/projects/${id}/assets/model?${new URLSearchParams({ name, license })}`, {
      method: "POST", body: file, headers: { "Content-Type": "model/gltf-binary" },
    }),
  /** With `near`, the backend finds a good place close to it for what the commands add. */
  edit: (id: string, commands: Array<Record<string, unknown>>, near?: [number, number]) =>
    request<{ project: Project; changes: Array<{ object_id?: string; feature_id?: string }>; said?: string }>(`/api/projects/${id}/edits`, {
      method: "POST", body: JSON.stringify({ commands, near }),
    }),
  /** A master and the floors under it, asked from any of them. */
  maps: (id: string) => request<Maps>(`/api/projects/${id}/maps`),
  startFloor: (master: string, floor: { how: "words" | "land" | "world"; place: Place; name?: string; world_id?: string }) =>
    request<Project>(`/api/projects/${master}/maps`, { method: "POST", body: JSON.stringify(floor) }),
  moveFloor: (id: string, { x, z, size_m, turn }: Place) =>
    request<Project>(`/api/projects/${id}/place`, { method: "PUT", body: JSON.stringify({ x, z, size_m, turn }) }),
  leaveMaster: (id: string) => request<Project>(`/api/projects/${id}/place`, { method: "DELETE" }),
  /** A changed version of an object's model, in its place. `every` changes all copies of a model that somebody brought. `exact`: the file was saved by the studio, at its real size. `said` is the chat message that asked for it, and its answer. */
  bringBack: (id: string, object: string, file: Blob, every: boolean, exact = false, said?: { message: string; reply: string } | { version: string; program: string }) =>
    request<{ project: Project; changes: Array<{ object_id?: string; feature_id?: string }> }>(`/api/projects/${id}/objects/${encodeURIComponent(object)}/model?${new URLSearchParams({ every: String(every), exact: String(exact), ...said })}`, {
      method: "POST", body: file, headers: { "Content-Type": "model/gltf-binary" },
    }),
  /** What a photo or a sketch shows, in words. The server is on this PC, and it keeps nothing. */
  readPicture: (look: PictureLook) => request<Seen>("/api/pictures/read", { method: "POST", body: JSON.stringify(look) }),
  system: () => request<SystemInfo>("/api/system"),
  projects: () => request<{ projects: ProjectSummary[] }>("/api/projects"),
  project: (id: string) => request<Project>(`/api/projects/${id}`),
  createProject: (name?: string) =>
    request<Project>("/api/projects", {
      method: "POST",
      body: JSON.stringify({ name: name ?? null }),
    }),
  deleteProject: (id: string) =>
    request<{ deleted: string }>(`/api/projects/${id}`, { method: "DELETE" }),
  renameProject: (id: string, name: string) =>
    request<Project>(`/api/projects/${id}`, { method: "PATCH", body: JSON.stringify({ name }) }),
  duplicateProject: (id: string) => request<Project>(`/api/projects/${id}/duplicate`, { method: "POST" }),
  restoreProject: (id: string) => request<Project>(`/api/projects/${id}/restore`, { method: "POST" }),
  savePicture: (id: string, picture: Blob) =>
    request<{ picture_at: string }>(`/api/projects/${id}/picture`, {
      method: "PUT", body: picture, headers: { "Content-Type": "image/jpeg" },
    }),
  /** A Godot project around the world the viewport made. */
  godotProject: async (id: string, world: Blob) => {
    const response = await fetch(`/api/projects/${id}/export/godot`, {
      method: "POST", body: world, headers: { "Content-Type": "model/gltf-binary" },
    });
    if (!response.ok) throw new Error(await errorMessage(response));
    return response.blob();
  },
  /** A new project from a world file. */
  openWorld: (file: Blob) => request<Project>("/api/worlds", {
    method: "POST", body: file, headers: { "Content-Type": "application/octet-stream" },
  }),
  /** A copy of the clearing, a small place that ships with the studio. */
  openClearing: () => request<Project>("/api/samples/clearing", { method: "POST" }),
  /** What a world can become in this studio. */
  gameKinds: () => request<{ browser: boolean; windows: boolean }>("/api/games"),
  /** The world as a game that plays without the studio, zipped. */
  game: async (id: string, options: GameOptions) => {
    const response = await reach(`/api/projects/${id}/export/game`, {
      method: "POST", body: JSON.stringify(options), headers: { "Content-Type": "application/json" },
    });
    if (!response.ok) throw new Error(await errorMessage(response));
    return response.blob();
  },
  rebuild: (id: string) => request<Project>(`/api/projects/${id}/rebuild`, { method: "POST" }),
  restoreEditHistory: (id: string, cursor: number) =>
    request<Project>(`/api/projects/${id}/edits/history/${cursor}`, { method: "POST" }),
  loadModel: () => request<Record<string, unknown>>("/api/system/model/load", { method: "POST" }),
  localAi: () => request<LocalAi>("/api/local-ai"),
  startLocalAi: () => request<LocalAi>("/api/local-ai/start", { method: "POST" }),
  pauseLocalAi: () => request<LocalAi>("/api/local-ai/pause", { method: "POST" }),
  /** What makes objects from pictures and words on this PC. */
  maker: () => request<Maker>("/api/maker"),
  startMaker: (part: "objects" | "words") => request<Maker>(`/api/maker/${part}/start`, { method: "POST" }),
  pauseMaker: (part: "objects" | "words") => request<Maker>(`/api/maker/${part}/pause`, { method: "POST" }),
  stopMaking: () => request<Maker>("/api/maker/stop", { method: "POST" }),
  make: (id: string, asked: { name: string; height_m: number; words: string }, picture: Blob | null) =>
    request<MakerJob>(`/api/projects/${id}/make?${new URLSearchParams({ ...asked, height_m: String(asked.height_m) })}`, {
      method: "POST", body: picture, headers: { "Content-Type": picture?.type || "application/octet-stream" },
    }),
  unloadModel: () => request<Record<string, unknown>>("/api/system/model/unload", { method: "POST" }),
};

/** The address of a world's picture. The time makes the browser fetch a new one after a change. */
export function pictureUrl(project: ProjectSummary): string | null {
  return project.picture_at && `/api/projects/${project.id}/picture?at=${encodeURIComponent(project.picture_at)}`;
}

/** Stream generation progress over POST + server-sent events. */
export async function generateStream(
  projectId: string,
  prompt: string,
  onEvent: (event: StreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  return postStream(`/api/projects/${projectId}/blueprint/stream`, { prompt }, onEvent, signal);
}

/** Makes a new master from words and joins saved worlds in it, with the same steps as a new world. */
export const togetherStream = (wish: Together, onEvent: (event: StreamEvent) => void, signal?: AbortSignal): Promise<void> =>
  postStream("/api/worlds/together/stream", wish, onEvent, signal);

export async function chatStream(
  projectId: string,
  message: string,
  selectedObjectId: string | null,
  /** The ground in the middle of the view, as x and z. New things go near it. */
  lookingAt: [number, number] | undefined,
  /** Where Play begins, as x and z, and the way the player looks then. An enemy to fight stands ahead of it. */
  playFrom: [number, number, number] | undefined,
  /** Where the person looks from, as x and z, so that "to the left" is their left. */
  lookingFrom: [number, number] | undefined,
  onEvent: (event: ChatStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  return postStream(`/api/projects/${projectId}/chat/stream`, {
    message, selected_object_id: selectedObjectId, looking_at: lookingAt, play_from: playFrom, looking_from: lookingFrom,
  }, onEvent, signal);
}

async function postStream<T>(
  path: string,
  body: object,
  onEvent: (event: T) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await reach(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok || !response.body) {
    throw new Error(await errorMessage(response));
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const flush = (chunk: string) => {
    const data = chunk
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("\n");
    if (!data) return;
    try {
      onEvent(JSON.parse(data) as T);
    } catch {
      /* malformed event: ignore keep-alive comments */
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, "\n");
    let index = buffer.indexOf("\n\n");
    while (index >= 0) {
      flush(buffer.slice(0, index));
      buffer = buffer.slice(index + 2);
      index = buffer.indexOf("\n\n");
    }
  }
  if (buffer.trim()) flush(buffer);
}
