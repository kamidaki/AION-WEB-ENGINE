// frontend/js/ui/mobile/VirtualJoystickController.js
// 360-degree virtual analog joystick, camera swipe gestures, and tactical/drag-up skill touch bindings.

export const virtualJoystickMethods = {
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
            }
          }
          return;
        }

        // Single-finger camera orbit (initiates right-click drag once movement threshold is exceeded)
        if (e.pointerId !== this.cameraPointerId) return;
        const totalDist = Math.hypot(e.clientX - this.cameraStartX, e.clientY - this.cameraStartY);
        if (!this.cameraDragStarted && totalDist >= 14) {
          this.cameraDragStarted = true;
        }

        if (!this.cameraDragStarted) return;

        const dx = e.clientX - this.cameraLastX;
        const dy = e.clientY - this.cameraLastY;
        this.cameraLastX = e.clientX;
        this.cameraLastY = e.clientY;

        if (this.scene) {
          this.scene.azimuth = (this.scene.azimuth - dx * 0.45) % 360.0;
          this.scene.elevation = Math.max(-10.0, Math.min(85.0, this.scene.elevation + dy * 0.35));
          this.scene._pendingOrbitDeltaAzimuth = (this.scene._pendingOrbitDeltaAzimuth || 0) - dx * 0.45;
          this.scene._pendingOrbitDeltaElevation = (this.scene._pendingOrbitDeltaElevation || 0) + dy * 0.35;
          this.scene._dispatchCoalescedOrbit?.(e);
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
          if (this.scene && !this.cameraDragStarted && !gestureHandled) {
            this.scene.handleWorldClick?.(e.clientX, e.clientY, e);
          }
          if (this.scene) {
            this.scene._pendingOrbitDeltaAzimuth = 0;
            this.scene._pendingOrbitDeltaElevation = 0;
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
  },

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
  },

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
  },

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
  },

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
  },

  _resetJoystick() {
    if (this.joystickThumb) {
      this.joystickThumb.style.transform = 'translate(0px, 0px)';
    }
    this._releaseAllMovementKeys();
  },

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
};
