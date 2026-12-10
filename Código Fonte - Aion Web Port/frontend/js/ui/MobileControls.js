// frontend/js/ui/MobileControls.js
// Responsive Mobile Touch Controls Facade — delegates voice commands & joystick/gesture bindings to ui/mobile/*.

import { mobileVoiceMethods } from './mobile/MobileVoiceController.js';
import { virtualJoystickMethods } from './mobile/VirtualJoystickController.js';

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
    if (this._audioUnlocked) return;
    const unlock = () => {
      if (this._audioUnlocked) return;
      this._audioUnlocked = true;
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('touchstart', unlock);
      try {
        const NativeAudio = window.AudioContext || window.webkitAudioContext;
        if (NativeAudio) {
          const probe = new NativeAudio();
          const buf = probe.createBuffer(1, 1, 22050);
          const src = probe.createBufferSource();
          src.buffer = buf;
          src.connect(probe.destination);
          src.start(0);
          probe.resume()
            .then(() => probe.close())
            .catch(() => {
              probe.close().catch(() => {});
              this._audioUnlocked = false;
              this._unlockAudioOnFirstGesture();
            });
        }
      } catch {}
      this._triggerAudioResume();
    };

    window.addEventListener('pointerdown', unlock, { passive: true, once: true });
    window.addEventListener('touchstart', unlock, { passive: true, once: true });
  }

  applySettings() {
    if (!this.container) return;
    const suppressedByAionMobile = Boolean(
      (typeof window !== 'undefined' && window.aionApp?.platformInfo?.isMobile) ||
      (typeof document !== 'undefined' && (
        document.body?.classList?.contains?.('aion-mobile-hud-active') ||
        document.body?.classList?.contains?.('aion-mobile-runtime')
      ))
    );
    this.container.style.display = (this.enabled && !suppressedByAionMobile) ? 'block' : 'none';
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

}

Object.assign(MobileControls.prototype, mobileVoiceMethods, virtualJoystickMethods);
