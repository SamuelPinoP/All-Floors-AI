/**
 * Pictures of things that this PC has drawn before, so that Add has them at once the next time the studio opens.
 * Another version of the app may draw things differently, so it starts anew.
 */
const NAME = "all-floors-pictures", STORE = "pictures";
/** The name of the file this code is in holds a fingerprint of it, so it is another one for every version. */
const VERSION = import.meta.url.split("/").pop() ?? "";

const asked = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error ?? new Error("The pictures can't be read."));
});

let opened: Promise<IDBDatabase | null> | null = null;
/** Null where nothing can be kept, such as in a private window. Everything works without it. */
function open(): Promise<IDBDatabase | null> {
  return opened ??= (async () => {
    try {
      const request = indexedDB.open(NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      return await asked(request);
    } catch { return null; }
  })();
}

/** Every picture that was kept by this version. Those of others are thrown away. */
export async function keptPictures(version = VERSION): Promise<[string, string][]> {
  try {
    const store = (await open())?.transaction(STORE, "readwrite").objectStore(STORE);
    if (!store) return [];
    const [keys, pictures] = await Promise.all([asked(store.getAllKeys()), asked(store.getAll() as IDBRequest<string[]>)]), start = `${version} `;
    for (const key of keys) if (!String(key).startsWith(start)) store.delete(key);
    return keys.flatMap((key, i): [string, string][] => String(key).startsWith(start) ? [[String(key).slice(start.length), pictures[i]]] : []);
  } catch { return []; }
}

export async function keepPicture(name: string, picture: string, version = VERSION): Promise<void> {
  try { (await open())?.transaction(STORE, "readwrite").objectStore(STORE).put(picture, `${version} ${name}`); } catch { /* It is drawn again next time. */ }
}
