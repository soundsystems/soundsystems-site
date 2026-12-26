// Lock-screen / notification metadata for the playing track.
// Artist is the track's own name. Never the site or studio name.

export type MediaSessionTrack = {
  title: string
  artist?: string | null
}

export type MediaSessionMeta = {
  title: string
  artist: string
  album: string
}

const ALBUM = "sndsys.co"
const SEP = " - "

const trim = (v: string | null | undefined) => (typeof v === "string" ? v.trim() : "")

/** Title + artist for `navigator.mediaSession.metadata`. */
export const mediaSessionMeta = (t: MediaSessionTrack): MediaSessionMeta => {
  const explicit = trim(t.artist)
  if (explicit) return { title: t.title, artist: explicit, album: ALBUM }

  const title = t.title
  const at = title.indexOf(SEP)
  if (at > 0) {
    const artist = title.slice(0, at).trim()
    const rest = title.slice(at + SEP.length).trim()
    if (artist && rest) return { title: rest, artist, album: ALBUM }
  }

  return { title, artist: "", album: ALBUM }
}
