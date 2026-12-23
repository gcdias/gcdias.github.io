const appPath = "/cnote";
let deferredInstallPrompt = null;

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(`${appPath}/serviceWorker.js`).catch(console.error);
  });
}

const elements = {
  newButton: document.getElementById("new-note"),
  openButton: document.getElementById("open-note"),
  saveButton: document.getElementById("save-note"),
  content: document.getElementById("note-content"),
  fileName: document.getElementById("file-name"),
  status: document.getElementById("save-status"),
  wordCount: document.getElementById("word-count"),
  characterCount: document.getElementById("character-count"),
  wrapToggle: document.getElementById("wrap-toggle"),
  filePicker: document.getElementById("file-picker"),
  menuButton: document.getElementById("menu-button"),
  menu: document.getElementById("app-menu"),
  reloadSource: document.getElementById("reload-source"),
  installPwa: document.getElementById("install-pwa"),
  forgetPassword: document.getElementById("forget-password"),
  resetApp: document.getElementById("reset-app"),
  passwordDialog: document.getElementById("password-dialog"),
  passwordForm: document.getElementById("password-form"),
  passwordInput: document.getElementById("password-input"),
  passwordError: document.getElementById("password-error"),
  passwordTitle: document.getElementById("password-title"),
  passwordDescription: document.getElementById("password-description"),
  confirmPassword: document.getElementById("confirm-password"),
  cancelPassword: document.getElementById("cancel-password"),
  biometricOption: document.getElementById("biometric-option"),
  storeBiometric: document.getElementById("store-biometric")
};

const state = {
  password: null,
  filename: null,
  dirty: false,
  passwordResolver: null,
  wrapped: true
};

const cryptoSettings = {
  format: "cnote",
  version: 2,
  iterations: 310000
};

function setStatus(message, error = false) {
  elements.status.textContent = message;
  elements.status.style.color = error ? "#ffaaa3" : "";
}

function updateCounts() {
  const text = elements.content.value;
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  elements.wordCount.textContent = `${words} ${words === 1 ? "word" : "words"}`;
  elements.characterCount.textContent = `${text.length} characters`;
}

function markDirty() {
  state.dirty = true;
  setStatus("Unsaved changes");
  updateCounts();
}

function bytesToBase64(bytes) {
  let binary = "";
  bytes.forEach(byte => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

function base64ToBytes(value) {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}

async function deriveKey(password, salt, iterations) {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function encryptNote(password) {
  if (!window.crypto?.subtle) {
    throw new Error("Secure encryption requires HTTPS or localhost.");
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, cryptoSettings.iterations);
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(elements.content.value)
  );
  return JSON.stringify({
    format: cryptoSettings.format,
    version: cryptoSettings.version,
    kdf: "PBKDF2-SHA-256",
    iterations: cryptoSettings.iterations,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted))
  }, null, 2);
}

async function decryptModernNote(serialized, password) {
  const envelope = JSON.parse(serialized);
  if (envelope.format !== "cnote" || envelope.version !== 2 || envelope.kdf !== "PBKDF2-SHA-256") {
    throw new Error("unsupported");
  }
  if (!window.crypto?.subtle) {
    throw new Error("Secure decryption requires HTTPS or localhost.");
  }
  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);
  if (salt.length !== 16 || iv.length !== 12 || ciphertext.length < 16) {
    throw new Error("Invalid encrypted note data.");
  }
  const key = await deriveKey(password, salt, envelope.iterations);
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
  return new TextDecoder().decode(plaintext);
}

function decryptLegacyNote(serialized, password) {
  if (!window.CryptoJS?.AES) {
    throw new Error("Legacy notes need the CryptoJS library, which is unavailable offline.");
  }
  const plaintext = CryptoJS.AES.decrypt(serialized, password).toString(CryptoJS.enc.Utf8);
  if (!plaintext) {
    throw new Error("Could not unlock this note.");
  }
  return plaintext;
}

async function decryptNote(serialized, password) {
  try {
    JSON.parse(serialized);
  } catch {
    return decryptLegacyNote(serialized, password);
  }
  try {
    return await decryptModernNote(serialized, password);
  } catch (error) {
    if (error instanceof Error && error.message !== "unsupported") {
      throw error;
    }
  }
  return decryptLegacyNote(serialized, password);
}

