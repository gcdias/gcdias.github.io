EXTNAME = gnome-shader
EXTENSION_UUID = $(EXTNAME)@gcdias
INSTALL_PATH = ~/.local/share/gnome-shell/extensions/$(EXTENSION_UUID)
FILES = extension.js \
		metadata.json \
		prefs.js \
		uniforms.js
SHADERS = $(wildcard shaders/*.glsl)
SCHEMA = schemas/org.gnome.shell.extensions.$(EXTNAME).gschema.xml

install:
	rm -rf $(INSTALL_PATH)
	mkdir -p $(INSTALL_PATH)/schemas $(INSTALL_PATH)/shaders
	cp $(FILES) $(INSTALL_PATH)
	cp $(SHADERS) $(INSTALL_PATH)/shaders
	cp $(SCHEMA) $(INSTALL_PATH)/schemas
	glib-compile-schemas $(INSTALL_PATH)/schemas
	@echo "Installed '$(EXTNAME)' to $(INSTALL_PATH)"
	@echo "Enable it with: gnome-extensions enable $(EXTENSION_UUID)"
	@echo "(on Wayland, log out and back in the first time)"

zip:
	zip -r -FS $(EXTNAME)-latest.zip $(FILES) $(SHADERS) schemas

uninstall:
	rm -rf $(INSTALL_PATH)
