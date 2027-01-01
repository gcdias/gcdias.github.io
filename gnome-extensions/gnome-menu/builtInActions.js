import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';
import {
  gettext as _,
} from 'resource:///org/gnome/shell/extensions/extension.js';

const APPLICATION_WINDOW_TYPES = new Set([
  Meta.WindowType.NORMAL,
  Meta.WindowType.DIALOG,
  Meta.WindowType.MODAL_DIALOG,
  Meta.WindowType.TOOLBAR,
  Meta.WindowType.UTILITY,
  Meta.WindowType.SPLASHSCREEN,
]);

// pkexec exit status when the user dismisses the authentication dialog
const PKEXEC_DISMISSED = 126;

// Disk types in the order they are listed in the boot entry dialog
const DISK_TYPES = ['NVMe', 'SSD', 'HDD', 'USB'];
const DISK_ICONS = {
  NVMe: 'media-flash-symbolic',
  SSD: 'drive-harddisk-solidstate-symbolic',
  HDD: 'drive-harddisk-symbolic',
  USB: 'drive-harddisk-usb-symbolic',
};
const UNKNOWN_DISK_ICON = 'dialog-question-symbolic';
const FIRMWARE_ICON = 'application-x-firmware-symbolic';

export function getBuiltInActions(extension) {
  return new Map([
    ['openRecentItems', () => openRecentItems()],
    ['openPreferences', () => openPrefs(extension)],
    ['openprefs', () => openPrefs(extension)],
    ['reloadExtension', () => reloadExtension(extension)],
    ['showAbout', () => showAbout()],
    ['showAppGrid', () => showAppGrid()],
    ['minimizeWindows', () => minimizeWindows()],
    ['closeWindows', () => closeWindows()],
    ['systemSuspend', () => systemSuspend()],
    ['rebootToEntry', () => rebootToEntry()],
  ]);
}


export function openRecentItems() {
  Gio.AppInfo.launch_default_for_uri('recent:///', null);
}

export function openPrefs(extension) {
  extension.openPreferences();
}

export function reloadExtension(extension) {
  const manager = Main.extensionManager;
  if (!manager.disableExtension(extension.uuid))
    throw new Error(_('The extension could not be disabled'));

  GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
    try {
      if (!manager.enableExtension(extension.uuid))
        throw new Error(_('The extension could not be enabled'));
    } catch (error) {
      logError(error, 'GNOME Menu: failed to restart the extension');
      Main.notifyError(
        _('Unable to reload the GNOME Menu extension'),
        error.message,
      );
    }

    return GLib.SOURCE_REMOVE;
  });
}

export function showAbout() {
  launchCommand('gnome-control-center system');
}

export function showAppGrid() {
  Main.overview.showApps();
}

export function minimizeWindows() {
  for (const window of getApplicationWindows())
    window.minimize();
}

export function closeWindows() {
  const timestamp = global.get_current_time();
  for (const window of getApplicationWindows())
    window.delete(timestamp);
}

export function systemSuspend() {
  Gio.DBus.system.call(
    'org.freedesktop.login1',
    '/org/freedesktop/login1',
    'org.freedesktop.login1.Manager',
    'Suspend',
    new GLib.Variant('(b)', [true]),
    null,
    Gio.DBusCallFlags.NONE,
    -1,
    null,
    (bus, result) => {
      try {
        bus.call_finish(result);
      } catch (error) {
        logError(error, 'Could not suspend');
      }
    },
  );
}

export function rebootToEntry() {
  // The firmware settings option does not depend on efibootmgr, so the dialog
  // is still offered when the boot entries cannot be listed.
  const showWithoutEntries = message => {
    Main.notifyError(_('Unable to list the UEFI boot entries'), message);
    openBootEntryDialog([]);
  };

  try {
    runCommand(['efibootmgr'], ({ success, stdout, stderr }) => {
      if (success)
        openBootEntryDialog(getBootOptions(stdout));
      else
        showWithoutEntries(stderr || _('efibootmgr failed'));
    });
  } catch (error) {
    // Thrown synchronously when efibootmgr is not installed
    logError(error, 'GNOME Menu: could not run efibootmgr');
    showWithoutEntries(error.message);
  }
}

