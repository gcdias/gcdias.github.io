    (() => {
      const display = document.getElementById("levelDisplay");
      const bubble = document.getElementById("bubble");
      const compassRose = document.getElementById("compassRose");
      const compassHeading = document.getElementById("compassHeading");
      const readingX = document.getElementById("readingX");
      const readingY = document.getElementById("readingY");
      const status = document.getElementById("levelStatus");
      const hint = document.getElementById("hint");
      const holdButton = document.getElementById("holdButton");
      const soundButton = document.getElementById("soundButton");
      const wakeLockButton = document.getElementById("wakeLockButton");
      const wakeStatus = document.getElementById("wakeStatus");
      const refreshButton = document.getElementById("refreshButton");
      const installButton = document.getElementById("installButton");
      const markers = {
        horizontal: document.querySelector(".spirit-horizontal .spirit-marker"),
        vertical: document.querySelector(".spirit-vertical .spirit-marker")
      };
      const state = {
        beta: 0,
        gamma: 0,
        baselineBeta: 0,
        baselineGamma: 0,
        calibrating: false,
        hasSensor: false,
        held: false,
        sound: false,
        pointerPreview: false,
        deferredInstall: null,
        audioContext: null,
        lastBeep: 0,
        wakeLockSupported: "wakeLock" in navigator,
        keepAwake: "wakeLock" in navigator,
        wakeLock: null,
        wakeLockRequesting: false
      };

      const rounded = value => Math.abs(value) < 0.005 ? 0 : value;
      const formatAngle = value => `${rounded(value).toFixed(2)}°`;

      function buildAngleRuler(scale, vertical = false) {
        const marks = document.createDocumentFragment();
        for (let angle = -45; angle <= 45; angle += 1) {
          const position = vertical ? (45 - angle) / 90 * 100 : (angle + 45) / 90 * 100;
          const tick = document.createElement("span");
          tick.className = `ruler-tick${angle % 5 === 0 ? " is-major" : ""}${angle === 0 ? " is-zero" : ""}`;
          tick.style.setProperty("--position", `${position}%`);
          marks.append(tick);

          if (angle !== 0 && angle % 15 === 0) {
            const label = document.createElement("span");
            label.className = `ruler-label${position === 0 ? " is-start" : position === 100 ? " is-end" : ""}`;
            label.style.setProperty("--position", `${position}%`);
            label.textContent = `${angle > 0 ? "+" : ""}${angle.toFixed(1)}°`;
            marks.append(label);
          }
        }
        scale.append(marks);
      }

      function updateWakeLockButton() {
        wakeLockButton.disabled = !state.wakeLockSupported;
        wakeLockButton.setAttribute("aria-pressed", String(state.keepAwake));
      }

      async function requestWakeLock() {
        if (!state.keepAwake || !state.wakeLockSupported || document.visibilityState !== "visible") return;
        if ((state.wakeLock && !state.wakeLock.released) || state.wakeLockRequesting) return;

        state.wakeLockRequesting = true;
        try {
          const lock = await navigator.wakeLock.request("screen");
          if (!state.keepAwake || document.visibilityState !== "visible") {
            await lock.release();
            return;
          }
          state.wakeLock = lock;
          wakeStatus.classList.remove("is-error");
          wakeStatus.textContent = "Screen stays awake while this page is visible.";
          lock.addEventListener("release", () => {
            if (state.wakeLock === lock) state.wakeLock = null;
            if (!state.keepAwake) {
              wakeStatus.textContent = "Screen wake lock is off.";
            } else if (document.visibilityState !== "visible") {
              wakeStatus.textContent = "Screen wake lock resumes when you return to the app.";
            } else {
              wakeStatus.textContent = "Screen wake lock was released. Tap Keep Awake to retry.";
              wakeStatus.classList.add("is-error");
            }
          }, { once: true });
        } catch (error) {
          console.error("Could not keep the screen awake:", error);
          updateWakeLockButton();
          wakeStatus.classList.add("is-error");
          wakeStatus.textContent = "Could not keep the screen awake. Toggle Keep Awake off and on to retry.";
        } finally {
          state.wakeLockRequesting = false;
        }
      }

      function render() {
        const x = rounded(state.gamma - state.baselineGamma);
        const y = rounded(state.beta - state.baselineBeta);
        const displayWidth = display.clientWidth;
        const displayHeight = display.clientHeight;
        const travelX = Math.max(0, Math.min(displayWidth * 0.2, 145));
        const travelY = Math.max(0, Math.min(displayHeight * 0.28, 125));
        const xOffset = Math.max(-travelX, Math.min(travelX, x / 45 * travelX));
        const yOffset = Math.max(-travelY, Math.min(travelY, y / 45 * travelY));
        display.style.setProperty("--bubble-x", `${xOffset}px`);
        display.style.setProperty("--bubble-y", `${-yOffset}px`);
        display.style.setProperty("--marker-x", `${Math.max(-travelX, Math.min(travelX, x / 45 * travelX))}px`);
        display.style.setProperty("--marker-y", `${Math.max(-travelY * .48, Math.min(travelY * .48, -y / 45 * travelY * .48))}px`);
        readingX.value = formatAngle(x);
        readingY.value = formatAngle(y);

        const isLevel = Math.abs(x) <= 0.5 && Math.abs(y) <= 0.5;
        status.textContent = isLevel ? "✓ SURFACE IS LEVEL" : `↕ ${formatAngle(x)}  ·  ${formatAngle(y)}`;
        status.classList.toggle("is-tilted", !isLevel);
        status.classList.remove("is-error");
        if (state.sound && isLevel) playLevelTone();
      }

      function playLevelTone() {
        const now = performance.now();
        if (now - state.lastBeep < 1800) return;
        state.lastBeep = now;
        const context = state.audioContext || new AudioContext();
        state.audioContext = context;
        if (context.state === "suspended") context.resume();
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.frequency.value = 880;
        gain.gain.setValueAtTime(0.0001, context.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.08, context.currentTime + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.22);
        oscillator.connect(gain).connect(context.destination);
        oscillator.start();
        oscillator.stop(context.currentTime + 0.23);
      }

      function updateCompass(event) {
        let heading;
        if (typeof event.webkitCompassHeading === "number") {
          heading = event.webkitCompassHeading;
        } else if (typeof event.alpha === "number" && (event.absolute || event.type === "deviceorientationabsolute")) {
          heading = 360 - event.alpha;
        } else {
          return;
        }

        if (!Number.isFinite(heading)) return;
        const normalizedHeading = ((heading % 360) + 360) % 360;
        const displayedHeading = normalizedHeading < 0.05 || normalizedHeading > 359.95 ? 360 : normalizedHeading;
        compassRose.style.transform = `rotate(${-normalizedHeading}deg)`;
        compassHeading.value = `${displayedHeading.toFixed(1)}°`;
      }

      function onOrientation(event) {
        updateCompass(event);
        if (typeof event.beta !== "number" || typeof event.gamma !== "number") return;
        state.hasSensor = true;
        state.pointerPreview = false;
        if (!state.held) {
          state.beta = Math.max(-90, Math.min(90, event.beta));
          state.gamma = Math.max(-90, Math.min(90, event.gamma));
          if (state.calibrating) {
            state.baselineBeta = state.beta;
            state.baselineGamma = state.gamma;
            state.calibrating = false;
          }
          render();
        }
        hint.textContent = state.held
          ? "Reading held. Tap Hold Reading again to resume."
          : "Device orientation active. Place your device on the surface.";
      }

      async function enableOrientation() {
        if (typeof DeviceOrientationEvent === "undefined") {
          hint.textContent = "Orientation sensors are not available. Drag the bubble to preview.";
          status.textContent = "SENSOR NOT AVAILABLE";
          status.classList.add("is-error");
          return false;
        }

        if (typeof DeviceOrientationEvent.requestPermission === "function") {
          try {
            const permission = await DeviceOrientationEvent.requestPermission();
            if (permission !== "granted") {
              hint.textContent = "Motion access was not granted. Allow it in your browser settings to measure.";
              status.textContent = "MOTION PERMISSION NEEDED";
              status.classList.add("is-error");
              return false;
            }
          } catch (error) {
            console.error("Could not request motion permission:", error);
            hint.textContent = "Could not access motion sensors. Check your browser permissions.";
            status.textContent = "SENSOR ACCESS FAILED";
            status.classList.add("is-error");
            return false;
          }
        }

        window.addEventListener("deviceorientation", onOrientation);
        window.addEventListener("deviceorientationabsolute", updateCompass, true);
        hint.textContent = "Waiting for device orientation and compass heading…";
        return true;
      }

      document.getElementById("calibrateButton").addEventListener("click", async () => {
        if (!state.hasSensor && !state.pointerPreview) {
          const enabled = await enableOrientation();
          if (!enabled) return;
        }
        if (state.hasSensor || state.pointerPreview) {
          state.baselineBeta = state.beta;
          state.baselineGamma = state.gamma;
        } else {
          state.calibrating = true;
        }
        state.pointerPreview = false;
        hint.textContent = state.hasSensor
          ? "Calibrated. Keep the device still on a known level surface."
          : "Waiting for a sensor reading to calibrate…";
        render();
      });

      holdButton.addEventListener("click", () => {
        state.held = !state.held;
        holdButton.setAttribute("aria-pressed", String(state.held));
        holdButton.textContent = state.held ? "▶ Resume Reading" : "Ⅱ Hold Reading";
        hint.textContent = state.held ? "Reading held. Tap Resume Reading to continue." : "Live readings resumed.";
      });

      soundButton.addEventListener("click", () => {
        state.sound = !state.sound;
        soundButton.setAttribute("aria-pressed", String(state.sound));
        soundButton.textContent = state.sound ? "◖ Sound On" : "◖ Sound Off";
        if (state.sound && typeof AudioContext !== "undefined") {
          state.audioContext = state.audioContext || new AudioContext();
          if (state.audioContext.state === "suspended") state.audioContext.resume();
        }
        hint.textContent = state.sound ? "Sound alert enabled when the surface is level." : "Sound alert disabled.";
        render();
      });

      wakeLockButton.addEventListener("click", async () => {
        if (!state.wakeLockSupported) return;
        state.keepAwake = !state.keepAwake;
        updateWakeLockButton();

        if (state.keepAwake) {
          wakeStatus.classList.remove("is-error");
          wakeStatus.textContent = "Requesting screen wake lock…";
          await requestWakeLock();
          if (document.visibilityState !== "visible") {
            wakeStatus.textContent = "Screen wake lock resumes when you return to the app.";
          }
          return;
        }

        const lock = state.wakeLock;
        state.wakeLock = null;
        wakeStatus.classList.remove("is-error");
        wakeStatus.textContent = "Screen wake lock is off.";
        if (lock && !lock.released) {
          try {
            await lock.release();
          } catch (error) {
            console.error("Could not release screen wake lock:", error);
            wakeStatus.classList.add("is-error");
            wakeStatus.textContent = "Could not release screen wake lock.";
          }
        }
      });

      document.addEventListener("visibilitychange", () => {
        if (!state.keepAwake) return;
        if (document.visibilityState === "visible") {
          void requestWakeLock();
        } else {
          wakeStatus.textContent = "Screen wake lock resumes when you return to the app.";
        }
      });

      document.getElementById("resetButton").addEventListener("click", () => {
        if (state.hasSensor) {
          state.baselineBeta = state.beta;
          state.baselineGamma = state.gamma;
        } else {
          state.beta = 0;
          state.gamma = 0;
          state.baselineBeta = 0;
          state.baselineGamma = 0;
        }
        state.calibrating = false;
        state.pointerPreview = false;
        state.held = false;
        holdButton.setAttribute("aria-pressed", "false");
        holdButton.textContent = "Ⅱ Hold Reading";
        hint.textContent = state.hasSensor
          ? "Calibration reset. Place your device on any surface."
          : "Tilt your device to measure. Drag the bubble to preview.";
        render();
      });

      refreshButton.addEventListener("click", async () => {
        refreshButton.disabled = true;
        hint.classList.remove("is-error");
        hint.textContent = "Fetching the latest app files from the network…";

        try {
          if (!("caches" in window)) throw new Error("Cache storage is not available.");
          if (!navigator.onLine) throw new Error("An internet connection is required.");

          const appPath = new URL(".", location.href).pathname;
          const sourceUrls = new Set([new URL("level.html", location.href).href]);
          const assetElements = document.querySelectorAll(
            'link[rel="stylesheet"], link[rel="manifest"], link[rel="icon"], script[src], img[src]'
          );
          for (const element of assetElements) {
            const reference = element.getAttribute("href") || element.getAttribute("src");
            const assetUrl = new URL(reference, document.baseURI);
            if (assetUrl.origin === location.origin && assetUrl.pathname.startsWith(appPath)) {
              sourceUrls.add(assetUrl.href);
            }
          }

          let refreshedCount = 0;
          for (const url of sourceUrls) {
            const response = await fetch(url, { cache: "reload" });
            if (!response.ok) throw new Error(`Source request failed (${response.status}): ${url}`);
            refreshedCount += 1;
            hint.textContent = `Refreshing app files (${refreshedCount}/${sourceUrls.size})…`;
          }

          location.reload();
        } catch (error) {
          console.error("Could not reload the app from source:", error);
          hint.classList.add("is-error");
          hint.textContent = "Could not reload from source. Check your connection and try again.";
          refreshButton.disabled = false;
        }
      });

      display.addEventListener("pointerdown", event => {
        if (state.held) return;
        state.pointerPreview = true;
        state.hasSensor = false;
        bubble.classList.add("is-dragging");
        display.setPointerCapture(event.pointerId);
        updateFromPointer(event);
      });

      display.addEventListener("pointermove", event => {
        if (!state.held && state.pointerPreview && display.hasPointerCapture(event.pointerId)) updateFromPointer(event);
      });

      function updateFromPointer(event) {
        const rect = display.getBoundingClientRect();
        const x = Math.max(-45, Math.min(45, ((event.clientX - rect.left) / rect.width - 0.5) * 90));
        const y = Math.max(-45, Math.min(45, (0.5 - (event.clientY - rect.top) / rect.height) * 90));
        state.gamma = x + state.baselineGamma;
        state.beta = y + state.baselineBeta;
        render();
        hint.textContent = "Previewing tilt. Calibrate to use your device sensors.";
      }

      display.addEventListener("pointerup", () => bubble.classList.remove("is-dragging"));
      display.addEventListener("pointercancel", () => bubble.classList.remove("is-dragging"));

      window.addEventListener("beforeinstallprompt", event => {
        event.preventDefault();
        state.deferredInstall = event;
        installButton.classList.add("is-visible");
      });

      installButton.addEventListener("click", async () => {
        if (!state.deferredInstall) return;
        state.deferredInstall.prompt();
        await state.deferredInstall.userChoice;
        state.deferredInstall = null;
        installButton.classList.remove("is-visible");
      });

      window.addEventListener("appinstalled", () => {
        installButton.classList.remove("is-visible");
        hint.textContent = "Bubble Level is installed and ready to use offline.";
      });

      if ("serviceWorker" in navigator && location.protocol !== "file:") {
        window.addEventListener("load", () => {
          navigator.serviceWorker.register("serviceWorker.js").catch(error => {
            console.error("Service worker registration failed:", error);
          });
        });
      }

      buildAngleRuler(document.querySelector(".ruler-horizontal"));
      buildAngleRuler(document.querySelector(".ruler-vertical"), true);
      updateWakeLockButton();
      if (state.wakeLockSupported) {
        wakeStatus.textContent = "Requesting screen wake lock…";
        void requestWakeLock();
      } else {
        wakeStatus.textContent = "Screen wake lock is not supported by this browser.";
      }

      render();
    })();
