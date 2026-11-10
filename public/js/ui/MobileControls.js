// public/js/ui/MobileControls.js
// Aion Classic Web Port — Mobile Touch Engine & Zelda BOTW Virtual Gamepad System
// Provides authentic MMORPG multitouch controls: compact 360-degree analog joystick,
// touch camera rotation, gesture zoom, Zelda BOTW action buttons (Attack, Jump, Target, Sit/Stand),
// 10-skill expandable quickbars with hold-and-drag-up gesture, touchscreen gestures, and Web Speech API voice commands.

export class MobileControls {
  constructor(scene, options = {}) {
    this.scene = scene;
    this.enabled = false;
    this.opacity = typeof options.opacity === 'number' ? options.opacity : 0.85;
    this.scale = options.scale || 1.0;
    this.deadzone = 0.10; // Refined 10% center deadzone

    // Active directional keys dispatched to game host
    this.activeMovementKeys = new Set();
    this.joystickPointerId = null;
    this.cameraPointerId = null;
    this.cameraStartX = 0;
    this.cameraStartY = 0;
    this.cameraStartTime = 0;
    this.cameraLastX = 0;
    this.cameraLastY = 0;
    this.cameraDragStarted = false;
    this.pinchInitialDist = 0;
    this.activeCameraPointers = new Map();

    // Touch gesture tracking (Double-tap jump, SW-NE attack swipe, Center vertical sit/stand swipe)
    this.lastTapTime = 0;
    this.lastTapX = 0;
    this.lastTapY = 0;

    // DOM Elements
    this.container = document.getElementById('mobile-controls-layer');
    this.joystickBase = document.getElementById('mobile-joystick-base');
    this.joystickThumb = document.getElementById('mobile-joystick-thumb');
    this.cameraZone = document.getElementById('mobile-camera-zone');

    this.btnAttack = document.getElementById('btn-mobile-attack');
    this.btnJump = document.getElementById('btn-mobile-jump');
    this.btnTarget = document.getElementById('btn-mobile-target');
    this.btnSit = document.getElementById('btn-mobile-sit');
    this.btnVoice = document.getElementById('btn-mobile-voice');
    this.btnInteract = document.getElementById('btn-mobile-interact');

    this.skillsTier2 = document.getElementById('mobile-skills-tier2');
    this.btnSkill1 = document.getElementById('btn-mobile-skill1');
    this.btnSkill2 = document.getElementById('btn-mobile-skill2');
    this.btnSkill3 = document.getElementById('btn-mobile-skill3');
    this.btnSkill4 = document.getElementById('btn-mobile-skill4');
    this.btnSkill5 = document.getElementById('btn-mobile-skill5');
    this.btnSkill6 = document.getElementById('btn-mobile-skill6');
    this.btnSkill7 = document.getElementById('btn-mobile-skill7');
    this.btnSkill8 = document.getElementById('btn-mobile-skill8');
    this.btnSkill9 = document.getElementById('btn-mobile-skill9');
    this.btnSkill10 = document.getElementById('btn-mobile-skill10');

    this.voiceToast = document.getElementById('voice-command-toast');
    this.voiceToastText = document.getElementById('voice-toast-text');
    this.voiceToastTimer = null;

    // Voice recognition instance
    this.speechRecognition = null;
    this.isListening = false;

    this._detectMobileAndInit();
  }

  static hasTouchscreenCapability() {
    const touchPoints = (typeof navigator !== 'undefined' && typeof navigator.maxTouchPoints === 'number')
      ? navigator.maxTouchPoints
      : 0;
    const coarseAny = (typeof window !== 'undefined' && typeof window.matchMedia === 'function')
      ? (window.matchMedia('(any-pointer: coarse)').matches || window.matchMedia('(pointer: coarse)').matches)
      : false;
    const mobileUA = typeof navigator !== 'undefined' &&
      /Android|iPhone|iPad|iPod|webOS|Windows Phone|Mobile|Tablet/i.test(navigator.userAgent || '');
    return Boolean((touchPoints > 0 && coarseAny) || mobileUA);
  }