export function parseBootEntries(output) {
  const entries = [];
  for (const line of output.split('\n')) {
    // Boot0002* Ubuntu<TAB>HD(...)/\EFI\UBUNTU\SHIMX64.EFI ("*" = active)
    const match = line.match(/^Boot([0-9A-F]{4})(\*?)\s+([^\t]*)(?:\t(.*))?$/i);
    if (!match)
      continue;

    const [, id, active, label, devicePath = ''] = match;
    entries.push({
      id,
      active: active === '*',
      label: label.trim() || `Boot${id}`,
      loader: devicePath.match(/\\.*?\.efi/i)?.[0] ?? '',
      partUuid: parsePartUuid(devicePath),
    });
  }
  return entries;
}

// Returns the partition's name in /dev/disk/by-partuuid, or null when the
// entry does not point to a disk partition.
function parsePartUuid(devicePath) {
  // HD(3,GPT,13205646-d142-...,0x1e5800,0x219800) or HD(1,MBR,0x1a2b3c4d,...)
  const match = devicePath.match(/HD\((\d+),(GPT|MBR),(?:0x)?([0-9a-f-]+)/i);
  if (!match)
    return null;

  const [, partition, scheme, signature] = match;
  if (scheme.toUpperCase() === 'GPT')
    return signature.toLowerCase();

  const number = Number(partition).toString(16).padStart(2, '0');
  return `${signature.toLowerCase().padStart(8, '0')}-${number}`;
}

// Active entries with their disk, sorted by disk type and then by label.
// Entries without a known disk go last.
export function getBootOptions(output) {
  const rank = ({ disk }) => {
    const index = DISK_TYPES.indexOf(disk.type);
    return index < 0 ? DISK_TYPES.length : index;
  };

  return parseBootEntries(output)
    .filter(entry => entry.active)
    .map(entry => ({ ...entry, disk: getDiskInfo(entry.partUuid) }))
    .sort((a, b) => rank(a) - rank(b) ||
      a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }) ||
      a.id.localeCompare(b.id));
}

// Returns e.g. { name: 'CT480BX500SSD1 480GB', type: 'SSD' }. The type is empty when
// the disk is unknown, and so is the name if the entry has no disk partition.
function getDiskInfo(partUuid) {
  if (!partUuid)
    return { name: '', type: '' };

  try {
    // ../../sdc3 -> ../../devices/pci0000:00/.../block/sdc/sdc3
    const partition = GLib.path_get_basename(
      GLib.file_read_link(`/dev/disk/by-partuuid/${partUuid}`));
    const devicePath = GLib.file_read_link(`/sys/class/block/${partition}`);
    const disk = GLib.path_get_basename(GLib.path_get_dirname(devicePath));

    // SATA disks report the generic vendor "ATA"; NVMe disks report none
    const vendor = readDiskAttribute(disk, 'device/vendor').replace(/-+$/, '');
    const model = readDiskAttribute(disk, 'device/model');
    const name = [vendor === 'ATA' ? '' : vendor, model]
      .filter(Boolean).join(' ');

    return {
      name: [name || disk, getDiskSize(disk)].filter(Boolean).join(' '),
      type: getDiskType(disk, devicePath),
    };
  } catch (_error) {
    return { name: _('Disk not found'), type: '' };
  }
}

// Decimal gigabytes, as printed on the disk's label
function getDiskSize(disk) {
  // sysfs always counts 512-byte sectors, whatever the disk's sector size
  const bytes = Number(readDiskAttribute(disk, 'size')) * 512;
  return bytes > 0 ? `${Math.round(bytes / 1e9)}GB` : '';
}

