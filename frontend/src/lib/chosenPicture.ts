const key = (projectId: string) => `p2w-picture-${projectId}`;

/** Whether someone picked a photo as this world's picture. Then the app doesn't replace it with its own. */
export function hasChosenPicture(projectId: string): boolean {
  try { return localStorage.getItem(key(projectId)) !== null; } catch { return false; }
}

export function setChosenPicture(projectId: string, chosen: boolean) {
  try {
    if (chosen) localStorage.setItem(key(projectId), "photo");
    else localStorage.removeItem(key(projectId));
  } catch { /* The next automatic picture then replaces the photo. */ }
}