  static isPrimaryTouchDevice() {
    const primaryCoarse = (typeof window !== 'undefined' && typeof window.matchMedia === 'function')
      ? window.matchMedia('(pointer: coarse)').matches
      : false;
    const primaryFine = (typeof window !== 'undefined' && typeof window.matchMedia === 'function')
      ? window.matchMedia('(pointer: fine)').matches
      : false;
    const mobileUA = typeof navigator !== 'undefined' &&
      /Android|iPhone|iPad|iPod|webOS|Windows Phone|Mobile|Tablet/i.test(navigator.userAgent || '');
    const touchDimensions = (typeof window !== 'undefined' && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0)
      ? (Math.min(window.innerWidth || 1280, window.innerHeight || 720) <= 600)
      : false;
    return Boolean(mobileUA || touchDimensions || (primaryCoarse && !primaryFine));
  }

  _detectMobileAndInit() {
    const hasTouch = MobileControls.hasTouchscreenCapability();
    const isPrimaryTouch = MobileControls.isPrimaryTouchDevice();

    if (!hasTouch) {
      this.enabled = false;
    } else {
      try {
        const saved = JSON.parse(localStorage.getItem('aion_user_settings') || '{}');
        if (typeof saved.mobileControls === 'boolean' && saved.touchPreferenceExplicit === true) {
          this.enabled = saved.mobileControls;
        } else {
          this.enabled = isPrimaryTouch;
        }
        if (typeof saved.mobileOpacity === 'number') {
          this.opacity = saved.mobileOpacity;
        }
      } catch {
        this.enabled = isPrimaryTouch;
      }
    }

    this._unlockAudioOnFirstGesture();
    this._setupListeners();
    this._setupVoiceRecognition();
    this.applySettings();
  }

  _triggerAudioResume() {
    try {
      if (typeof window !== 'undefined') {
        if (window.aionApp && typeof window.aionApp.resumeAudio === 'function') {
          window.aionApp.resumeAudio();
        } else if (window.app && typeof window.app.resumeAudio === 'function') {
          window.app.resumeAudio();
        } else if (window.app && window.app.audioContexts) {
          window.app.audioContexts.forEach(ctx => {
            if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
          });
        }
      }
    } catch {}
  }

  _unlockAudioOnFirstGesture() {
    const unlock = () => {
      try {
        const NativeAudio = window.AudioContext || window.webkitAudioContext;
        if (NativeAudio) {
          const probe = new NativeAudio();
          const buf = probe.createBuffer(1, 1, 22050);
          const src = probe.createBufferSource();
          src.buffer = buf;
          src.connect(probe.destination);
          src.start(0);
          probe.resume().catch(() => {});
        }
      } catch {}

      this._triggerAudioResume();
    };

    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('touchstart', unlock, { passive: true });
  }

  applySettings() {
    if (!this.container) return;
    this.container.style.display = this.enabled ? 'block' : 'none';
    this.container.style.opacity = `${this.opacity}`;
  }

  setEnabled(val) {
    this.enabled = !!val;
    this.applySettings();
    if (!this.enabled) {
      this._releaseAllMovementKeys();
      this._toggleSkillTier2(false);
      this.stopVoiceRecognition();
    }
  }

  setOpacity(val) {
    this.opacity = Math.max(0.2, Math.min(1.0, val));
    this.applySettings();
  }