function getDiskType(disk, devicePath) {
  if (/\/usb\d+\//.test(devicePath))
    return 'USB';
  if (disk.startsWith('nvme'))
    return 'NVMe';
  return readDiskAttribute(disk, 'queue/rotational') === '1' ? 'HDD' : 'SSD';
}

function readDiskAttribute(disk, attribute) {
  try {
    const [, contents] = GLib.file_get_contents(
      `/sys/class/block/${disk}/${attribute}`);
    return new TextDecoder().decode(contents).trim();
  } catch (_error) {
    return '';
  }
}

// St.BoxLayout.vertical was superseded by orientation in GNOME 48
function verticalLayout() {
  return 'orientation' in St.BoxLayout.prototype
    ? { orientation: Clutter.Orientation.VERTICAL }
    : { vertical: true };
}

// A variable system font with a fixed weight (e.g. "Ubuntu Sans 10 @wght=600")
// ignores the CSS font-weight, so the weight is also set as a font variation.
function weightedLabel(text, weight, style = '') {
  const label = new St.Label({ style: `font-weight: ${weight};${style}` });
  label.clutter_text.set_markup(
    `<span font_desc="@wght=${weight}">${GLib.markup_escape_text(text, -1)}</span>`);
  return label;
}

function openBootEntryDialog(entries) {
  const dialog = new ModalDialog.ModalDialog({ styleClass: 'modal-dialog' });
  const list = new St.BoxLayout({
    ...verticalLayout(),
    style: 'spacing: 6px;',
    x_expand: true,
  });
  // Every option gets the height of the tallest one. The options must expand
  // vertically, or the layout gives them only their minimum height.
  list.layout_manager.homogeneous = true;

  const addOption = ({ icon, title, disk = '', details, action }) => {
    const content = new St.BoxLayout({
      ...verticalLayout(),
      x_expand: true,
      y_align: Clutter.ActorAlign.CENTER,
    });
    content.add_child(weightedLabel(title, 700));
    for (const text of [disk, details].filter(Boolean)) {
      content.add_child(weightedLabel(text, 400, 'font-size: 0.8em;'));
    }

    const row = new St.BoxLayout({
      x_expand: true,
      style: 'spacing: 18px;padding: 8px 0;',
    });
    row.add_child(new St.Icon({
      icon_name: icon,
      icon_size: 32,
      y_align: Clutter.ActorAlign.CENTER,
    }));
    row.add_child(content);

    const button = new St.Button({
      style_class: 'button',
      child: row,
      can_focus: true,
      x_expand: true,
      y_expand: true,
      accessible_name: [title, disk, details].filter(Boolean).join(', '),
    });
    button.connect('clicked', () => {
      dialog.close();
      action();
    });
    list.add_child(button);
  };

  addOption({
    icon: FIRMWARE_ICON,
    title: _('UEFI Firmware Settings'),
    details: _('Open the firmware setup on restart'),
    action: () => rebootToFirmwareSetup(),
  });

  for (const entry of entries) {
    addOption({
      icon: DISK_ICONS[entry.disk.type] ?? UNKNOWN_DISK_ICON,
      title: entry.label,
      disk: [entry.disk.name, entry.disk.type].filter(Boolean).join(' · '),
      details: [`Boot${entry.id}`, entry.loader].filter(Boolean).join(' · '),
      action: () => setNextBootAndReboot(entry),
    });
  }

  dialog.contentLayout.add_child(new St.Label({
    text: _('Restart to…'),
    style: 'font-weight: bold;font-size:18px;padding-bottom:12px;',
    x_align: Clutter.ActorAlign.CENTER,
  }));
  dialog.contentLayout.add_child(new St.ScrollView({
    child: list,
    hscrollbar_policy: St.PolicyType.NEVER,
    style: 'max-height: 640px;min-width: 380px;',
  }));
  dialog.setButtons([{
    label: _('Cancel'),
    action: () => dialog.close(),
    key: Clutter.KEY_Escape,
  }]);
  dialog.open();
}

function rebootToFirmwareSetup() {
  runCommand(
    ['systemctl', 'reboot', '--firmware-setup'],
    ({ success, stderr }) => {
      if (!success)
        throw new Error(stderr || _('Could not restart to the firmware setup'));
    },
  );
}

function setNextBootAndReboot(entry) {
  // BootNext applies to a single boot, so the permanent BootOrder is untouched.
  runCommand(
    ['pkexec', 'efibootmgr', '--quiet', '--bootnext', entry.id],
    ({ success, status, stderr }) => {
      if (status === PKEXEC_DISMISSED)
        return;
      if (!success)
        throw new Error(stderr || _('Could not set the next boot entry'));

      systemReboot();
    },
  );
}

function systemReboot() {
  Gio.DBus.system.call(
    'org.freedesktop.login1',
    '/org/freedesktop/login1',
    'org.freedesktop.login1.Manager',
    'Reboot',
    new GLib.Variant('(b)', [true]),
    null,
    Gio.DBusCallFlags.NONE,
    -1,
    null,
    (bus, result) => {
      try {
        bus.call_finish(result);
      } catch (error) {
        logError(error, 'Could not restart');
        Main.notifyError(
          _('Unable to restart; the selected entry will be used on the next boot'),
          error.message,
        );
      }
    },
  );
}

function runCommand(argv, callback) {
  const process = Gio.Subprocess.new(
    argv,
    Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE,
  );
  process.communicate_utf8_async(null, null, (_process, result) => {
    try {
      const [, stdout, stderr] = process.communicate_utf8_finish(result);
      callback({
        success: process.get_successful(),
        status: process.get_if_exited() ? process.get_exit_status() : -1,
        stdout,
        stderr: stderr.trim(),
      });
    } catch (error) {
      logError(error, `GNOME Menu: ${argv[0]} failed`);
      Main.notifyError(_('Unable to restart to the selected option'), error.message);
    }
  });
}

function getApplicationWindows() {
  return global.get_window_actors()
    .map(actor => actor.get_meta_window())
    .filter(window => APPLICATION_WINDOW_TYPES.has(window.get_window_type()));
}

function launchCommand(command) {
  const [success, argv] = GLib.shell_parse_argv(command);
  if (!success || argv.length === 0)
    throw new Error(`Invalid command: ${command}`);

  Gio.Subprocess.new(argv, Gio.SubprocessFlags.NONE);
}

export function countDown(title, message, action, seconds = 60) {
  const dialog = new ModalDialog.ModalDialog({ styleClass: 'modal-dialog' });
  let dialogMessage;
  let counterIntervalId;
  let messageIntervalId;

  const getDialogMessageText = () =>
    _(`${message} in ${seconds} seconds.`);

  const clearIntervals = () => {
    clearInterval(counterIntervalId);
    clearInterval(messageIntervalId);
  };

  dialog.setButtons([
    {
      label: _('Cancel'),
      action: () => {
        clearIntervals();
        dialog.close();
      },
      key: Clutter.KEY_Escape,
      default: false,
    },
    {
      label: _(title),
      action: () => {
        clearIntervals();
        dialog.close();
        action();
      },
      default: false,
    },
  ]);

  const dialogTitle = new St.Label({
    text: _(title),
    style: 'font-weight: bold;font-size:18px',
  });

  dialogMessage = new St.Label({ text: getDialogMessageText() });
  dialogMessage.clutterText.ellipsize = Pango.EllipsizeMode.NONE;
  dialogMessage.clutterText.lineWrap = true;

  const titleBox = new St.BoxLayout({
    xAlign: Clutter.ActorAlign.CENTER,
  });
  titleBox.add_child(new St.Label({ text: '  ' }));
  titleBox.add_child(dialogTitle);

  const box = new St.BoxLayout({ yExpand: true, vertical: true });
  box.add_child(titleBox);
  box.add_child(new St.Label({ text: '  ' }));
  box.add_child(dialogMessage);

  messageIntervalId = setInterval(() => {
    dialogMessage.set_text(getDialogMessageText());
  }, 500);

  dialog.contentLayout.add_child(box);

  dialog.open();
  counterIntervalId = setInterval(() => {
    if (seconds > 0) {
      seconds--;
    } else {
      clearIntervals();
      dialog.close();
      action();
    }
  }, 1000);
}