function requestPassword(mode) {
  elements.passwordInput.value = "";
  elements.passwordError.textContent = "";
  elements.storeBiometric.checked = false;
  elements.passwordTitle.textContent = mode === "save" ? "Protect this note" : "Unlock your note";
  elements.passwordDescription.textContent = mode === "save"
    ? "Choose a password for this raw text note."
    : "Enter the password used to encrypt this note.";
  elements.confirmPassword.textContent = mode === "save" ? "Encrypt note" : "Unlock note";
  elements.passwordInput.autocomplete = mode === "save" ? "new-password" : "current-password";
  elements.biometricOption.hidden = !biometricAvailable();
  elements.passwordDialog.showModal();
  elements.passwordInput.focus();
  return new Promise(resolve => { state.passwordResolver = resolve; });
}

function finishPassword(password) {
  if (!state.passwordResolver) return;
  const resolve = state.passwordResolver;
  state.passwordResolver = null;
  elements.passwordDialog.close();
  resolve(password);
}

elements.passwordForm.addEventListener("submit", event => {
  event.preventDefault();
  const password = elements.passwordInput.value;
  if (!password) {
    elements.passwordError.textContent = "Enter a password to continue.";
    return;
  }
  finishPassword(password);
});

elements.cancelPassword.addEventListener("click", () => finishPassword(null));
elements.passwordDialog.addEventListener("cancel", event => {
  event.preventDefault();
  finishPassword(null);
});

async function saveNote() {
  let password = state.password;
  if (!password) {
    password = await requestPassword("save");
    if (!password) return;
  }
  try {
    const encrypted = await encryptNote(password);
    const filename = state.filename || "cnote.txt.cnote";
    const blob = new Blob([encrypted], { type: "application/vnd.cnote+json" });
    if (window.showSaveFilePicker) {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: "CNote encrypted text", accept: { "application/vnd.cnote+json": [".cnote"] } }]
        });
        state.filename = handle.name || filename;
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
      } catch (error) {
        if (error.name === "AbortError") return;
        throw error;
      }
    } else {
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    state.password = password;
    state.dirty = false;
    if (!state.filename) state.filename = "cnote.txt.cnote";
    if (elements.storeBiometric.checked && state.filename) {
      await storePasswordBiometrically(state.filename, password);
    }
    setStatus("Encrypted note saved");
  } catch (error) {
    console.error(error);
    setStatus(error.message || "Could not encrypt this note.", true);
  }
}

async function openSelectedFile(file) {
  if (!file) return;
  try {
    const serialized = await file.text();
    let password = await getStoredPassword(file.name);
    if (!password) {
      while (true) {
        password = await requestPassword("open");
        if (!password) return;
        try {
          const text = await decryptNote(serialized, password);
          elements.content.value = text;
          break;
        } catch {
          elements.passwordError.textContent = "Could not unlock this note. Check the password.";
        }
      }
      if (elements.storeBiometric.checked) {
        await storePasswordBiometrically(file.name, password);
      }
    } else {
      try {
        elements.content.value = await decryptNote(serialized, password);
      } catch {
        setStatus("Saved password could not unlock this note.", true);
        return;
      }
    }
    state.password = password;
    state.filename = file.name;
    state.dirty = false;
    elements.fileName.textContent = file.name;
    setStatus("Encrypted note opened");
    updateCounts();
  } catch (error) {
    console.error(error);
    setStatus(error.message || "Could not open this note.", true);
  } finally {
    elements.filePicker.value = "";
  }
}

function createNewNote() {
  if (state.dirty && !confirm("Discard unsaved changes?")) return;
  elements.content.value = "";
  elements.fileName.textContent = "Untitled note";
  state.password = null;
  state.filename = null;
  state.dirty = false;
  setStatus("Ready");
  updateCounts();
  elements.content.focus();
}

function closeMenu() {
  elements.menu.hidden = true;
  elements.menuButton.setAttribute("aria-expanded", "false");
}

async function reloadFromSource() {
  closeMenu();
  if ("serviceWorker" in navigator) {
    const registration = await navigator.serviceWorker.getRegistration(appPath);
    if (registration) await registration.update();
  }
  location.href = `${appPath}/?reload=${Date.now()}`;
}

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  deferredInstallPrompt = event;
  elements.installPwa.hidden = false;
});

async function installPwa() {
  closeMenu();
  if (!deferredInstallPrompt) {
    setStatus("Install is available from your browser menu.");
    return;
  }
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
}

function passwordStorageKey(filename) {
  return `cnote-password:${filename.toLowerCase()}`;
}

function biometricAvailable() {
  return Boolean(window.PublicKeyCredential && navigator.credentials);
}

