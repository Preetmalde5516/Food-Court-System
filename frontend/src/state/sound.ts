// Soft filtered air and irregular grill crackles, generated locally, no autoplay.
let context: AudioContext | undefined
export function toggleAudio(on: boolean) {
  if (!on) {
    void context?.suspend()
    return
  }
  if (!context) {
    const ctx = (context = new AudioContext())
    const noise = ctx.createBuffer(1, 12 * ctx.sampleRate, ctx.sampleRate)
    const data = noise.getChannelData(0)
    let crackle = 0
    for (let i = 0; i < data.length; i++) {
      if (Math.random() < 0.00032) crackle = Math.random() * 0.12
      data[i] =
        (Math.random() * 2 - 1) *
        (0.045 +
          0.012 * Math.sin(((i * 2 * Math.PI) / noise.length) * 3) +
          crackle)
      crackle *= 0.999
    }
    const source = ctx.createBufferSource(),
      low = ctx.createBiquadFilter()
    low.frequency.value = 1200
    source.buffer = noise
    source.loop = true
    source.connect(low).connect(ctx.destination)
    source.start()
  }
  void context.resume()
}
