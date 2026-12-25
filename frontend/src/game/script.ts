/** Loads a script that lies beside the page. A page opened from the disk may read files in no other way. */
export const loadScript = (name: string) => new Promise<void>((resolve, reject) => {
  const script = document.createElement("script");
  script.src = name;
  script.onload = () => resolve();
  script.onerror = () => reject(new Error(`${name} is missing`));
  document.head.append(script);
});
