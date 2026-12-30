/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The Surfingkeys pane of about:preferences.

import { Preferences } from "chrome://global/content/preferences/Preferences.mjs";
import { SettingGroupManager } from "chrome://browser/content/preferences/config/SettingGroupManager.mjs";

const { SETTINGS_TOPIC, Surfingkeys } = ChromeUtils.importESModule(
  "moz-src:///browser/components/surfingkeys/Surfingkeys.sys.mjs"
);

const PATH_PREF = "browser.surfingkeys.configFile";

const run = command =>
  Surfingkeys.run(window.browsingContext.topChromeWindow, command);

function watchSettings(emitChange) {
  Services.obs.addObserver(emitChange, SETTINGS_TOPIC);
  return () => Services.obs.removeObserver(emitChange, SETTINGS_TOPIC);
}

async function chooseFile() {
  let picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
  picker.init(
    window.browsingContext,
    await document.l10n.formatValue("surfingkeys-file-picker"),
    Ci.nsIFilePicker.modeOpen
  );
  picker.appendFilter("JavaScript", "*.js");
  picker.appendFilters(Ci.nsIFilePicker.filterAll);
  let result = await new Promise(resolve => picker.open(resolve));
  if (result == Ci.nsIFilePicker.returnOK) {
    await Surfingkeys.useConfigFile(picker.file.path);
  }
}

Preferences.addAll([
  { id: "browser.surfingkeys.enabled", type: "bool" },
  { id: "browser.surfingkeys.urlbar", type: "bool" },
  { id: "browser.surfingkeys.compactTree", type: "bool" },
  { id: PATH_PREF, type: "string" },
]);

Preferences.addSetting({
  id: "surfingkeysError",
  setup: watchSettings,
  visible: () => !!Surfingkeys.configError,
  getControlConfig: config => ({
    ...config,
    controlAttrs: { type: "error", ".message": Surfingkeys.configError },
  }),
});

Preferences.addSetting({
  id: "surfingkeysPath",
  pref: PATH_PREF,
  get: path => path ?? "",
  // Only a path that can be used replaces the old one, see useConfigFile.
  set: () => Services.prefs.getStringPref(PATH_PREF, ""),
  onUserChange: path => {
    Surfingkeys.useConfigFile(path.trim()).catch(console.error);
  },
});

Preferences.addSetting({
  id: "surfingkeysChoose",
  onUserClick: () => {
    chooseFile().catch(console.error);
  },
});

Preferences.addSetting({ id: "surfingkeysPathValue", pref: PATH_PREF });

Preferences.addSetting({
  id: "surfingkeysReload",
  deps: ["surfingkeysPathValue"],
  disabled: ({ surfingkeysPathValue }) => !surfingkeysPathValue.value,
  onUserClick: () => {
    Surfingkeys.reloadConfig().catch(console.error);
  },
});

Preferences.addSetting({
  id: "surfingkeysEdit",
  onUserClick: () => run("openSettings"),
});

Preferences.addSetting({
  id: "surfingkeysList",
  onUserClick: () => run("showHelp"),
});

Preferences.addSetting({
  id: "surfingkeysNative",
  pref: "browser.surfingkeys.enabled",
});

Preferences.addSetting({
  id: "surfingkeysURLBar",
  pref: "browser.surfingkeys.urlbar",
});

Preferences.addSetting({
  id: "surfingkeysCompactTree",
  pref: "browser.surfingkeys.compactTree",
});

SettingGroupManager.registerGroups({
  surfingkeysKeys: {
    l10nId: "surfingkeys-keys-group",
    headingLevel: 2,
    items: [
      {
        id: "surfingkeysEdit",
        l10nId: "surfingkeys-edit",
        control: "moz-box-button",
      },
      {
        id: "surfingkeysList",
        l10nId: "surfingkeys-list",
        control: "moz-box-button",
      },
    ],
  },
  surfingkeysFile: {
    l10nId: "surfingkeys-file-group",
    headingLevel: 2,
    items: [
      {
        id: "surfingkeysError",
        l10nId: "surfingkeys-file-error",
        control: "moz-message-bar",
      },
      {
        id: "surfingkeysPath",
        l10nId: "surfingkeys-file-path",
        control: "moz-input-text",
      },
      {
        id: "surfingkeysChoose",
        l10nId: "surfingkeys-file-choose",
        control: "moz-button",
      },
      {
        id: "surfingkeysReload",
        l10nId: "surfingkeys-file-reload",
        control: "moz-button",
      },
    ],
  },
  surfingkeysSwitches: {
    l10nId: "surfingkeys-switches-group",
    headingLevel: 2,
    items: [
      { id: "surfingkeysNative", l10nId: "surfingkeys-native" },
      { id: "surfingkeysURLBar", l10nId: "surfingkeys-urlbar" },
      { id: "surfingkeysCompactTree", l10nId: "surfingkeys-compact-tree" },
    ],
  },
});
