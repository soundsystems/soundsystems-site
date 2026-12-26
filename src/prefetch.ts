// Low-priority HTTP cache warm. Same mechanism as the next-track prefetch.

type SaveDataNav = Navigator & { connection?: { saveData?: boolean } }

export const saveDataPreferred = (nav: SaveDataNav | undefined = typeof navigator === "undefined" ? undefined : navigator) =>
  !!nav?.connection?.saveData

/** Warm the HTTP cache for `url`. Skips when the user asked to save data. */
export const prefetchUrl = (url: string, nav?: SaveDataNav) => {
  if (!url || saveDataPreferred(nav)) return
  void fetch(url, { priority: "low" } as RequestInit)
    .then((r) => r.blob())
    .catch(() => {})
}