  _toggleSkillTier2(show) {
    if (!this.skillsTier2) return;
    this.skillsTier2.style.display = show ? 'flex' : 'none';
  }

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
  }

  _triggerAction(code, label = null, mouseButton = null) {
    this.scene?.canvas?.focus?.();

    if (label) {
      this._showVoiceToast(label);
    }

    if (mouseButton !== null && mouseButton !== undefined && this.scene) {
      this.scene._dispatchInputToHost({
        type: 'mousedown',
        button: mouseButton,
        buttons: mouseButton === 0 ? 1 : 2,
        timestamp: Date.now()
      });
      setTimeout(() => {
        this.scene?._dispatchInputToHost({
          type: 'mouseup',
          button: mouseButton,
          buttons: 0,
          timestamp: Date.now()
        });
      }, 40);
    }

    if (code && this.scene) {
      this.scene._dispatchInputToHost({
        type: 'keydown',
        code,
        key: code === 'Space' ? ' ' : code.replace('Key', '').replace('Digit', ''),
        timestamp: Date.now()
      });
      setTimeout(() => {
        this.scene?._dispatchInputToHost({
          type: 'keyup',
          code,
          key: code === 'Space' ? ' ' : code.replace('Key', '').replace('Digit', ''),
          timestamp: Date.now()
        });
      }, 50);
    }
  }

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
  }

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
  }

  startVoiceRecognition() {
    if (!this.speechRecognition || this.isListening) return;
    try {
      this.speechRecognition.start();
    } catch {}
  }

  stopVoiceRecognition() {
    if (!this.speechRecognition || !this.isListening) return;
    try {
      this.speechRecognition.stop();
    } catch {}
    this.isListening = false;
    if (this.btnVoice) this.btnVoice.classList.remove('listening');
  }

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

  _setupListeners() {
    if (!this.container) return;

    // 1. Virtual Analog Joystick (Compact 100px base with refined sensitivity)
    if (this.joystickBase && this.joystickThumb) {
      const onJoystickStart = (e) => {
        if (!this.enabled || this.joystickPointerId !== null) return;
        this.joystickPointerId = e.pointerId;
        this._triggerAudioResume();
        try { this.joystickThumb.setPointerCapture(e.pointerId); } catch {}
        e.stopPropagation();
        this.scene?.canvas?.focus?.();
        this._updateJoystick(e);
      };

      const onJoystickMove = (e) => {
        if (e.pointerId !== this.joystickPointerId) return;
        e.stopPropagation();
        this._updateJoystick(e);
      };

      const onJoystickEnd = (e) => {
        if (e.pointerId !== this.joystickPointerId) return;
        e.stopPropagation();
        this.joystickPointerId = null;
        try { this.joystickThumb.releasePointerCapture(e.pointerId); } catch {}
        this._resetJoystick();
      };

      this.joystickBase.addEventListener('pointerdown', onJoystickStart);
      this.joystickThumb.addEventListener('pointerdown', onJoystickStart);
      window.addEventListener('pointermove', onJoystickMove);
      window.addEventListener('pointerup', onJoystickEnd);
      window.addEventListener('pointercancel', onJoystickEnd);
    }

    // 2. Camera Rotation, Multitouch Pinch Zoom & Viewport Touch Gestures
    if (this.cameraZone) {
      this.cameraZone.addEventListener('pointerdown', (e) => {
        if (!this.enabled) return;
        this._triggerAudioResume();
        this.scene?.canvas?.focus?.();
        this.activeCameraPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        e.stopPropagation();

        // Close secondary skill tier when tapping on camera zone
        this._toggleSkillTier2(false);

        if (this.activeCameraPointers.size === 1) {
          this.cameraPointerId = e.pointerId;
          this.cameraStartX = e.clientX;
          this.cameraStartY = e.clientY;
          this.cameraStartTime = performance.now();
          this.cameraLastX = e.clientX;
          this.cameraLastY = e.clientY;
          this.cameraDragStarted = false;
        } else if (this.activeCameraPointers.size === 2) {
          const pts = Array.from(this.activeCameraPointers.values());
          this.pinchInitialDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        }
      });

      window.addEventListener('pointermove', (e) => {
        if (!this.enabled || !this.activeCameraPointers.has(e.pointerId)) return;
        e.stopPropagation();

        this.activeCameraPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (this.activeCameraPointers.size >= 2) {
          // Multitouch Pinch-Zoom handling
          const pts = Array.from(this.activeCameraPointers.values());
          const currentDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          const deltaDist = currentDist - this.pinchInitialDist;

          if (Math.abs(deltaDist) > 3) {
            this.pinchInitialDist = currentDist;
            if (this.scene) {
              this.scene.distance = Math.max(2.0, Math.min(35.0, (this.scene.distance || 8.0) - deltaDist * 0.04));
              if (this.scene.engineMode === 'LIVE_GAME') {
                this.scene._dispatchInputToHost({
                  type: 'wheel',
                  deltaY: -deltaDist * 2.5,
                  timestamp: Date.now()
                });
              }
            }
          }
          return;
        }

        // Single-finger camera orbit (initiates right-click drag once movement threshold is exceeded)
        if (e.pointerId !== this.cameraPointerId) return;
        const totalDist = Math.hypot(e.clientX - this.cameraStartX, e.clientY - this.cameraStartY);
        if (!this.cameraDragStarted && totalDist >= 14) {
          this.cameraDragStarted = true;
          if (this.scene && this.scene.engineMode === 'LIVE_GAME') {
            const rect = this.scene.canvas.getBoundingClientRect();
            const normX = Math.max(0, Math.min(1, (this.cameraStartX - rect.left) / rect.width));
            const normY = Math.max(0, Math.min(1, (this.cameraStartY - rect.top) / rect.height));
            this.scene._dispatchInputToHost({
              type: 'mousedown',
              button: 2,
              buttons: 2,
              normX,
              normY,
              timestamp: Date.now()
            });
          }
        }

        if (!this.cameraDragStarted) return;

        const dx = e.clientX - this.cameraLastX;
        const dy = e.clientY - this.cameraLastY;
        this.cameraLastX = e.clientX;
        this.cameraLastY = e.clientY;

        if (this.scene) {
          this.scene.azimuth = (this.scene.azimuth - dx * 0.45) % 360.0;
          this.scene.elevation = Math.max(-10.0, Math.min(85.0, this.scene.elevation + dy * 0.35));

          if (this.scene.engineMode === 'LIVE_GAME') {
            const rect = this.scene.canvas.getBoundingClientRect();
            const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
            this.scene._dispatchCoalescedMouseMove({
              type: 'mousemove',
              buttons: 2,
              normX,
              normY,
              deltaX: dx,
              deltaY: dy,
              timestamp: Date.now()
            }, e);
          } else {
            this.scene._pendingOrbitDeltaAzimuth = (this.scene._pendingOrbitDeltaAzimuth || 0) - dx * 0.45;
            this.scene._pendingOrbitDeltaElevation = (this.scene._pendingOrbitDeltaElevation || 0) + dy * 0.35;
            this.scene._dispatchCoalescedOrbit?.(e);
          }
        }
      });

      const onCameraEnd = (e) => {
        if (!this.activeCameraPointers.has(e.pointerId)) return;
        e.stopPropagation();
        this.activeCameraPointers.delete(e.pointerId);

        if (e.pointerId === this.cameraPointerId) {
          const duration = performance.now() - this.cameraStartTime;
          const totalDx = e.clientX - this.cameraStartX;
          const totalDy = e.clientY - this.cameraStartY;
          const totalDist = Math.hypot(totalDx, totalDy);

          // Evaluate Touchscreen Gestures when not an extended camera orbit
          let gestureHandled = false;
          if (duration < 650 && totalDist > 50) {
            // 1. Diagonal swipe SW to NE (attack selected target)
            // SW to NE: dx is positive (> 50), dy is negative (< -45)
            if (totalDx > 50 && totalDy < -45) {
              this._triggerAction('KeyC', 'Gesto: ATACAR (SW -> NE)', 0);
              gestureHandled = true;
            }
            // 2. Vertical swipe down in central screen area (sit down)
            else {
              const screenW = window.innerWidth || 1280;
              const isCenter = this.cameraStartX >= screenW * 0.20 && this.cameraStartX <= screenW * 0.80;
              if (isCenter && Math.abs(totalDx) < 55 && totalDy > 60) {
                this._triggerAction('KeyX', 'Gesto: SENTAR (Deslizar para Baixo)');
                gestureHandled = true;
              }
              // 3. Vertical swipe up in central screen area (stand up)
              else if (isCenter && Math.abs(totalDx) < 55 && totalDy < -60) {
                this._triggerAction('KeyX', 'Gesto: LEVANTAR (Deslizar para Cima)');
                gestureHandled = true;
              }
            }
          }

          if (!gestureHandled && totalDist < 20 && duration < 320) {
            // Double-tap on screen -> Jump
            const now = performance.now();
            if (now - this.lastTapTime < 340 && Math.hypot(e.clientX - this.lastTapX, e.clientY - this.lastTapY) < 35) {
              this._triggerAction('Space', 'Gesto: PULAR (Duplo Toque)');
              this.lastTapTime = 0;
              gestureHandled = true;
            } else {
              this.lastTapTime = now;
              this.lastTapX = e.clientX;
              this.lastTapY = e.clientY;
            }
          }

          this.cameraPointerId = null;
        }

        if (this.activeCameraPointers.size === 0) {
          if (this.scene && this.scene.engineMode === 'LIVE_GAME') {
            const rect = this.scene.canvas.getBoundingClientRect();
            const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

            if (this.cameraDragStarted) {
              this.scene._dispatchInputToHost({
                type: 'mouseup',
                button: 2,
                buttons: 0,
                normX,
                normY,
                timestamp: Date.now()
              });
            } else if (!gestureHandled) {
              // Tap without drag -> forward genuine left-click interaction to the game UI/world
              this.scene._dispatchInputToHost({
                type: 'mousedown',
                button: 0,
                buttons: 1,
                normX,
                normY,
                timestamp: Date.now()
              });
              setTimeout(() => {
                this.scene?._dispatchInputToHost({
                  type: 'mouseup',
                  button: 0,
                  buttons: 0,
                  normX,
                  normY,
                  timestamp: Date.now()
                });
              }, 35);
            }
          } else if (this.scene && this.scene.engineMode === 'MODEL_A_SCENE') {
            if (this.scene._pendingOrbitDeltaAzimuth || this.scene._pendingOrbitDeltaElevation) {
              if (this.scene.ws && this.scene.ws.readyState === WebSocket.OPEN) {
                this.scene.ws.send(JSON.stringify({
                  type: 'INPUT_ORBIT',
                  sessionId: this.scene.sessionId,
                  deltaAzimuth: this.scene._pendingOrbitDeltaAzimuth,
                  deltaElevation: this.scene._pendingOrbitDeltaElevation
                }));
              }
              this.scene._pendingOrbitDeltaAzimuth = 0;
              this.scene._pendingOrbitDeltaElevation = 0;
            }
          }
          this.cameraDragStarted = false;
        } else if (this.activeCameraPointers.size === 1) {
          const remainingId = this.activeCameraPointers.keys().next().value;
          const pt = this.activeCameraPointers.get(remainingId);
          this.cameraPointerId = remainingId;
          this.cameraLastX = pt.x;
          this.cameraLastY = pt.y;
        }
      };

      window.addEventListener('pointerup', onCameraEnd);
      window.addEventListener('pointercancel', onCameraEnd);
    }

    // 3. Tactical Action Buttons (Zelda BOTW Style with Pure White PNG Icons)
    this._bindActionButton(this.btnAttack, 'KeyC', 0); // Attack key / primary trigger
    this._bindActionButton(this.btnJump, 'Space', null); // Jump
    this._bindActionButton(this.btnTarget, 'Tab', null); // Cycle target / target nearest
    this._bindActionButton(this.btnSit, 'KeyX', null); // Sit / Stand
    this._bindActionButton(this.btnInteract, 'KeyF', null); // Interact (backward compatibility)

    // 4. Primary Quickbar Skills 1 to 5 with Hold-and-Drag-Up Reveal
    this._bindDragUpSkillButton(this.btnSkill1, 'Digit1', 1);
    this._bindDragUpSkillButton(this.btnSkill2, 'Digit2', 2);
    this._bindDragUpSkillButton(this.btnSkill3, 'Digit3', 3);
    this._bindDragUpSkillButton(this.btnSkill4, 'Digit4', 4);
    this._bindDragUpSkillButton(this.btnSkill5, 'Digit5', 5);

    // 5. Upper Sequence Tier Skills 6 to 10
    this._bindSecondarySkillButton(this.btnSkill6, 'Digit6');
    this._bindSecondarySkillButton(this.btnSkill7, 'Digit7');
    this._bindSecondarySkillButton(this.btnSkill8, 'Digit8');
    this._bindSecondarySkillButton(this.btnSkill9, 'Digit9');
    this._bindSecondarySkillButton(this.btnSkill10, 'Digit0');
  }

  _bindActionButton(btnEl, code, mouseButton) {
    if (!btnEl) return;

    btnEl.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      this._triggerAudioResume();
      e.stopPropagation();
      this.scene?.canvas?.focus?.();
      btnEl.classList.add('active');
      if (this.scene) {
        if (mouseButton !== null && mouseButton !== undefined) {
          this.scene._dispatchInputToHost({
            type: 'mousedown',
            button: mouseButton,
            buttons: mouseButton === 0 ? 1 : 2,
            timestamp: Date.now()
          });
        }
        if (code) {
          this.scene._dispatchInputToHost({
            type: 'keydown',
            code,
            key: code === 'Space' ? ' ' : code.replace('Key', '').replace('Digit', ''),
            timestamp: Date.now()
          });
        }
      }
    });

    const onRelease = (e) => {
      e.stopPropagation();
      btnEl.classList.remove('active');
      if (this.scene) {
        if (mouseButton !== null && mouseButton !== undefined) {
          this.scene._dispatchInputToHost({
            type: 'mouseup',
            button: mouseButton,
            buttons: 0,
            timestamp: Date.now()
          });
        }
        if (code) {
          this.scene._dispatchInputToHost({
            type: 'keyup',
            code,
            key: code === 'Space' ? ' ' : code.replace('Key', '').replace('Digit', ''),
            timestamp: Date.now()
          });
        }
      }
    };

    btnEl.addEventListener('pointerup', onRelease);
    btnEl.addEventListener('pointercancel', onRelease);
  }

  _bindDragUpSkillButton(btnEl, code, skillIndex) {
    if (!btnEl) return;

    let startY = 0;
    let startX = 0;
    let activePointerId = null;
    let dragRevealed = false;

    btnEl.addEventListener('pointerdown', (e) => {
      if (!this.enabled || activePointerId !== null) return;
      this._triggerAudioResume();
      activePointerId = e.pointerId;
      startY = e.clientY;
      startX = e.clientX;
      dragRevealed = false;
      btnEl.classList.add('active');
      e.stopPropagation();
      try { btnEl.setPointerCapture(e.pointerId); } catch {}
    });

    btnEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== activePointerId) return;
      const dy = startY - e.clientY; // Positive when dragging upward
      if (dy > 22 && !dragRevealed) {
        dragRevealed = true;
        this._toggleSkillTier2(true);
      }
    });

    const onRelease = (e) => {
      if (e.pointerId !== activePointerId) return;
      activePointerId = null;
      btnEl.classList.remove('active');
      try { btnEl.releasePointerCapture(e.pointerId); } catch {}
      e.stopPropagation();

      if (!dragRevealed) {
        // Quick tap: execute skill and toggle off extra tier if already open
        const wasOpen = this.skillsTier2 && this.skillsTier2.style.display !== 'none';
        this._triggerAction(code, `Habilidade ${skillIndex}`);
        if (wasOpen) {
          this._toggleSkillTier2(false);
        }
      }
    };

    btnEl.addEventListener('pointerup', onRelease);
    btnEl.addEventListener('pointercancel', onRelease);
  }

  _bindSecondarySkillButton(btnEl, code) {
    if (!btnEl) return;

    btnEl.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      this._triggerAudioResume();
      e.stopPropagation();
      btnEl.classList.add('active');
      this.scene?.canvas?.focus?.();
      const num = code.replace('Digit', '') === '0' ? '10' : code.replace('Digit', '');
      this._triggerAction(code, `Habilidade ${num}`);
      // Hide tier 2 upon selection
      this._toggleSkillTier2(false);
    });

    btnEl.addEventListener('pointerup', (e) => {
      btnEl.classList.remove('active');
      e.stopPropagation();
    });
    btnEl.addEventListener('pointercancel', (e) => {
      btnEl.classList.remove('active');
      e.stopPropagation();
    });
  }

  _updateJoystick(e) {
    const rect = this.joystickBase.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    // Boundary radius scaled for 100px base
    const maxRadius = Math.max(10, rect.width / 2 - 12);

    const dx = e.clientX - centerX;
    const dy = e.clientY - centerY;
    const distance = Math.hypot(dx, dy);

    // Clamp thumb visually within boundary
    const clampedDist = Math.min(distance, maxRadius);
    const angle = Math.atan2(dy, dx);
    const thumbX = Math.cos(angle) * clampedDist;
    const thumbY = Math.sin(angle) * clampedDist;

    this.joystickThumb.style.transform = `translate(${thumbX}px, ${thumbY}px)`;

    // Calculate intensity 0.0 -> 1.0 with quadratic curve for refined sensitivity
    const linearIntensity = clampedDist / maxRadius;
    if (linearIntensity < this.deadzone) {
      this._releaseAllMovementKeys();
      return;
    }

    // Determine 8-directional inputs based on angle
    // -pi/2 is Up, 0 is Right, pi/2 is Down, pi / -pi is Left
    const desiredKeys = new Set();
    const cosVal = Math.cos(angle);
    const sinVal = Math.sin(angle);

    if (sinVal < -0.38) desiredKeys.add('KeyW'); // Up
    if (sinVal > 0.38) desiredKeys.add('KeyS');  // Down
    if (cosVal < -0.38) desiredKeys.add('KeyA'); // Left
    if (cosVal > 0.38) desiredKeys.add('KeyD');  // Right

    // Dispatch keyup for keys no longer active
    for (const key of this.activeMovementKeys) {
      if (!desiredKeys.has(key)) {
        this.activeMovementKeys.delete(key);
        this.scene?._dispatchInputToHost({
          type: 'keyup',
          code: key,
          timestamp: Date.now()
        });
      }
    }

    // Dispatch keydown for new active keys
    for (const key of desiredKeys) {
      if (!this.activeMovementKeys.has(key)) {
        this.activeMovementKeys.add(key);
        this.scene?._dispatchInputToHost({
          type: 'keydown',
          code: key,
          timestamp: Date.now()
        });
      }
    }
  }

  _resetJoystick() {
    if (this.joystickThumb) {
      this.joystickThumb.style.transform = 'translate(0px, 0px)';
    }
    this._releaseAllMovementKeys();
  }

  _releaseAllMovementKeys() {
    for (const key of this.activeMovementKeys) {
      this.scene?._dispatchInputToHost({
        type: 'keyup',
        code: key,
        timestamp: Date.now()
      });
    }
    this.activeMovementKeys.clear();
  }
}
