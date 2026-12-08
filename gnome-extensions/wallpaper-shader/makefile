EXTNAME = wallpaper-shader
EXTENSION_UUID = $(EXTNAME)@gcdias
INSTALL_PATH = ~/.local/share/gnome-shell/extensions/$(EXTENSION_UUID)
FILES = extension.js metadata.json shader.glsl prefs.js

install:
	mkdir -p $(INSTALL_PATH)/schemas
	cp $(FILES) $(INSTALL_PATH)
	cp schemas/org.gnome.shell.extensions.wallpaper-shader.gschema.xml $(INSTALL_PATH)/schemas
	glib-compile-schemas $(INSTALL_PATH)/schemas
	@echo "Installed '$(EXTNAME)' to $(INSTALL_PATH)"
	@echo "Enable it with: gnome-extensions enable $(EXTENSION_UUID)"

zip:
	gnome-extensions pack --force --out-dir=. --extra-source=shader.glsl .

uninstall:
	rm -rf $(INSTALL_PATH)
