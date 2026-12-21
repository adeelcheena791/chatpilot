/** Hands the sound of the microphone to the page, piece by piece. Runs beside the page, so a busy screen never loses a tone. */
registerProcessor("ear", class extends AudioWorkletProcessor {
  piece = new Float32Array(2048);
  size = 0;
  process([input]) {
    const sound = input[0];
    if (sound) for (const value of sound) {
      this.piece[this.size++] = value;
      if (this.size === this.piece.length) { this.port.postMessage(this.piece); this.size = 0; }
    }
    return true;
  }
});
