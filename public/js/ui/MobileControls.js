// public/js/ui/MobileControls.js
// Aion Classic Web Port — Mobile Touch Engine & Virtual Gamepad System
// Provides authentic MMORPG multitouch controls: 360-degree analog joystick,
// touch camera rotation, gesture zoom, and tactical action buttons (Attack, Jump, Target, Interact).

export class MobileControls {
  constructor(scene, options = {}) {
    this.scene = scene;
    this.enabled = false;
    this.opacity = options.opacity || 0.85;
    this.scale = options.scale || 1.0;
    this.deadzone = 0.15; // 15% center deadzone

    // Active directional keys dispatched to game host
    this.activeMovementKeys = new Set();
    this.joystickPointerId = null;
    this.cameraPointerId = null;
    this.cameraLastX = 0;
    this.cameraLastY = 0;
    this.pinchInitialDist = 0;

    // DOM Elements
    this.container = document.getElementById('mobile-controls-layer');
    this.joystickBase = document.getElementById('mobile-joystick-base');
    this.joystickThumb = document.getElementById('mobile-joystick-thumb');
    this.cameraZone = document.getElementById('mobile-camera-zone');

    this.btnAttack = document.getElementById('btn-mobile-attack');
    this.btnJump = document.getElementById('btn-mobile-jump');
    this.btnTarget = document.getElementById('btn-mobile-target');
    this.btnInteract = document.getElementById('btn-mobile-interact');
    this.btnSkill1 = document.getElementById('btn-mobile-skill1');
    this.btnSkill2 = document.getElementById('btn-mobile-skill2');
    this.btnSkill3 = document.getElementById('btn-mobile-skill3');

    this._detectMobileAndInit();
  }

  _detectMobileAndInit() {
    const isMobileDevice = /Android|iPhone|iPad|iPod|webOS|Windows Phone/i.test(navigator.userAgent) ||
      ('ontouchstart' in window) ||
      (navigator.maxTouchPoints && navigator.maxTouchPoints > 1);

    // Read stored preference
    try {
      const saved = JSON.parse(localStorage.getItem('aion_user_settings') || '{}');
      if (typeof saved.mobileControls === 'boolean') {
        this.enabled = saved.mobileControls;
      } else {
        this.enabled = isMobileDevice;
      }
      if (typeof saved.mobileOpacity === 'number') {
        this.opacity = saved.mobileOpacity;
      }
    } catch {
      this.enabled = isMobileDevice;
    }

    this._setupListeners();
    this.applySettings();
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
    }
  }

  setOpacity(val) {
    this.opacity = Math.max(0.2, Math.min(1.0, val));
    this.applySettings();
  }

  _setupListeners() {
    if (!this.container) return;

    // 1. Virtual Analog Joystick (Left Side)
    if (this.joystickBase && this.joystickThumb) {
      const onJoystickStart = (e) => {
        if (this.joystickPointerId !== null) return;
        this.joystickPointerId = e.pointerId;
        this.joystickThumb.setPointerCapture(e.pointerId);
        e.stopPropagation();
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

    // 2. Camera Rotation & Pinch Zoom (Right Touch Zone)
    if (this.cameraZone) {
      this.activeCameraPointers = new Map();

      this.cameraZone.addEventListener('pointerdown', (e) => {
        this.activeCameraPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        e.stopPropagation();

        if (this.activeCameraPointers.size === 1) {
          this.cameraPointerId = e.pointerId;
          this.cameraLastX = e.clientX;
          this.cameraLastY = e.clientY;

          if (this.scene && this.scene.engineMode === 'LIVE_GAME') {
            const rect = this.scene.canvas.getBoundingClientRect();
            const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
            this.scene._dispatchInputToHost({
              type: 'mousedown',
              button: 2,
              buttons: 2,
              normX,
              normY,
              timestamp: Date.now()
            });
          }
        } else if (this.activeCameraPointers.size === 2) {
          const pts = Array.from(this.activeCameraPointers.values());
          this.pinchInitialDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        }
      });

      window.addEventListener('pointermove', (e) => {
        if (!this.activeCameraPointers.has(e.pointerId)) return;
        e.stopPropagation();

        const oldPt = this.activeCameraPointers.get(e.pointerId);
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

        // Single-finger camera orbit
        if (e.pointerId !== this.cameraPointerId) return;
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
            this.scene._dispatchInputToHost({
              type: 'mousemove',
              buttons: 2,
              normX,
              normY,
              deltaX: dx,
              deltaY: dy,
              timestamp: Date.now()
            });
          }
        }
      });

      const onCameraEnd = (e) => {
        if (!this.activeCameraPointers.has(e.pointerId)) return;
        e.stopPropagation();
        this.activeCameraPointers.delete(e.pointerId);

        if (e.pointerId === this.cameraPointerId) {
          this.cameraPointerId = null;
        }

        if (this.activeCameraPointers.size === 0) {
          if (this.scene && this.scene.engineMode === 'LIVE_GAME') {
            const rect = this.scene.canvas.getBoundingClientRect();
            const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
            this.scene._dispatchInputToHost({
              type: 'mouseup',
              button: 2,
              buttons: 0,
              normX,
              normY,
              timestamp: Date.now()
            });
          }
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

    // 3. Tactical Action Buttons
    this._bindActionButton(this.btnAttack, 'KeyC', 0); // Attack key / standard interact
    this._bindActionButton(this.btnJump, 'Space', null);
    this._bindActionButton(this.btnTarget, 'Tab', null);
    this._bindActionButton(this.btnInteract, 'KeyF', null);
    this._bindActionButton(this.btnSkill1, 'Digit1', null);
    this._bindActionButton(this.btnSkill2, 'Digit2', null);
    this._bindActionButton(this.btnSkill3, 'Digit3', null);
  }

  _bindActionButton(btnEl, code, mouseButton) {
    if (!btnEl) return;

    btnEl.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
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

  _updateJoystick(e) {
    const rect = this.joystickBase.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const maxRadius = rect.width / 2 - 12;

    const dx = e.clientX - centerX;
    const dy = e.clientY - centerY;
    const distance = Math.hypot(dx, dy);

    // Clamp thumb visually within boundary
    const clampedDist = Math.min(distance, maxRadius);
    const angle = Math.atan2(dy, dx);
    const thumbX = Math.cos(angle) * clampedDist;
    const thumbY = Math.sin(angle) * clampedDist;

    this.joystickThumb.style.transform = `translate(${thumbX}px, ${thumbY}px)`;

    // Calculate intensity 0.0 -> 1.0
    const intensity = clampedDist / maxRadius;
    if (intensity < this.deadzone) {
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
