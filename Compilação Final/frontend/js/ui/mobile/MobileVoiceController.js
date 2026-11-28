// frontend/js/ui/mobile/MobileVoiceController.js
// SpeechRecognition voice command controller and Sheikah voice toast feedback for mobile touch devices.

export const mobileVoiceMethods = {
  _showVoiceToast(text) {
    if (!this.voiceToast || !this.voiceToastText) return;
    this.voiceToastText.textContent = text;
    this.voiceToast.style.display = 'flex';

    if (this.voiceToastTimer) {
      clearTimeout(this.voiceToastTimer);
    }
    this.voiceToastTimer = setTimeout(() => {
      if (this.voiceToast) {
        this.voiceToast.style.display = 'none';
      }
    }, 2400);
  },


  _setupVoiceRecognition() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      if (this.btnVoice) {
        this.btnVoice.addEventListener('click', () => {
          this._showVoiceToast('Reconhecimento de voz não suportado neste navegador');
        });
      }
      return;
    }

    try {
      this.speechRecognition = new SpeechRec();
      this.speechRecognition.lang = 'pt-BR';
      this.speechRecognition.continuous = true;
      this.speechRecognition.interimResults = false;
      this.speechRecognition.maxAlternatives = 3;

      this.speechRecognition.onstart = () => {
        this.isListening = true;
        if (this.btnVoice) this.btnVoice.classList.add('listening');
        this._showVoiceToast('Comandos de voz: Escutando...');
      };

      this.speechRecognition.onresult = (event) => {
        const lastResult = event.results[event.results.length - 1];
        if (!lastResult || !lastResult[0]) return;
        const transcript = lastResult[0].transcript.trim().toLowerCase();
        this._processVoiceCommand(transcript);
      };

      this.speechRecognition.onerror = (e) => {
        if (e.error !== 'no-speech') {
          console.warn('[MobileControls] Speech recognition notice:', e.error);
        }
      };

      this.speechRecognition.onend = () => {
        this.isListening = false;
        if (this.btnVoice) this.btnVoice.classList.remove('listening');
      };
    } catch (err) {
      console.warn('[MobileControls] Voice recognition initialization notice:', err);
    }

    if (this.btnVoice) {
      this.btnVoice.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleVoiceRecognition();
      });
    }
  },

  toggleVoiceRecognition() {
    if (!this.speechRecognition) {
      this._showVoiceToast('Reconhecimento de voz indisponível');
      return;
    }

    if (this.isListening) {
      this.stopVoiceRecognition();
    } else {
      this.startVoiceRecognition();
    }
  },

  startVoiceRecognition() {
    if (!this.speechRecognition || this.isListening) return;
    try {
      this.speechRecognition.start();
    } catch {}
  },

  stopVoiceRecognition() {
    if (!this.speechRecognition || !this.isListening) return;
    try {
      this.speechRecognition.stop();
    } catch {}
    this.isListening = false;
    if (this.btnVoice) this.btnVoice.classList.remove('listening');
  },

  _processVoiceCommand(transcript) {
    if (!transcript) return;

    // 5 Mobile Voice Commands recognized by system:
    // 1. Attack target: "pode atacar", "ataca", "ataque", "bate nele", "pode bater", "usa magia nele", "atacar", "bater"
    const attackRegex = /\b(pode\s+atacar|ataca|ataque|bate\s+nele|pode\s+bater|usa\s+magia\s+nele|atacar|bater)\b/i;
    // 2. Select target: "seleciona o alvo", "pega target", "troca alvo", "troca target", "mira nele", "pega target do mob na sua frente", "selecionar alvo", "alvo", "target"
    const targetRegex = /\b(seleciona\s+o\s+alvo|pega\s+target|troca\s+alvo|troca\s+target|mira\s+nele|pega\s+target\s+do\s+mob\s+na\s+sua\s+frente|selecionar\s+alvo|proximo\s+alvo|alvo|target)\b/i;
    // 3. Jump: "pula", "pular", "salta", "saltar", "pulo"
    const jumpRegex = /\b(pula|pular|salta|saltar|pulo)\b/i;
    // 4. Sit / Stand: "senta", "sentar", "descansa", "descansar", "levanta", "levantar", "fica em pe", "em pe"
    const sitStandRegex = /\b(senta|sentar|descansa|descansar|levanta|levantar|fica\s+em\s+pe|em\s+pe)\b/i;
    // 5. Skill / Magic: "habilidade", "solta poder", "magia", "skill", "usa skill", "poder", "lanca magia"
    const skillRegex = /\b(habilidade|solta\s+poder|magia|skill|usa\s+skill|poder|lanca\s+magia)\b/i;

    let matchedAction = null;
    let feedbackLabel = '';
    let dispatchKey = null;

    if (attackRegex.test(transcript)) {
      matchedAction = 'attack';
      feedbackLabel = 'Comando: ATACAR ALVO';
      dispatchKey = 'KeyC';
    } else if (targetRegex.test(transcript)) {
      matchedAction = 'target';
      feedbackLabel = 'Comando: SELECIONAR ALVO';
      dispatchKey = 'Tab';
    } else if (jumpRegex.test(transcript)) {
      matchedAction = 'jump';
      feedbackLabel = 'Comando: PULAR';
      dispatchKey = 'Space';
    } else if (sitStandRegex.test(transcript)) {
      matchedAction = 'sit_stand';
      feedbackLabel = 'Comando: SENTAR / LEVANTAR';
      dispatchKey = 'KeyX';
    } else if (skillRegex.test(transcript)) {
      matchedAction = 'skill1';
      feedbackLabel = 'Comando: USAR HABILIDADE 1';
      dispatchKey = 'Digit1';
    }

    if (matchedAction) {
      this._showVoiceToast(feedbackLabel);

      // Forward to host engine and version.dll
      if (this.scene) {
        this.scene._dispatchInputToHost({
          type: 'voice_command',
          command: matchedAction,
          transcript,
          timestamp: Date.now()
        });

        if (dispatchKey) {
          this._triggerAction(dispatchKey, null, matchedAction === 'attack' ? 0 : null);
        }
      }
    } else {
      this._showVoiceToast(`Voz: "${transcript}" (Não reconhecido)`);
    }
  }

};
