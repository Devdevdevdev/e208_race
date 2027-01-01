/** Words per minute, compared with normal speech: a co-driver has little time. */
const RATE = 1.25;

/**
 * Reads the pace notes aloud with the voices of the computer. Only voices that work without the
 * network are used: others are too slow to answer, and send the text to a server.
 */
export class Voice {
  volume = 1;
  isSpeaking = false;
  #synthesis = window.speechSynthesis;
  /** Kept, because some browsers forget to say when a speech ends if nothing else holds it. */
  #speech = null;

  say(text) {
    const voice = this.#findVoice();
    if (!voice || this.volume === 0) return;
    // Better to say the next corner than to finish the last one.
    if (this.isSpeaking) this.#synthesis.cancel();
    const speech = new SpeechSynthesisUtterance(text);
    speech.voice = voice;
    speech.lang = voice.lang;
    speech.rate = RATE;
    speech.volume = Math.min(this.volume, 1);
    const onEnd = () => {
      if (this.#speech === speech) this.isSpeaking = false;
    };
    speech.addEventListener('end', onEnd);
    speech.addEventListener('error', onEnd);
    this.#speech = speech;
    this.isSpeaking = true;
    this.#synthesis.speak(speech);
  }

  stop() {
    if (this.isSpeaking) this.#synthesis.cancel();
    this.isSpeaking = false;
  }

  #findVoice() {
    const voices = this.#synthesis?.getVoices() ?? [];
    const english = voices.filter(({ lang, localService }) => localService && /^en\b/i.test(lang));
    return (
      english.find((voice) => voice.default) ??
      english.find(({ lang }) => /GB/i.test(lang)) ??
      english[0]
    );
  }
}
