/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this file,
 * You can obtain one at http://mozilla.org/MPL/2.0/. */

"use strict";

/* globals ExtensionAPI, ExtensionCommon, ExtensionUtils */

const { ExtensionPermissions } = ChromeUtils.importESModule(
  "resource://gre/modules/ExtensionPermissions.sys.mjs"
);
const { Surfingkeys } = ChromeUtils.importESModule(
  "moz-src:///browser/components/surfingkeys/Surfingkeys.sys.mjs"
);

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  ContextualIdentityService:
    "moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs",
});

const { ExtensionError } = ExtensionUtils;

const FILE_PERMISSION = "internal:fileSchemeAllowed";

this.surfingkeysNative = class extends ExtensionAPI {
  // Lets content scripts run on file: pages. Users give other add-ons this
  // permission in about:addons, where this one is not listed.
  onStartup() {
    let { extension } = this;
    if (!extension.hasPermission(FILE_PERMISSION)) {
      ExtensionPermissions.add(
        extension.id,
        { permissions: [FILE_PERMISSION], origins: [] },
        extension
      ).catch(console.error);
    }
  }

  getAPI(context) {
    let { tabManager } = context.extension;
    return {
      surfingkeysNative: {
        async setConfig(config) {
          Surfingkeys.setConfig(config);
        },

        async runCommand(tabId, command, count) {
          Surfingkeys.runInTab(tabManager.get(tabId).nativeTab, command, count);
        },

        async openURLBar(tabId, command, options) {
          return Surfingkeys.openURLBarInTab(
            tabManager.get(tabId).nativeTab,
            command,
            options ?? {}
          );
        },

        async showHelp(tabId, rows) {
          return Surfingkeys.showHelpInTab(
            tabManager.get(tabId).nativeTab,
            rows
          );
        },

        async showNotice(tabId, notice) {
          Surfingkeys.showNoticeInTab(tabManager.get(tabId).nativeTab, notice);
        },

        async jumpToMark(tabId, mark) {
          Surfingkeys.runInTab(
            tabManager.get(tabId).nativeTab,
            "jumpToMark",
            1,
            { argument: mark }
          );
        },

        async getContainers() {
          if (!Services.prefs.getBoolPref("privacy.userContext.enabled")) {
            return [];
          }
          return lazy.ContextualIdentityService.getPublicIdentities().map(
            ({ userContextId }) => ({
              name: lazy.ContextualIdentityService.getUserContextLabel(
                userContextId
              ),
              cookieStoreId: `firefox-container-${userContextId}`,
            })
          );
        },

        onRequest: new ExtensionCommon.EventManager({
          context,
          name: "surfingkeysNative.onRequest",
          register: fire => {
            Surfingkeys.setAddonListener((name, data) =>
              fire.async(name, data ?? {})
            );
            return () => Surfingkeys.setAddonListener(null);
          },
        }).api(),

        async setBlocklist(blocklist) {
          Surfingkeys.setBlocklist(blocklist);
        },

        async getEditedText() {
          return Surfingkeys.getEditedText();
        },

        async finishEditing(text) {
          Surfingkeys.finishEditing(text);
        },

        async reloadConfig() {
          await Surfingkeys.reloadConfig();
        },

        async getConfigFile() {
          return Surfingkeys.configFileURL;
        },

        async setConfigFile(location) {
          try {
            return Surfingkeys.setConfigFile(location);
          } catch (ex) {
            throw new ExtensionError(`${location} is not a full path`);
          }
        },

        async readConfigFile(url) {
          try {
            return await Surfingkeys.readConfigFile(url);
          } catch (ex) {
            throw new ExtensionError(ex.message);
          }
        },

        async getDefaultSearch(isPrivate) {
          return Surfingkeys.getDefaultSearch(isPrivate);
        },
      },
    };
  }
};