async function platformAuthenticatorAvailable() {
  if (!biometricAvailable() || !PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

function base64UrlEncode(bytes) {
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  return base64ToBytes(padded);
}

async function storePasswordBiometrically(filename, password) {
  if (!(await platformAuthenticatorAvailable())) return false;
  try {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const credential = await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: location.hostname },
        user: {
          id: crypto.getRandomValues(new Uint8Array(16)),
          name: "cnote",
          displayName: "CNote"
        },
        pubKeyCredParams: [
          { type: "public-key", alg: -257 },
          { type: "public-key", alg: -7 }
        ],
        authenticatorSelection: {
          userVerification: "required",
          authenticatorAttachment: "platform"
        },
        timeout: 60000
      }
    });
    if (!credential) return false;

    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials: [{ id: credential.rawId, type: "public-key" }],
        userVerification: "required",
        timeout: 60000
      }
    });
    if (!assertion) return false;

    const signatureHash = await crypto.subtle.digest("SHA-256", assertion.response.signature);
    const key = await crypto.subtle.importKey("raw", signatureHash, { name: "AES-GCM" }, false, ["encrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      new TextEncoder().encode(password)
    );
    localStorage.setItem(passwordStorageKey(filename), JSON.stringify({
      credentialId: base64UrlEncode(new Uint8Array(credential.rawId)),
      challenge: base64UrlEncode(challenge),
      iv: base64UrlEncode(iv),
      ciphertext: base64UrlEncode(new Uint8Array(encrypted))
    }));
    return true;
  } catch (error) {
    console.warn("Biometric password storage unavailable:", error);
    return false;
  }
}

async function getStoredPassword(filename) {
  const raw = localStorage.getItem(passwordStorageKey(filename));
  if (!raw) return null;
  if (!(await platformAuthenticatorAvailable())) return null;
  try {
    const payload = JSON.parse(raw);
    const challenge = base64UrlDecode(payload.challenge);
    const credentialId = base64UrlDecode(payload.credentialId);
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials: [{ id: credentialId, type: "public-key" }],
        userVerification: "required",
        timeout: 60000
      }
    });
    if (!assertion) return null;
    const signatureHash = await crypto.subtle.digest("SHA-256", assertion.response.signature);
    const key = await crypto.subtle.importKey("raw", signatureHash, { name: "AES-GCM" }, false, ["decrypt"]);
    const iv = base64UrlDecode(payload.iv);
    const ciphertext = base64UrlDecode(payload.ciphertext);
    const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
    return new TextDecoder().decode(plaintext);
  } catch (error) {
    console.warn("Biometric password unlock unavailable:", error);
    return null;
  }
}

elements.newButton.addEventListener("click", createNewNote);
elements.openButton.addEventListener("click", () => {
  if (!state.dirty || confirm("Discard unsaved changes and open another note?")) {
    elements.filePicker.click();
  }
});
elements.saveButton.addEventListener("click", saveNote);
elements.filePicker.addEventListener("change", () => openSelectedFile(elements.filePicker.files[0]));
elements.content.addEventListener("input", markDirty);
elements.wrapToggle.addEventListener("click", () => {
  state.wrapped = !state.wrapped;
  elements.content.classList.toggle("is-wrapped", state.wrapped);
  elements.wrapToggle.setAttribute("aria-pressed", String(state.wrapped));
});

elements.menuButton.addEventListener("click", () => {
  const opening = elements.menu.hidden;
  elements.menu.hidden = !opening;
  elements.menuButton.setAttribute("aria-expanded", String(opening));
});
elements.reloadSource.addEventListener("click", reloadFromSource);
elements.installPwa.addEventListener("click", installPwa);
elements.forgetPassword.addEventListener("click", () => {
  closeMenu();
  if (!state.filename) {
    setStatus("Open a note first.");
    return;
  }
  localStorage.removeItem(passwordStorageKey(state.filename));
  setStatus("Stored password forgotten");
});
elements.resetApp.addEventListener("click", () => {
  closeMenu();
  if (!confirm("Clear CNote's local app data and stored passwords?")) return;
  localStorage.clear();
  createNewNote();
  setStatus("Local app data cleared");
});
document.addEventListener("click", event => {
  if (!elements.menu.hidden && !elements.menu.contains(event.target) && !elements.menuButton.contains(event.target)) {
    closeMenu();
  }
});

document.addEventListener("keydown", event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    saveNote();
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "n") {
    event.preventDefault();
    createNewNote();
  }
});

window.addEventListener("beforeunload", event => {
  if (state.dirty) {
    event.preventDefault();
    event.returnValue = "";
  }
});

platformAuthenticatorAvailable().then(available => {
  if (available) elements.biometricOption.hidden = false;
});
updateCounts();
