// Start the engine load and the track fetch together so network download and
// audio-engine init overlap instead of serializing.

export const overlapEngineAndTrackFetch = async <E>(
  loadEngine: () => Promise<E>,
  url: string,
  fetchTrack: (url: string) => Promise<Response> = fetch
): Promise<{ engine: E; response: Response }> => {
  const engineP = loadEngine()
  const trackP = fetchTrack(url)
  const [engine, response] = await Promise.all([engineP, trackP])
  return { engine, response }
}
